// Esquema de datos de Finanzas al Korte (módulo puro: no toca el navegador).
import { esFechaValida } from '../core/fechas.js';
export const VERSION_ESQUEMA = 1;
export const COLECCIONES = ['cuentas', 'clientes', 'prestamos', 'pagos', 'movimientos', 'productos', 'movInventario'];
export const FECHA_FABRICA = '2000-01-01T00:00:00.000Z';

export function documentoVacio() {
  return {
    app: 'finanzas-al-korte', version: VERSION_ESQUEMA, actualizado: FECHA_FABRICA, ajustes: { updatedAt: FECHA_FABRICA },
    colecciones: Object.fromEntries(COLECCIONES.map((c) => [c, []])),
  };
}

const limpiar = (lista) => lista
  .filter((r) => r && typeof r === 'object' && typeof r.id === 'string' && r.id)
  .map((r) => ({ createdAt: FECHA_FABRICA, updatedAt: FECHA_FABRICA, ...r, deleted: r.deleted === true }));

// Completa lo que falte sin mutar la entrada. Lanza Error si el documento es de una versión más nueva.
// Conserva colecciones desconocidas (de una versión futura) para no borrarlas al unir.
export function migrar(doc) {
  if (!doc || typeof doc !== 'object') throw new Error('Documento inválido');
  if (Number(doc.version ?? 1) > VERSION_ESQUEMA) throw new Error('Los datos son de una versión más nueva: actualiza la app');
  const origen = doc.colecciones && typeof doc.colecciones === 'object' ? doc.colecciones : {};
  const colecciones = {};
  for (const c of new Set([...COLECCIONES, ...Object.keys(origen)])) {
    if (COLECCIONES.includes(c) || Array.isArray(origen[c])) colecciones[c] = limpiar(Array.isArray(origen[c]) ? origen[c] : []);
  }
  return {
    app: 'finanzas-al-korte',
    version: VERSION_ESQUEMA,
    actualizado: typeof doc.actualizado === 'string' ? doc.actualizado : FECHA_FABRICA,
    ajustes: { updatedAt: FECHA_FABRICA, ...(doc.ajustes || {}) },
    colecciones,
  };
}

// Cifras y fechas de las colecciones de plata: si vienen, deben ser números y fechas reales.
const PLATA = {
  cuentas: ['saldoInicial'], prestamos: ['entregado', 'totalDevolver', 'arrastre', 'valorCuota', 'fechaInicio'],
  pagos: ['valor', 'fecha'], movimientos: ['valor', 'fecha'], productos: ['precio'], movInventario: ['valor', 'unidades', 'fecha'],
};

// Cuántos registros vivos traen un dato dañado. Un campo que falta no cuenta.
export function registrosDanados(doc) {
  let n = 0;
  for (const [col, campos] of Object.entries(PLATA)) {
    n += (doc?.colecciones?.[col] || []).filter((r) => r && !r.deleted && campos.some((k) => {
      const v = r[k];
      if (v === undefined || v === null || v === '') return false;
      return /^fecha|Fecha/.test(k) ? !esFechaValida(v) : !Number.isFinite(v);
    })).length;
  }
  return n;
}

export function nuevoId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}
