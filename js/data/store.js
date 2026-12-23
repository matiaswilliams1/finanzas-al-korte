// Estado en memoria + persistencia en IndexedDB. Todo cambio se guarda en el aparato antes de avisar.
import { COLECCIONES, documentoVacio, migrar, nuevoId, ajustesPorDefecto, registrosDanados } from './esquema.js';
import { unirDocumentos, volverADocumento, sinCuentasRepetidas } from './union.js';
import { hoy } from '../core/fechas.js';
import { conBitacora } from '../core/deudas.js';
import * as db from './db.js';
import * as auth from './auth.js';
import * as drive from './drive.js';

// logros e historial NO cuentan como actividad (los crea la app sola).
const CON_ACTIVIDAD = [
  'cuentas', 'clientes', 'prestamos', 'pagos', 'movimientos',
  'recurrentes', 'productos', 'movInventario', 'servicios', 'serviciosPrestados', 'comisiones',
  'deudas', 'pagosDeuda', 'tarjetas', 'comprasTarjeta', 'pagosTarjeta', 'ajustesExtracto', 'metas', 'aportesMeta',
  'equipo', 'pagosEquipo', 'cierres',
];
let perfilActual = null;
let bd = null;
let doc = null;
let pend = new Map(); // "col:id" -> updatedAt
let blobsLocales = new Set(); // ids de fotos con archivo en este celular o computador
let cache = null;
const borradosAqui = new Set(); // "col:id" que borró esta pestaña: su propio código sí puede volver a escribirlos
const oyentes = new Set();
const urls = new Map();

const ahora = () => new Date().toISOString();
const validar = (col) => { if (!COLECCIONES.includes(col)) throw new Error('Colección desconocida'); };

function reconstruir() {
  // En el orden en que se crearon: al unir (Drive, copia, otra pestaña) el documento queda por identificador y las cuentas cambiarían de lugar.
  const porCreacion = (a, b) => { const x = a.createdAt || '', y = b.createdAt || ''; return x < y ? -1 : x > y ? 1 : 0; };
  cache = Object.fromEntries(COLECCIONES.map((c) => [c, doc.colecciones[c].filter((r) => !r.deleted).sort(porCreacion)]));
  cache.ajustes = doc.ajustes;
}

function avisar(evento) {
  for (const fn of [...oyentes]) {
    try { fn(evento); } catch { /* un oyente roto no frena a los demás */ }
  }
}

let canal = null; // avisa a las otras pestañas del mismo perfil que hubo cambios guardados

function conectarCanal() {
  canal?.close();
  canal = typeof BroadcastChannel === 'function' ? new BroadcastChannel(db.nombreBase(perfilActual)) : null;
  if (canal) { canal.onmessage = alAvisoDeOtraPestana; canal.unref?.(); }
}

// ¿Lo guardado trae algo que esta pestaña no tiene (registro nuevo o más reciente)? Si no, no se reordena nada.
function guardadoTraeAlgo(g) {
  for (const c of COLECCIONES) {
    const mios = new Map(doc.colecciones[c].map((r) => [r.id, r.updatedAt || '']));
    for (const r of g.colecciones?.[c] || []) if (!mios.has(r.id) || (r.updatedAt || '') > mios.get(r.id)) return true;
  }
  return (g.ajustes?.updatedAt || '') > (doc.ajustes?.updatedAt || '');
}

// Guarda uniendo con lo que otra pestaña haya guardado mientras tanto (no se pisa a nadie).
// `quitar`: pendientes ya subidos [clave → updatedAt]; solo se quitan si siguen igual.
async function persistir(quitar = null, avisarOtras = true) {
  const r = await db.actualizarKv(bd, (guardado, pg) => {
    const unido = guardado && guardadoTraeAlgo(guardado) ? unirDocumentos(doc, migrar(guardado)) : doc;
    const pu = { ...pg, ...Object.fromEntries(pend) };
    if (quitar) for (const [k, v] of quitar) if (pu[k] === v) delete pu[k];
    return { unido, pu, pares: [['doc', unido], ['pendientes', pu]] };
  });
  // Lo que cambió en esta pestaña mientras se guardaba se conserva: se une otra vez, nunca se reemplaza.
  if (r.unido !== doc) doc = unirDocumentos(doc, r.unido);
  for (const [k, v] of Object.entries(r.pu)) if (!pend.has(k)) pend.set(k, v);
  if (avisarOtras) { try { canal?.postMessage('cambio'); } catch { /* sin canal: no pasa nada */ } }
}

