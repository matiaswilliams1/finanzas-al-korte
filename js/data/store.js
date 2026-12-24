// Estado en memoria + persistencia en IndexedDB. Todo cambio se guarda en el aparato antes de avisar.
import { COLECCIONES, documentoVacio, migrar, nuevoId, ajustesPorDefecto, registrosDanados } from './esquema.js';
import { unirDocumentos, volverADocumento, sinCuentasRepetidas, soloLaMarca, horaTras, traeAlgo } from './union.js';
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

const clonar = (x) => JSON.parse(JSON.stringify(x)); // structuredClone no existe en los iPhone de antes de iOS 15.4
const validar = (col) => { if (!COLECCIONES.includes(col)) throw new Error('Colección desconocida'); };

function reconstruir() {
  // En el orden en que se crearon: al unir (Drive, copia, otra pestaña) el documento queda por identificador y las cuentas cambiarían de lugar.
  const porCreacion = (a, b) => { const x = a.createdAt || '', y = b.createdAt || ''; return x < y ? -1 : x > y ? 1 : 0; };
  cache = Object.fromEntries(COLECCIONES.map((c) => [c, doc.colecciones[c].filter((r) => !r.deleted).sort(porCreacion)]));
  // El abono que otro celular le anotó a un préstamo que aquí se borró no cuenta: sale con él, y vuelve si lo devuelven.
  const borrados = new Set(doc.colecciones.prestamos.filter((p) => p.deleted).map((p) => p.id));
  cache.pagos = cache.pagos.filter((g) => !borrados.has(g.prestamoId));
  cache.ajustes = doc.ajustes;
}

function avisar(evento) {
  for (const fn of [...oyentes]) {
    try { fn(evento); } catch { /* un oyente roto no frena a los demás */ }
  }
}

// De a uno: cada cambio espera a que el anterior quede guardado o devuelto.
let enCurso = null;
function enFila(fn) {
  const r = enCurso ? enCurso.then(fn) : fn();
  const fin = r.catch(() => {}).then(() => { if (enCurso === fin) enCurso = null; });
  enCurso = fin;
  return r;
}

// iPhone a veces suelta la base mientras la app está en el fondo y desde ahí nada guarda: se abre otra vez y se reintenta, una sola vez.
async function conBase(fn) {
  try { return await fn(bd); }
  catch (e) {
    if (bd.mudada || e?.name === 'QuotaExceededError') throw e;
    const otra = await db.abrir(perfilActual, { existente: true }).catch(() => { throw e; });
    bd.close();
    bd = otra;
    return fn(bd);
  }
}

let canal = null; // avisa a las otras pestañas del mismo perfil que hubo cambios guardados

function conectarCanal() {
  canal?.close();
  canal = typeof BroadcastChannel === 'function' ? new BroadcastChannel(db.nombreBase(perfilActual)) : null;
  if (canal) { canal.onmessage = alAvisoDeOtraPestana; canal.unref?.(); }
}

// Guarda uniendo con lo que otra pestaña haya guardado mientras tanto (no se pisa a nadie).
// `quitar`: pendientes ya subidos [clave → updatedAt]; solo se quitan si siguen igual.
async function persistir(quitar = null, avisarOtras = true) {
  const r = await conBase((base) => db.actualizarKv(base, (guardado, pg) => {
    const unido = guardado && traeAlgo(guardado, doc) ? unirDocumentos(doc, migrar(guardado)) : doc; // si no trae nada, no se reordena
    const pu = { ...pg, ...Object.fromEntries(pend) };
    if (quitar) for (const [k, v] of quitar) if (pu[k] === v) delete pu[k];
    return { unido, pu, pares: [['doc', unido], ['pendientes', pu]] };
  }));
  // Lo que cambió en esta pestaña mientras se guardaba se conserva: se une otra vez, nunca se reemplaza.
  if (r.unido !== doc) doc = unirDocumentos(doc, r.unido);
  for (const [k, v] of Object.entries(r.pu)) if (!pend.has(k)) pend.set(k, v);
  if (avisarOtras) { try { canal?.postMessage('cambio'); } catch { /* sin canal: no pasa nada */ } }
}

