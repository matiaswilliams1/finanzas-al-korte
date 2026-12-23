// Compraventa: inventario con costo promedio ponderado. Módulo puro (sin store ni interfaz).
import { esFechaValida, sumarDias } from './fechas.js';
import { normalizarPrestamo } from './prestamos.js';

const vivos = (l) => (l || []).filter((x) => x && !x.deleted);
const esEntero = (n) => Number.isInteger(n);
const porFecha = (a, b) => String(a.fecha).localeCompare(String(b.fecha)) || String(a.createdAt || '').localeCompare(String(b.createdAt || ''));

// V14: «Ya lo tenía» es lo que había antes de todo: va primero sin importar la fecha en que se anotó.
const esInicial = (m) => m.tipo === 'compra' && !m.cuentaId && m.nota === 'Inventario inicial';

/** Unidades, costo promedio y ganancia de un producto a partir de sus movimientos. */
export function estadoProducto(producto, movs) {
  const lista = vivos(movs).filter((m) => m.productoId === producto.id).sort((a, b) => (esInicial(b) - esInicial(a)) || porFecha(a, b));
  // v = pesos que vale lo que queda. Así siempre cuadra: comprado + sobrantes = vendido a costo + perdido + queda.
  let u = 0, v = 0, cp = 0, vendidas = 0, gananciaTotal = 0, minUnidades = 0, sobrantes = 0;
  const ventas = [], perdidas = [];
  // Saca n unidades y devuelve su costo; sin existencias suficientes usa el respaldo (ventas viejas sin compras).
  const sacar = (n, respaldo) => {
    const hay = u > 0 && n <= u;
    const costo = hay ? (n === u ? v : Math.round((v * n) / u)) : (Number.isInteger(respaldo) && respaldo >= 0 ? respaldo : Math.round(n * cp));
    u -= n;
    v = hay ? v - costo : Math.round(u * cp);
    if (u > 0) cp = v / u;
    return costo;
  };
  for (const m of lista) {
    if (m.tipo === 'compra') {
      const habia = u > 0;
      u += m.unidades;
      if (habia) { v += m.valor; cp = v / u; } else { cp = m.valor / m.unidades; v = Math.round(u * cp); }
    } else if (m.tipo === 'venta') {
      // X56: el costo sale del historial en orden; el guardado en la venta es solo respaldo.
      // Lo que la persona produce (propio) puede venderse sin existencias: solo cuesta lo que sí estaba anotado.
      // m.propio: se vendió así y luego la persona quitó «lo hago yo»; la venta sigue valiendo.
      const sinHaber = (producto.propio || m.propio) && m.unidades > u;
      const costo = sinHaber ? (u > 0 ? sacar(u) : 0) : sacar(m.unidades, m.costo);
      const ganancia = m.valor - costo;
      ventas.push({ movId: m.id, fecha: m.fecha, unidades: m.unidades, valor: m.valor, costo, ganancia, ...(sinHaber ? { sinHaber } : {}) });
      vendidas += m.unidades; gananciaTotal += ganancia;
    } else if (m.tipo === 'ajuste') {
      if (m.unidades < 0) perdidas.push({ movId: m.id, fecha: m.fecha, unidades: -m.unidades, costo: sacar(-m.unidades) });
      else {
        const extra = Math.round(m.unidades * cp);
        const habia = u > 0;
        u += m.unidades; sobrantes += extra;
        v = habia ? v + extra : Math.round(u * cp);
      }
    }
    minUnidades = Math.min(minUnidades, u);
  }
  const minimo = producto.minimo || 0;
  return {
    unidades: u,
    costoPromedio: cp,
    valorInventario: u > 0 ? Math.max(0, v) : 0,
    sobrantes,
    vendidas,
    gananciaTotal,
    bajo: !producto.propio && minimo > 0 && u <= minimo,
    ventas,
    perdidas,
    minUnidades, // el punto más bajo de unidades en toda la historia: negativo = una venta quedó sin stock en su fecha
  };
}

const textoUnidades = (n) => `${n} unidad${n === 1 ? '' : 'es'}`;

/** cuentaId es opcional: sin cuenta, la compra es mercancía que ya tenías (no descuenta de ninguna cuenta). */
export function validarCompra({ producto, unidades, valor, cuentaId, fecha }) {
  const e = {};
  if (!producto) e.productoId = 'Elige un producto';
  if (!esEntero(unidades) || unidades < 1) e.unidades = 'Escribe cuántas unidades compraste (mínimo 1)';
  if (!esEntero(valor) || valor < 1) e.valor = 'Escribe cuánto pagaste en total';
  if (cuentaId !== null && cuentaId !== undefined && typeof cuentaId !== 'string') e.cuentaId = 'Cuenta no válida';
  if (!esFechaValida(fecha)) e.fecha = 'Elige una fecha válida';
  return { ok: Object.keys(e).length === 0, errores: e };
}