async function confirmarCambio(evento) {
  await persistir();
  reconstruir();
  avisar(evento);
}

// Otra pestaña guardó algo: se trae y se une a lo de esta.
async function alAvisoDeOtraPestana() {
  if (!bd || !doc) return;
  try {
    await persistir(null, false); // une con lo guardado; no re-avisa para no hacer bucle
    reconstruir();
    avisar({ col: null, tipo: 'remoto' });
  } catch { /* se verá en el próximo cambio */ }
}

export async function iniciar({ perfil }) {
  bd?.close();
  perfilActual = perfil;
  bd = await db.abrir(perfil);
  conectarCanal();
  try { globalThis.navigator?.storage?.persist?.()?.catch?.(() => {}); } catch { /* el navegador decide; no bloquea el arranque */ }
  const guardado = await db.leer(bd, 'kv', 'doc');
  doc = guardado ? migrar(guardado) : documentoVacio();
  pend = new Map(Object.entries((await db.leer(bd, 'kv', 'pendientes')) || {}));
  blobsLocales = new Set(await db.claves(bd, 'fotos'));
  reconstruir();
  if (!guardado) await persistir();
  avisar({ col: null, tipo: 'carga' });
}

// Pasa lo de este aparato sin cuenta a la cuenta de Google. La base sin cuenta se borra solo cuando todo quedó escrito.
export async function pasarA(perfil) {
  if (perfilActual !== 'local' || perfil === 'local') throw new Error('Solo se pasa de sin cuenta a una cuenta');
  await persistir(); // trae lo último que hayan guardado otras pestañas
  const destino = await db.abrir(perfil);
  let r, fotos;
  try {
    for (const id of await db.claves(bd, 'fotos')) await db.escribir(destino, 'fotos', [[id, await db.leer(bd, 'fotos', id)]]);
    fotos = await db.claves(destino, 'fotos');
    r = await db.actualizarKv(destino, (guardado, pg) => {
      const suyo = guardado ? migrar(guardado) : documentoVacio();
      const mio = sinCuentasRepetidas(doc, suyo, ''); // sin cambiar fechas: lo de esa cuenta pudo cambiar después en Google
      const unido = unirDocumentos(suyo, mio);
      const pu = { ...pg, 'ajustes:ajustes': unido.ajustes.updatedAt };
      for (const col of COLECCIONES) for (const x of mio.colecciones[col]) pu[`${col}:${x.id}`] = x.updatedAt;
      return { unido, pu, pares: [['doc', unido], ['pendientes', pu]] };
    });
  } catch (e) { destino.close(); throw e; }
  const vieja = bd;
  bd = destino; perfilActual = perfil; doc = r.unido; pend = new Map(Object.entries(r.pu)); blobsLocales = new Set(fotos);
  conectarCanal();
  reconstruir();
  try { await db.borrarBase(vieja, 'local'); } catch { /* ya quedó copiado: la de sin cuenta solo sobra */ }
  avisar({ col: null, tipo: 'carga' });
}

export const listo = () => doc !== null;
export const datos = () => cache;
export const listar = (col) => cache[col];
export const ajustes = () => doc.ajustes;
export const obtener = (col, id) => cache[col]?.find((r) => r.id === id) || null;
export function suscribir(fn) {
  oyentes.add(fn);
  return () => oyentes.delete(fn);
}

function anotarActividad(fecha) {
  const lista = doc.colecciones.actividad;
  const t = ahora();
  const previa = lista.find((a) => a.id === fecha);
  if (previa && !previa.deleted) return;
  if (previa) Object.assign(previa, { deleted: false, updatedAt: t });
  else lista.push({ id: fecha, createdAt: t, updatedAt: t, deleted: false });
  pend.set('actividad:' + fecha, t);
}