// Otra pestaña guardó algo: se trae y se une a lo de esta.
const alAvisoDeOtraPestana = () => enFila(async () => {
  if (!bd || !doc) return;
  try {
    await persistir(null, false); // une con lo guardado; no re-avisa para no hacer bucle
    reconstruir();
    avisar({ col: null, tipo: 'remoto' });
  } catch { /* se verá en el próximo cambio */ }
});

export const iniciar = ({ perfil }) => enFila(async () => {
  bd?.close();
  perfilActual = perfil;
  bd = await db.abrir(perfil);
  conectarCanal();
  try { globalThis.navigator?.storage?.persist?.()?.catch?.(() => {}); } catch { /* el navegador decide; no bloquea el arranque */ }
  const guardado = await db.leer(bd, 'kv', 'doc');
  doc = guardado ? soloLaMarca(migrar(guardado), new Date(Date.now() - 86400000).toISOString()) : documentoVacio(); // lo de hoy todavía se puede deshacer
  pend = new Map(Object.entries((await db.leer(bd, 'kv', 'pendientes')) || {}));
  blobsLocales = new Set(await db.claves(bd, 'fotos'));
  reconstruir();
  if (!guardado) await persistir();
  avisar({ col: null, tipo: 'carga' });
  // Si se apagó justo al borrar una foto que nunca subió, su archivo quedó aquí: se quita ahora.
  for (const f of fotosPorQuitar()) if (!f.driveId) quitarFoto(f.id).catch(() => {});
});

// Pasa lo de este aparato sin cuenta a la cuenta de Google. La base sin cuenta se borra solo cuando todo quedó escrito.
// `yaQuedo`: anota que ya se usa la cuenta. Va antes de borrar: si la app se cierra ahí, al abrirla entra a donde están los datos.
export const pasarA = (perfil, yaQuedo = () => {}) => enFila(async () => {
  if (perfilActual !== 'local' || perfil === 'local') throw new Error('Solo se pasa de sin cuenta a una cuenta');
  const destino = await db.abrir(perfil), copiadas = new Set();
  let r, fotos;
  try {
    // Si otra pestaña anota algo mientras se copia, se da otra vuelta.
    // shortcut: quedan unas milésimas entre la última mirada y borrar la base; cerrarlas pediría un candado entre pestañas (navigator.locks).
    do {
      await persistir(); // trae lo último que hayan guardado otras pestañas
      for (const id of await db.claves(bd, 'fotos')) {
        if (copiadas.has(id)) continue;
        await db.escribir(destino, 'fotos', [[id, await db.leer(bd, 'fotos', id)]]);
        copiadas.add(id);
      }
      r = await db.actualizarKv(destino, (guardado, pg) => {
        const suyo = guardado ? migrar(guardado) : documentoVacio();
        const mio = sinCuentasRepetidas(doc, suyo, ''); // sin cambiar fechas: lo de esa cuenta pudo cambiar después en Google
        const unido = unirDocumentos(suyo, mio);
        const pu = { ...pg, 'ajustes:ajustes': unido.ajustes.updatedAt };
        for (const col of COLECCIONES) for (const x of mio.colecciones[col]) pu[`${col}:${x.id}`] = x.updatedAt;
        return { unido, pu, pares: [['doc', unido], ['pendientes', pu]] };
      });
    } while (traeAlgo(await db.leer(bd, 'kv', 'doc'), doc));
    fotos = await db.claves(destino, 'fotos');
    yaQuedo();
  } catch (e) { destino.close(); throw e; }
  const vieja = bd;
  bd = destino; perfilActual = perfil; doc = r.unido; pend = new Map(Object.entries(r.pu)); blobsLocales = new Set(fotos);
  conectarCanal();
  reconstruir();
  try { await db.borrarBase(vieja, 'local'); } catch { /* ya quedó copiado: la de sin cuenta solo sobra */ }
  avisar({ col: null, tipo: 'carga' });
});

export const listo = () => doc !== null;
export const perfil = () => perfilActual;
export const datos = () => cache;
export const listar = (col) => cache[col];
export const ajustes = () => doc.ajustes;
export const obtener = (col, id) => cache[col]?.find((r) => r.id === id) || null;
export function suscribir(fn) {
  oyentes.add(fn);
  return () => oyentes.delete(fn);
}