export function validarVenta({ producto, movs, unidades, valor, cuentaId, credito, clienteId, fecha, editandoId = null }) {
  const e = {};
  if (!producto) e.productoId = 'Elige un producto';
  if (!esEntero(unidades) || unidades < 1) e.unidades = 'Escribe cuántas unidades vendiste (mínimo 1)';
  else if (producto && !producto.propio) {
    const sinEsta = (movs || []).filter((m) => m.id !== editandoId);
    const disp = estadoProducto(producto, sinEsta).unidades;
    if (unidades > disp) e.unidades = disp <= 0 ? 'No tienes unidades de este producto' : `Solo tienes ${textoUnidades(disp)}`;
    else if (esFechaValida(fecha) && estadoProducto(producto, [...sinEsta, { id: '__v', productoId: producto.id, tipo: 'venta', unidades, valor: 1, fecha, createdAt: '9' }]).minUnidades < 0) e.unidades = 'En esa fecha todavía no tenías esas unidades: revisa la fecha de la venta';
  }
  if (!esEntero(valor) || valor < 1) e.valor = 'Escribe el valor de la venta';
  if (credito) { if (!clienteId) e.clienteId = 'Elige el cliente al que le vendes a crédito'; }
  else if (!cuentaId) e.cuentaId = 'Elige la cuenta donde entró la plata';
  if (!esFechaValida(fecha)) e.fecha = 'Elige una fecha válida';
  return { ok: Object.keys(e).length === 0, errores: e };
}

/** V30: «3 × Blusa floral»; con varios productos, «Blusa floral, Jean y 1 más». */
export function notaVenta(lineas) {
  const l = (lineas || []).filter((x) => x?.producto?.nombre);
  if (!l.length) return '';
  if (l.length === 1) return `${l[0].unidades} × ${l[0].producto.nombre}`;
  const n = l.map((x) => x.producto.nombre);
  return n.length === 2 ? `${n[0]} y ${n[1]}` : `${n[0]}, ${n[1]} y ${n.length - 2} más`;
}

/** Junta las líneas del mismo producto (suma unidades, valor y costo si lo traen). */
export function juntarLineas(lineas) {
  const por = new Map();
  for (const l of lineas || []) {
    const pid = l.producto?.id;
    if (!pid) continue;
    const x = por.get(pid) || { producto: l.producto, unidades: 0, valor: 0, costo: null };
    x.unidades += l.unidades || 0; x.valor += l.valor || 0;
    if (Number.isInteger(l.costo)) x.costo = (x.costo || 0) + l.costo;
    por.set(pid, x);
  }
  return [...por.values()];
}

/**
 * Venta con varios productos. modo 'contado' (cuentaId) o 'fiado' (una cuota a 30 días, sin recargo).
 * Todos los movs llevan grupoVenta = movIds[0]; el fiado crea UN préstamo.
 */
export function crearVentaCarrito({ lineas, ids, modo = 'contado', cuentaId = null, clienteId = null, fecha, ajustes, fechaCobro = null }) {
  const juntas = juntarLineas(lineas);
  const movIds = ids?.movIds || [];
  const grupoVenta = movIds[0];
  const credito = modo === 'fiado';
  const prestamoId = credito ? ids?.prestamoId : null;
  const movs = juntas.map((l, i) => ({
    id: movIds[i], productoId: l.producto.id, tipo: 'venta', unidades: l.unidades, valor: l.valor, fecha,
    cuentaId: credito ? null : cuentaId, clienteId: clienteId || null, prestamoId: prestamoId || null,
    negocioId: l.producto.negocioId, nota: '', grupoVenta,
    ...(Number.isInteger(l.costo) ? { costo: l.costo } : {}),
  }));
  if (!credito) return { movs, prestamo: null };
  const entregado = juntas.reduce((s, l) => s + l.valor, 0);
  const plan = { numCuotas: 1, totalDevolver: entregado, valorCuota: entregado, frecuencia: 'mensual', fechaPrimeraCuota: sumarDias(fecha, 30), mora: { porcentaje: 0, base: 'saldo', periodicidad: 'mensual' } };
  const prestamo = {
    id: prestamoId,
    ...normalizarPrestamo({
      ...plan, clienteId, entregado, cuentaId: null, fechaInicio: fecha, origen: 'venta', ventaId: grupoVenta,
      negocioId: juntas[0]?.producto.negocioId, nota: notaVenta(juntas), fiado: true, fechaCobro: fechaCobro && esFechaValida(fechaCobro) ? fechaCobro : null,
    }, ajustes || {}),
  };
  return { movs, prestamo };
}