export async function crear(col, campos) {
  validar(col);
  const t = ahora();
  const r = { ...campos, id: campos.id || nuevoId(), createdAt: t, updatedAt: t, deleted: false };
  doc.colecciones[col].push(r);
  pend.set(`${col}:${r.id}`, t);
  if (CON_ACTIVIDAD.includes(col)) anotarActividad(hoy());
  await confirmarCambio({ col, tipo: 'crear' });
  return r;
}

// Para ids fijos (logros, historial, ajustes de extracto, negocios de la guía): crea o, si ya existe (aunque esté borrado), actualiza y revive.
export async function fijar(col, id, campos) {
  validar(col);
  const t = ahora();
  let r = doc.colecciones[col].find((x) => x.id === id);
  const existia = !!r;
  if (r) Object.assign(r, campos, { id, createdAt: r.createdAt, updatedAt: t, deleted: false });
  else { r = { ...campos, id, createdAt: t, updatedAt: t, deleted: false }; doc.colecciones[col].push(r); }
  pend.set(`${col}:${id}`, t);
  if (CON_ACTIVIDAD.includes(col)) anotarActividad(hoy());
  await confirmarCambio({ col, tipo: existia ? 'actualizar' : 'crear' });
  return r;
}

export async function actualizar(col, id, cambios) {
  validar(col);
  const r = doc.colecciones[col].find((x) => x.id === id);
  if (!r) throw new Error('Registro no encontrado');
  // Borrado en otra pestaña o celular: no se finge que se guardó.
  if (r.deleted && cambios.deleted === undefined && col !== 'fotos' && !borradosAqui.has(`${col}:${id}`)) {
    avisar({ col, tipo: 'ya-borrado' });
    throw new Error('Esto ya se había borrado');
  }
  const t = ahora();
  if (cambios.estado && cambios.estado !== r.estado && CON_ACTIVIDAD.includes(col)) anotarActividad(hoy()); // cobrar lo que estaba por cobrar también es anotar
  Object.assign(r, col === 'deudas' ? conBitacora(r, cambios, t) : cambios, { id, createdAt: r.createdAt, updatedAt: t });
  pend.set(`${col}:${id}`, r.updatedAt);
  await confirmarCambio({ col, tipo: 'actualizar' });
  return r;
}

export async function borrar(col, id) {
  validar(col);
  const r = doc.colecciones[col].find((x) => x.id === id);
  if (!r) return;
  r.deleted = true;
  borradosAqui.add(`${col}:${id}`);
  r.updatedAt = ahora();
  pend.set(`${col}:${id}`, r.updatedAt);
  await confirmarCambio({ col, tipo: 'borrar' });
  if (col === 'fotos' && !r.driveId && blobsLocales.has(id)) await quitarFoto(id); // nunca subió: no queda copia en ningún lado
}

export async function guardarAjustes(cambios) {
  doc.ajustes = { ...doc.ajustes, ...cambios, updatedAt: ahora() };
  pend.set('ajustes:ajustes', doc.ajustes.updatedAt);
  await confirmarCambio({ col: 'ajustes', tipo: 'ajustes' });
  return doc.ajustes;
}

export async function registrarActividad(fecha = hoy()) {
  const antes = pend.get('actividad:' + fecha);
  anotarActividad(fecha);
  if (pend.get('actividad:' + fecha) !== antes) await confirmarCambio({ col: 'actividad', tipo: 'crear' });
}

export function pendientes() {
  return pend.size + fotosSinSubir().length;
}

// ---- Fotos ----
function fotosSinSubir() {
  return doc ? doc.colecciones.fotos.filter((f) => !f.deleted && !f.driveId && blobsLocales.has(f.id)) : [];
}

export async function guardarFoto(blob, { clienteId = null, productoId = null, tipo }) {
  const id = nuevoId();
  await guardarBlobFoto(id, blob);
  return crear('fotos', { id, clienteId, productoId, tipo, driveId: null });
}