// ---- Cambios ----
let ultima = '';
const horaNueva = () => (ultima = horaTras(ultima)); // lo que se crea junto queda en el orden en que se pidió

/**
 * Varios cambios que se guardan de una sola vez: si el celular se apaga o no hay espacio, quedan todos o ninguno.
 * `fn(t)` los pide sin esperar nada (sin await): t.crear, t.fijar, t.actualizar, t.borrar, t.ajustes.
 * Devuelve cómo deshacerlos, también todos o ninguno: `deshacer()`, o `deshacer(t)` dentro de otro `juntos`.
 */
export async function juntos(fn) {
  const volver = [], sinSubir = [];
  await enFila(async () => {
    const pendAntes = new Map(pend), devolver = [], eventos = [];
    const buscar = (col, id) => { validar(col); return doc.colecciones[col].find((x) => x.id === id); };
    const previos = (r, campos) => Object.fromEntries(Object.keys(campos).map((k) => [k, r[k]]));
    const poner = (col, r) => {
      const lista = doc.colecciones[col];
      devolver.push(() => lista.splice(lista.indexOf(r), 1));
      lista.push(r);
      return r;
    };
    const cambiar = (r, campos) => {
      const copia = { ...r };
      devolver.push(() => { for (const k of Object.keys(r)) delete r[k]; Object.assign(r, copia); });
      if (campos.saldoPorPoner && !r.saldoPorPoner) r.saldoQuitado = campos.updatedAt; // a propósito («Deshacer»): sin esto, el saldo volvería al unir con Drive
      return Object.assign(r, campos);
    };
    const anotar = (col, r, tipo) => { pend.set(`${col}:${r.id}`, r.updatedAt); eventos.push({ col, tipo }); return r; };
    const actividad = (col) => {
      const id = hoy(), r = buscar('actividad', id);
      if (!CON_ACTIVIDAD.includes(col) || (r && !r.deleted)) return;
      const en = horaTras(r?.updatedAt);
      if (r) cambiar(r, { deleted: false, updatedAt: en });
      else poner('actividad', { id, createdAt: en, updatedAt: en, deleted: false });
      pend.set('actividad:' + id, en);
    };
    const t = {
      // Si ese id ya existe (aunque esté borrado), lo actualiza y lo revive.
      fijar(col, id, campos) {
        const ya = buscar(col, id);
        actividad(col);
        if (!ya) {
          const en = horaNueva();
          volver.push((t) => t.borrar(col, id));
          return anotar(col, poner(col, { ...campos, id, createdAt: en, updatedAt: en, deleted: false }), 'crear');
        }
        const antes = previos(ya, campos);
        volver.push(ya.deleted ? (t) => t.borrar(col, id) : (t) => t.actualizar(col, id, antes));
        return anotar(col, cambiar(ya, { ...campos, id, createdAt: ya.createdAt, updatedAt: horaTras(ya.updatedAt), deleted: false }), 'actualizar');
      },
      crear: (col, campos) => t.fijar(col, campos.id || nuevoId(), campos),
      actualizar(col, id, cambios) {
        const r = buscar(col, id);
        if (!r) throw new Error('Registro no encontrado');
        // Borrado en otra pestaña o celular: no se finge que se guardó.
        if (r.deleted && cambios.deleted === undefined && col !== 'fotos' && !borradosAqui.has(`${col}:${id}`)) {
          avisar({ col, tipo: 'ya-borrado' });
          throw new Error('Esto ya se había borrado');
        }
        if (cambios.estado && cambios.estado !== r.estado) actividad(col); // cobrar lo que estaba por cobrar también es anotar
        // La foto que vuelve después de quitarse de Drive se sube otra vez.
        const c = { ...cambios, ...(col === 'fotos' && cambios.deleted === false && r.driveBorrado && { driveId: null, driveBorrado: false }) };
        const en = horaTras(r.updatedAt), antes = previos(r, c);
        volver.push((t) => t.actualizar(col, id, antes));
        return anotar(col, cambiar(r, { ...(col === 'deudas' ? conBitacora(r, c, en) : c), id, createdAt: r.createdAt, updatedAt: en }), 'actualizar');
      },
      borrar(col, id) {
        const r = buscar(col, id);
        if (!r) return;
        if (!r.deleted) volver.push((t) => t.actualizar(col, id, { deleted: false }));
        borradosAqui.add(`${col}:${id}`);
        anotar(col, cambiar(r, { deleted: true, updatedAt: horaTras(r.updatedAt) }), 'borrar');
        if (col === 'fotos' && !r.driveId) sinSubir.push(id);
      },
      ajustes(cambios) {
        const de = doc.ajustes, antes = previos(de, cambios);
        devolver.push(() => { doc.ajustes = de; });
        volver.push((t) => t.ajustes(antes));
        doc.ajustes = { ...de, ...cambios, updatedAt: horaTras(de.updatedAt) };
        pend.set('ajustes:ajustes', doc.ajustes.updatedAt);
        eventos.push({ col: 'ajustes', tipo: 'ajustes' });
      },
    };
    const nada = () => { for (const f of devolver.reverse()) f(); pend = pendAntes; };
    try { fn(t); } catch (e) { nada(); throw e; }
    try { await persistir(); } catch (e) { nada(); avisar({ col: null, tipo: 'no-guardo' }); throw e; }
    reconstruir();
    eventos.forEach(avisar);
  });
  for (const id of sinSubir) if (blobsLocales.has(id)) await quitarFoto(id).catch(() => {}); // nunca subió: no queda copia en ningún lado
  const alReves = (t) => { for (const f of [...volver].reverse()) f(t); };
  return (t) => (t ? alReves(t) : juntos(alReves));
}

