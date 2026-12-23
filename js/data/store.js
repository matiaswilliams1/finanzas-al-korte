// Estado en memoria + persistencia en IndexedDB. Todo cambio se guarda en el aparato antes de avisar.
import { COLECCIONES, documentoVacio, migrar, nuevoId, registrosDanados } from './esquema.js';
import { unirDocumentos, volverADocumento } from './union.js';
import * as db from './db.js';

let perfilActual = null;
let bd = null;
let doc = null;
let pend = new Map(); // "col:id" -> updatedAt
let cache = null;
const borradosAqui = new Set(); // "col:id" que borró esta pestaña: su propio código sí puede volver a escribirlos
const oyentes = new Set();

const ahora = () => new Date().toISOString();
const validar = (col) => { if (!COLECCIONES.includes(col)) throw new Error('Colección desconocida'); };

function reconstruir() {
  // En el orden en que se crearon: al unir (Drive, copia, otra pestaña) el documento queda por identificador.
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
  reconstruir();
  if (!guardado) await persistir();
  avisar({ col: null, tipo: 'carga' });
}

// Pasa lo de este aparato sin cuenta a la cuenta de Google. La base sin cuenta se borra solo cuando todo quedó escrito.
export async function pasarA(perfil) {
  if (perfilActual !== 'local' || perfil === 'local') throw new Error('Solo se pasa de sin cuenta a una cuenta');
  await persistir(); // trae lo último que hayan guardado otras pestañas
  const destino = await db.abrir(perfil);
  let r;
  try {
    r = await db.actualizarKv(destino, (guardado, pg) => {
      const unido = unirDocumentos(guardado ? migrar(guardado) : documentoVacio(), doc);
      const pu = { ...pg, 'ajustes:ajustes': unido.ajustes.updatedAt };
      for (const col of COLECCIONES) for (const x of doc.colecciones[col]) pu[`${col}:${x.id}`] = x.updatedAt;
      return { unido, pu, pares: [['doc', unido], ['pendientes', pu]] };
    });
  } catch (e) { destino.close(); throw e; }
  const vieja = bd;
  bd = destino; perfilActual = perfil; doc = r.unido; pend = new Map(Object.entries(r.pu));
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

export async function crear(col, campos) {
  validar(col);
  const t = ahora();
  const r = { ...campos, id: campos.id || nuevoId(), createdAt: t, updatedAt: t, deleted: false };
  doc.colecciones[col].push(r);
  pend.set(`${col}:${r.id}`, t);
  await confirmarCambio({ col, tipo: 'crear' });
  return r;
}

// Para ids fijos (las dos cuentas): crea o, si ya existe (aunque esté borrado), actualiza y revive.
export async function fijar(col, id, campos) {
  validar(col);
  const t = ahora();
  let r = doc.colecciones[col].find((x) => x.id === id);
  const existia = !!r;
  if (r) Object.assign(r, campos, { id, createdAt: r.createdAt, updatedAt: t, deleted: false });
  else { r = { ...campos, id, createdAt: t, updatedAt: t, deleted: false }; doc.colecciones[col].push(r); }
  pend.set(`${col}:${id}`, t);
  await confirmarCambio({ col, tipo: existia ? 'actualizar' : 'crear' });
  return r;
}

export async function actualizar(col, id, cambios) {
  validar(col);
  const r = doc.colecciones[col].find((x) => x.id === id);
  if (!r) throw new Error('Registro no encontrado');
  // Borrado en otra pestaña o celular: no se finge que se guardó.
  if (r.deleted && cambios.deleted === undefined && !borradosAqui.has(`${col}:${id}`)) {
    avisar({ col, tipo: 'ya-borrado' });
    throw new Error('Esto ya se había borrado');
  }
  Object.assign(r, cambios, { id, createdAt: r.createdAt, updatedAt: ahora() });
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
}

export async function guardarAjustes(cambios) {
  doc.ajustes = { ...doc.ajustes, ...cambios, updatedAt: ahora() };
  pend.set('ajustes:ajustes', doc.ajustes.updatedAt);
  await confirmarCambio({ col: 'ajustes', tipo: 'ajustes' });
  return doc.ajustes;
}

export const pendientes = () => pend.size;

// ---- Copias ----
export const exportarCopia = () => ({ ...structuredClone(doc), actualizado: ahora() });

// Valores que la app nunca guarda (archivo alterado): decimales, gigantes o negativos donde no van.
const CIFRAS = ['valor', 'saldoInicial', 'entregado', 'totalDevolver', 'arrastre', 'valorCuota', 'precio', 'unidades'];
const imposible = (r) => CIFRAS.some((k) => {
  const v = r[k];
  if (typeof v !== 'number') return false;
  if (k === 'unidades') return !(Math.abs(v) <= Number.MAX_SAFE_INTEGER);
  return !Number.isSafeInteger(v) || (v < 0 && k !== 'saldoInicial');
});

// Devuelve la copia lista para usar, o lanza con el motivo. No cambia nada.
export function validarCopia(copia) {
  if (!copia || copia.app !== 'finanzas-al-korte') throw new Error('Ese archivo no es una copia de Finanzas al Korte');
  // Una copia a la que le falte una lista o un identificador borraría datos al recuperarla.
  const listas = COLECCIONES.map((c) => copia.colecciones?.[c]);
  const filas = listas.flatMap((l) => (Array.isArray(l) ? l : [null]));
  const danados = filas.filter((r) => !r || typeof r.id !== 'string' || !r.id || (!r.deleted && imposible(r))).length || registrosDanados(copia);
  if (danados) throw new Error('Esa copia de Finanzas al Korte está dañada. No se cargó nada: usa otra copia.');
  return migrar(copia);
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

// Todo queda como en la copia: lo creado después se borra y lo borrado vuelve.
export async function volverACopia(copia) {
  const c = validarCopia(copia);
  const { doc: nuevo, cambios } = volverADocumento(doc, c, copia.ajustes || {});
  await reemplazar(nuevo, 'volver');
  return { cambios };
}

// Agrega lo de la copia sin quitar nada.
export async function importarCopia(copia) {
  await reemplazar(unirDocumentos(doc, validarCopia(copia)), 'importar');
}

// ---- Uso interno de sync.js ----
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