export async function urlFoto(fotoId) {
  if (urls.has(fotoId)) return urls.get(fotoId);
  let blob = await blobFoto(fotoId);
  if (!blob) {
    const f = obtener('fotos', fotoId);
    const t = auth.token();
    if (!f?.driveId || !t || navigator.onLine === false) return null;
    try {
      blob = await drive.descargarFoto(t, f.driveId);
      await guardarBlobFoto(fotoId, blob);
    } catch { return null; }
  }
  const u = URL.createObjectURL(blob);
  urls.set(fotoId, u);
  return u;
}

export const blobFoto = async (id) => (await db.leer(bd, 'fotos', id)) || null;

export async function guardarBlobFoto(id, blob) {
  await db.escribir(bd, 'fotos', [[id, blob]]);
  blobsLocales.add(id);
  const u = urls.get(id);
  if (u) { URL.revokeObjectURL(u); urls.delete(id); }
}

export const fotosPorSubir = async () => fotosSinSubir();

// Fotos borradas cuyo archivo (en Drive o en este celular o computador) aún no se ha quitado.
export const fotosPorQuitar = () => (doc ? doc.colecciones.fotos.filter((f) => f.deleted && ((f.driveId && !f.driveBorrado) || blobsLocales.has(f.id))) : []);

export async function quitarFoto(id) {
  await db.quitar(bd, 'fotos', id);
  blobsLocales.delete(id);
  const u = urls.get(id);
  if (u) { URL.revokeObjectURL(u); urls.delete(id); }
  await actualizar('fotos', id, { driveBorrado: true });
}

// ---- Copias ----
export const exportarCopia = () => ({ ...structuredClone(doc), actualizado: ahora() });

// Al cargar una copia, un valor de fábrica (o una sección apagada) no pisa lo que la persona escribió en ella.
function conservarEscrito(unidos, copia) {
  const fabrica = ajustesPorDefecto();
  let cambio = false;
  for (const k of Object.keys(fabrica)) {
    if (k === 'updatedAt' || copia[k] === undefined) continue;
    if (JSON.stringify(unidos[k]) === JSON.stringify(fabrica[k]) && JSON.stringify(copia[k]) !== JSON.stringify(fabrica[k])) { unidos[k] = copia[k]; cambio = true; }
  }
  for (const [k, v] of Object.entries(copia.modulos || {})) {
    if (v === true && unidos.modulos && unidos.modulos[k] !== true) { unidos.modulos = { ...unidos.modulos, [k]: true }; cambio = true; }
  }
  if (cambio) unidos.updatedAt = ahora();
}

// Valores que la app nunca guarda (archivo alterado): decimales, gigantes o negativos donde no van.
const CIFRAS = ['valor', 'saldoInicial', 'entregado', 'totalDevolver', 'arrastre', 'valorCuota', 'totalPagar', 'recibido', 'saldoCapital', 'cupo', 'cuotaManejo', 'pagoMinimo', 'pagoTotal', 'objetivo', 'unidades'];
const imposible = (col, r) => CIFRAS.some((k) => {
  const v = r?.[k];
  if (typeof v !== 'number') return false;
  if (k === 'unidades') return !(Math.abs(v) <= Number.MAX_SAFE_INTEGER);
  return !Number.isSafeInteger(v) || (v < 0 && k !== 'saldoInicial' && col !== 'aportesMeta');
});

const BASICAS = ['cuentas', 'clientes', 'prestamos', 'pagos', 'movimientos', 'productos', 'movInventario']; // las trae toda copia, también las de la primera versión