const uno = (que) => async (...x) => { let r; await juntos((t) => { r = t[que](...x); }); return r; };
export const crear = uno('crear');
export const fijar = uno('fijar'); // ids fijos: cuentas y negocios de la guía, cierres del día
export const actualizar = uno('actualizar');
export const borrar = uno('borrar');
export const guardarAjustes = uno('ajustes');

export function pendientes() {
  return pend.size + fotosSinSubir().length;
}

// ---- Fotos ----
function fotosSinSubir() {
  return doc ? doc.colecciones.fotos.filter((f) => !f.deleted && !f.driveId && blobsLocales.has(f.id)) : [];
}

/** Guarda la foto y quita las que reemplaza (`enVezDe`). */
export async function guardarFoto(blob, { clienteId = null, productoId = null, tipo }, enVezDe = []) {
  const id = nuevoId();
  await guardarBlobFoto(id, blob);
  let r;
  try { await juntos((t) => { r = t.crear('fotos', { id, clienteId, productoId, tipo, driveId: null }); for (const f of enVezDe) t.borrar('fotos', f.id); }); }
  catch (e) { await soltarArchivo(id).catch(() => {}); throw e; }
  return r;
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

export const blobFoto = async (id) => (await conBase((base) => db.leer(base, 'fotos', id))) || null;

export async function guardarBlobFoto(id, blob) {
  await conBase((base) => db.escribir(base, 'fotos', [[id, blob]]));
  blobsLocales.add(id);
  const u = urls.get(id);
  if (u) { URL.revokeObjectURL(u); urls.delete(id); }
}

export const fotosPorSubir = async () => fotosSinSubir();

// Fotos borradas cuyo archivo (en Drive o en este celular o computador) aún no se ha quitado.
export const fotosPorQuitar = () => (doc ? doc.colecciones.fotos.filter((f) => f.deleted && ((f.driveId && !f.driveBorrado) || blobsLocales.has(f.id))) : []);

async function soltarArchivo(id) {
  await conBase((base) => db.quitar(base, 'fotos', id));
  blobsLocales.delete(id);
  const u = urls.get(id);
  if (u) { URL.revokeObjectURL(u); urls.delete(id); }
}

export async function quitarFoto(id) {
  // «Deshacer» llegó mientras se quitaba de Drive: el archivo de aquí se queda y se sube otra vez.
  if (obtener('fotos', id)) { await actualizar('fotos', id, { driveId: null }); return; }
  await soltarArchivo(id);
  await actualizar('fotos', id, { driveBorrado: true });
}

// ---- Copias ----
export const exportarCopia = () => ({ ...clonar(soloLaMarca(doc, '9999')), actualizado: new Date().toISOString() });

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
  if (cambio) unidos.updatedAt = horaTras(unidos.updatedAt);
}

