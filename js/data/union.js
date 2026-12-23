// Unión de documentos por registro (módulo puro). Gana el updatedAt más reciente; nunca se pierde un id.
import { COLECCIONES, VERSION_ESQUEMA, FECHA_FABRICA } from './esquema.js';

function estable(v) {
  return JSON.stringify(v, (k, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : x);
}

export function unirRegistros(a, b) {
  if (!a) return b;
  if (!b) return a;
  const ua = a.updatedAt || '';
  const ub = b.updatedAt || '';
  if (ua !== ub) return ua > ub ? a : b;
  if (!!a.deleted !== !!b.deleted) return a.deleted ? a : b;
  return estable(a) >= estable(b) ? a : b;
}

const tieneDatos = (doc) => COLECCIONES.some((c) => doc.colecciones?.[c]?.length);

// Gana el bloque más reciente, pero las claves que solo trae el otro (la guía) se conservan.
// Si un lado no tiene datos propios (celular nuevo), mandan los ajustes del que sí tiene.
function unirAjustes(a, b, datosA, datosB) {
  if (datosA !== datosB && a && b) {
    const [vacio, lleno] = datosA ? [b, a] : [a, b];
    return { ...vacio, ...lleno, updatedAt: [a.updatedAt || '', b.updatedAt || ''].sort().pop() };
  }
  const g = unirRegistros(a, b);
  const p = g === a ? b : a;
  return { ...(p || {}), ...(g || {}) };
}

export function unirDocumentos(local, remoto) {
  const colecciones = {};
  // También las colecciones desconocidas (de una versión futura): nunca se pierden al unir.
  const nombres = new Set(COLECCIONES);
  for (const doc of [local, remoto]) for (const [c, l] of Object.entries(doc.colecciones || {})) if (Array.isArray(l)) nombres.add(c);
  for (const c of nombres) {
    const mapa = new Map();
    for (const r of [...(local.colecciones?.[c] || []), ...(remoto.colecciones?.[c] || [])]) mapa.set(r.id, unirRegistros(mapa.get(r.id), r));
    colecciones[c] = [...mapa.values()].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  }
  return {
    app: 'finanzas-al-korte',
    version: Math.max(local.version || 1, remoto.version || 1, VERSION_ESQUEMA),
    actualizado: [local.actualizado, remoto.actualizado, FECHA_FABRICA].filter(Boolean).sort().pop(),
    ajustes: unirAjustes(local.ajustes, remoto.ajustes, tieneDatos(local), tieneDatos(remoto)),
    colecciones,
  };
}

// ---------- Volver a una copia ----------
const sinMarca = (r) => estable({ ...r, updatedAt: undefined });

// Deja `actual` como `copia` (ambos ya migrados). Todo queda con la hora `en` para que gane al unir con Drive u otro celular.
// Devuelve el documento nuevo (no muta) y cuántos registros cambian a la vista.
export function volverADocumento(actual, copia, ajustesCopia, en = new Date().toISOString()) {
  const tope = [actual, copia].flatMap((d) => Object.values(d.colecciones).flat()).reduce((m, r) => (r.updatedAt > m ? r.updatedAt : m), '');
  const t = tope >= en ? new Date(Date.parse(tope) + 1).toISOString() : en; // un reloj adelantado no le gana a volver
  const colecciones = {};
  let cambios = 0;
  for (const c of new Set([...Object.keys(actual.colecciones), ...Object.keys(copia.colecciones)])) {
    const mios = new Map((actual.colecciones[c] || []).map((r) => [r.id, r]));
    const suyos = new Map((copia.colecciones[c] || []).map((r) => [r.id, r]));
    colecciones[c] = [...new Set([...mios.keys(), ...suyos.keys()])].sort().map((id) => {
      const mio = mios.get(id), suyo = suyos.get(id);
      const queda = suyo && !suyo.deleted;
      const hay = mio && !mio.deleted;
      if (queda ? !hay || sinMarca(mio) !== sinMarca(suyo) : hay) cambios++;
      return queda ? { ...suyo, updatedAt: t } : { ...(mio || suyo), deleted: true, updatedAt: t };
    });
  }
  return { doc: { ...actual, ajustes: { ...actual.ajustes, ...ajustesCopia, updatedAt: t }, colecciones }, cambios };
}