// Devuelve la copia lista para usar, o lanza con el motivo. No cambia nada.
export function validarCopia(copia) {
  if (!copia || copia.app !== 'finanzas-al-korte') throw new Error('Ese archivo no es una copia de Finanzas al Korte. No se cambió nada');
  // Una copia a la que le falte una lista o un identificador borraría datos al recuperarla.
  const cols = copia.colecciones || {};
  const mal = BASICAS.some((c) => !Array.isArray(cols[c])) || Object.entries(cols).some(([c, l]) => COLECCIONES.includes(c)
    && (!Array.isArray(l) || l.some((r) => !r || typeof r.id !== 'string' || !r.id || (!r.deleted && imposible(c, r)))));
  if (mal || registrosDanados(copia)) throw new Error('Esa copia está dañada. No se cambió nada: usa otra copia');
  return migrar(copia);
}

// Qué pasaría al volver a como estaba en la copia (no cambia nada).
export function compararCopia(copia) {
  const c = validarCopia(copia);
  const { cambios, traeViejo, doc: queda } = volverADocumento(doc, c, copia.ajustes || {});
  const fuera = new Set([...queda.colecciones.clientes, ...queda.colecciones.productos].filter((r) => r.deleted).map((r) => r.id));
  const fotos = doc.colecciones.fotos.filter((f) => !f.deleted && (fuera.has(f.clienteId) || fuera.has(f.productoId))).length;
  // Sin nada anotado todavía. Las cuentas las pone la guía: solo cuenta una con saldo que la copia no traiga.
  const enCopia = new Set(c.colecciones.cuentas.filter((r) => !r.deleted).map((r) => r.id));
  const vacia = BASICAS.every((x) => (x === 'cuentas' ? cache.cuentas.every((r) => !r.saldoInicial || enCopia.has(r.id)) : !cache[x].length));
  return { cambios, traeViejo, fotos, vacia };
}

// Reemplaza el documento y sus pendientes de una sola vez; si no se puede guardar, queda como estaba.
async function reemplazar(nuevo, tipo) {
  const antes = doc, pendAntes = new Map(pend);
  for (const col of COLECCIONES) {
    const previos = new Map(antes.colecciones[col].map((r) => [r.id, JSON.stringify(r)]));
    for (const r of nuevo.colecciones[col]) if (previos.get(r.id) !== JSON.stringify(r)) pend.set(`${col}:${r.id}`, r.updatedAt);
  }
  if (JSON.stringify(nuevo.ajustes) !== JSON.stringify(antes.ajustes)) pend.set('ajustes:ajustes', nuevo.ajustes.updatedAt);
  doc = nuevo;
  try { await persistir(); } catch (e) { doc = antes; pend = pendAntes; throw e; }
  reconstruir();
  avisar({ col: null, tipo });
}

export async function volverACopia(copia) {
  const c = validarCopia(copia);
  const { doc: nuevo, cambios } = volverADocumento(doc, c, copia.ajustes || {});
  await reemplazar(nuevo, 'volver');
  return { cambios };
}

export async function importarCopia(copia) {
  const c = validarCopia(copia);
  const antes = doc;
  const unido = unirDocumentos(sinCuentasRepetidas(antes, c), c);
  conservarEscrito(unido.ajustes, copia.ajustes || {});
  let nuevos = 0;
  for (const col of COLECCIONES) {
    const previos = new Set(antes.colecciones[col].map((r) => r.id));
    nuevos += unido.colecciones[col].filter((r) => !previos.has(r.id)).length;
  }
  const sinPoner = new Set(antes.colecciones.cuentas.filter((r) => r.saldoPorPoner).map((r) => r.id));
  nuevos += unido.colecciones.cuentas.filter((r) => sinPoner.has(r.id) && !r.saldoPorPoner).length; // recuperó su saldo
  await reemplazar(unido, 'importar');
  return { nuevos };
}

export const documento = () => doc;
export const instantaneaPendientes = () => new Map(pend);

// Une lo recibido con lo que haya cambiado en el aparato mientras tanto, para no perder ediciones.
export async function aplicarRemoto(docUnido) {
  doc = unirDocumentos(doc, migrar(docUnido));
  await confirmarCambio({ col: null, tipo: 'remoto' });
}

export async function limpiarPendientes(instantanea) {
  for (const [k, v] of instantanea) if (pend.get(k) === v) pend.delete(k);
  await persistir(instantanea);
}