// Valores que la app nunca guarda (archivo alterado): decimales, gigantes o negativos donde no van.
const CIFRAS = ['valor', 'saldoInicial', 'entregado', 'totalDevolver', 'arrastre', 'valorCuota', 'totalPagar', 'recibido', 'saldoCapital', 'cupo', 'cuotaManejo', 'pagoMinimo', 'pagoTotal', 'objetivo', 'unidades'];
const imposible = (col, r) => CIFRAS.some((k) => {
  const v = r?.[k];
  if (typeof v !== 'number') return false;
  if (k === 'unidades') return !(Math.abs(v) <= Number.MAX_SAFE_INTEGER);
  return !Number.isSafeInteger(v) || (v < 0 && k !== 'saldoInicial' && col !== 'aportesMeta');
});

// Sin nombre no se pueden mostrar: dejarían la pantalla en «Algo salió mal».
const CON_NOMBRE = ['cuentas', 'clientes', 'productos'];
const BASICAS = ['cuentas', 'clientes', 'prestamos', 'pagos', 'movimientos', 'productos', 'movInventario']; // las trae toda copia, también las de la primera versión

// Devuelve la copia lista para usar, o lanza con el motivo. No cambia nada.
export function validarCopia(copia) {
  if (!copia || copia.app !== 'finanzas-al-korte') throw new Error('Ese archivo no es una copia de Finanzas al Korte. No se cambió nada');
  // Una copia a la que le falte una lista o un identificador borraría datos al recuperarla.
  const cols = copia.colecciones || {};
  const mal = BASICAS.some((c) => !Array.isArray(cols[c])) || Object.entries(cols).some(([c, l]) => COLECCIONES.includes(c)
    && (!Array.isArray(l) || l.some((r) => !r || typeof r.id !== 'string' || !r.id || (!r.deleted && (imposible(c, r) || (CON_NOMBRE.includes(c) && typeof r.nombre !== 'string'))))))
    || !Array.isArray(copia.ajustes?.rutaOrden ?? []);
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
  try { await persistir(); } catch (e) { doc = antes; pend = pendAntes; avisar({ col: null, tipo: 'no-guardo' }); throw e; }
  reconstruir();
  avisar({ col: null, tipo });
}

export const volverACopia = (copia) => enFila(async () => {
  const c = validarCopia(copia);
  const { doc: nuevo, cambios } = volverADocumento(doc, c, copia.ajustes || {});
  await reemplazar(nuevo, 'volver');
  return { cambios };
});

/** «Borrar todo»: vuelve al principio y de lo que había no queda ni el nombre. */
export const borrarTodo = () => enFila(async () => {
  const vacio = documentoVacio();
  const { doc: nuevo } = volverADocumento(doc, vacio, { ...vacio.ajustes, guia: null }); // sin esto la guía no volvería a salir
  await reemplazar(soloLaMarca(nuevo, '9999'), 'volver');
});

export const importarCopia = (copia) => enFila(async () => {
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
});

export const documento = () => doc;

/** Copia de lo que ya quedó guardado, con lo que falta subir. Nunca lo que se está guardando: si falla, se devuelve, y en Drive no. */
export const guardado = () => enFila(async () => ({ doc: clonar(doc), pendientes: new Map(pend) }));

// Une lo recibido con lo que haya cambiado en el aparato mientras tanto, para no perder ediciones.
export const aplicarRemoto = (docUnido) => enFila(async () => {
  const antes = doc;
  doc = unirDocumentos(doc, migrar(docUnido));
  try { await persistir(); } catch (e) { doc = antes; throw e; }
  reconstruir();
  avisar({ col: null, tipo: 'remoto' });
});

export const limpiarPendientes = (instantanea) => enFila(async () => {
  for (const [k, v] of instantanea) if (pend.get(k) === v) pend.delete(k);
  await persistir(instantanea);
});
