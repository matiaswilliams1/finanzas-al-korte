// Compraventa: inventario con costo promedio ponderado. Módulo puro (sin store ni interfaz).
import { esFechaValida, sumarDias } from './fechas.js';
import { normalizarPrestamo, calcularCuota, pagadoDeMas } from './prestamos.js';
import { normalizarDeuda } from './deudas.js';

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

/** Lo que le cuesta vender `unidades` en esa fecha, según el historial. */
export function costoVenta(producto, movs, unidades, fecha) {
  const e = estadoProducto(producto, [...(movs || []), { id: '__h', productoId: producto.id, tipo: 'venta', unidades, valor: 0, fecha, createdAt: '9' }]);
  return e.ventas.find((x) => x.movId === '__h')?.costo ?? 0;
}

/** Para la venta rápida: lo que más se vende en 60 días (y si no, lo que más hay). `unidades` = vendidas en ese tiempo. */
export function masVendidos(datos, hoy, max = 6) {
  const movs = datos.movInventario || [];
  const desde = sumarDias(hoy, -59);
  const vendidas = new Map();
  for (const m of vivos(movs)) if (m.tipo === 'venta' && m.fecha >= desde && m.fecha <= hoy) vendidas.set(m.productoId, (vendidas.get(m.productoId) || 0) + m.unidades);
  return vivos(datos.productos)
    .filter((p) => !p.archivado && p.precio > 0)
    .map((p) => ({ producto: p, unidades: vendidas.get(p.id) || 0, hay: estadoProducto(p, movs).unidades }))
    .filter((x) => x.producto.propio || x.hay > 0)
    .sort((a, b) => b.unidades - a.unidades || b.hay - a.hay || a.producto.nombre.localeCompare(b.producto.nombre, 'es'))
    .slice(0, max)
    .map(({ producto, unidades }) => ({ producto, unidades }));
}

const llaveNombre = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Factura de surtido: líneas escritas { nombre, unidades, valor, precio } → una por producto (el existente o uno nuevo).
 * errores = { 'nombre-0': texto, 'uni-0': …, 'val-0': … } por línea escrita. */
export function armarFactura(lineas, productos) {
  const errores = {};
  const porNombre = new Map(vivos(productos).filter((p) => !p.archivado).map((p) => [llaveNombre(p.nombre), p]));
  const juntas = new Map();
  (lineas || []).forEach((l, i) => {
    const nombre = String(l.nombre || '').trim();
    if (!nombre) errores[`nombre-${i}`] = 'Escribe qué llegó';
    if (!esEntero(l.unidades) || l.unidades < 1) errores[`uni-${i}`] = 'Mínimo 1';
    if (!esEntero(l.valor) || l.valor < 1) errores[`val-${i}`] = 'Escribe cuánto costó';
    const k = llaveNombre(nombre);
    const x = juntas.get(k) || { producto: porNombre.get(k) || null, nombre: porNombre.get(k)?.nombre || nombre, unidades: 0, valor: 0, precio: 0 };
    x.unidades += l.unidades || 0; x.valor += l.valor || 0;
    if (l.precio > 0) x.precio = l.precio;
    juntas.set(k, x);
  });
  const salida = [...juntas.values()];
  return { ok: !!salida.length && !Object.keys(errores).length, errores, lineas: salida, total: salida.reduce((s, l) => s + l.valor, 0) };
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
    const createdAt = (movs || []).find((m) => m.id === editandoId)?.createdAt || '9'; // al editar, la venta sigue en su puesto del día
    // Si la historia ya venía en negativo (dos celulares vendieron lo último), eso no tranca lo nuevo.
    const antes = estadoProducto(producto, movs || []).minUnidades;
    if (unidades > disp) e.unidades = disp <= 0 ? 'No tienes unidades de este producto' : `Solo tienes ${textoUnidades(disp)}`;
    else if (esFechaValida(fecha) && estadoProducto(producto, [...sinEsta, { id: '__v', productoId: producto.id, tipo: 'venta', unidades, valor: 1, fecha, createdAt }]).minUnidades < antes) e.unidades = 'En esa fecha todavía no tenías esas unidades: revisa la fecha de la venta';
  }
  if (!esEntero(valor) || valor < 1) e.valor = 'Escribe el valor de la venta';
  if (credito) { if (!clienteId) e.clienteId = 'Elige el cliente al que le vendes a crédito'; }
  else if (!cuentaId) e.cuentaId = 'Elige la cuenta donde entró la plata';
  if (!esFechaValida(fecha)) e.fecha = 'Elige una fecha válida';
  return { ok: Object.keys(e).length === 0, errores: e };
}

/**
 * Venta a crédito = movimiento de inventario + préstamo enlazado (origen 'venta').
 * plan = { totalDevolver, numCuotas, frecuencia, fechaPrimeraCuota?, valorCuota? }
 */
/** V30: «3 × Blusa floral»; con varios productos, «Blusa floral, Jean y 1 más». */
export function notaVenta(lineas) {
  const l = (lineas || []).filter((x) => x?.producto?.nombre);
  if (!l.length) return '';
  if (l.length === 1) return `${l[0].unidades} × ${l[0].producto.nombre}`;
  const n = l.map((x) => x.producto.nombre);
  return n.length === 2 ? `${n[0]} y ${n[1]}` : `${n[0]}, ${n[1]} y ${n.length - 2} más`;
}

export function crearVentaCredito({ ventaId, prestamoId, producto, unidades, valorContado, clienteId, fecha, plan, ajustes }) {
  const prestamo = {
    id: prestamoId,
    ...normalizarPrestamo({
      ...plan, clienteId, entregado: valorContado, cuentaId: null, fechaInicio: fecha,
      origen: 'venta', ventaId, negocioId: producto.negocioId, nota: notaVenta([{ producto, unidades }]),
    }, ajustes || {}),
  };
  const mov = {
    id: ventaId, productoId: producto.id, tipo: 'venta', unidades, valor: valorContado, fecha,
    cuentaId: null, clienteId, prestamoId, negocioId: producto.negocioId, nota: '',
  };
  return { mov, prestamo };
}

/** Compra fiada al proveedor: deuda sin interés con una sola cuota en la fecha pactada. */
export function deudaProveedor({ id, compraId, proveedor, valor, fecha, fechaPago, negocioId, producto, unidades }) {
  const nombre = typeof producto === 'string' ? producto : producto?.nombre;
  return {
    id,
    ...normalizarDeuda({
      acreedor: String(proveedor || '').trim(), totalPagar: valor, recibido: 0, tasaMensual: 0, numCuotas: 1, valorCuota: valor,
      frecuencia: 'mensual', fechaInicio: fecha, fechaPrimeraCuota: fechaPago, categoriaId: 'cat-otros-gasto',
      negocioId: negocioId || 'neg-personal', estado: 'activa', compraId,
      notas: nombre ? `Mercancía: ${nombre}${unidades ? ` (${unidades} u.)` : ''}` : '',
    }),
  };
}

/** Una factura fiada de varios productos es UNA deuda; sus compras comparten el deudaId. */
export function deudaFactura({ id, proveedor, valor, productos, fecha, fechaPago, negocioId }) {
  return { ...deudaProveedor({ id, compraId: null, proveedor, valor, fecha, fechaPago, negocioId }), factura: true, notas: textoSurtido(productos) };
}
const textoSurtido = (n) => `Surtido · ${n} producto${n === 1 ? '' : 's'}`;
export const lineasFactura = (movs, deudaId) => vivos(movs).filter((m) => m.deudaId === deudaId);
export const valorFactura = (movs, deudaId) => lineasFactura(movs, deudaId).reduce((s, m) => s + m.valor, 0);

/** Qué le pasa a la deuda de una factura al corregir una línea (`nuevo` = { valor, proveedor, fechaPago }) o borrarla (null).
 * Devuelve { borrar: true } si era la última, o { borrar: false, cambios }. */
export function cambiosDeudaFactura(deuda, movs, movId, nuevo) {
  const lineas = lineasFactura(movs, deuda.id);
  if (!nuevo && lineas.every((m) => m.id === movId)) return { borrar: true };
  const suma = lineas.reduce((s, m) => s + m.valor, 0);
  const antes = { proveedor: deuda.acreedor, valor: suma, fecha: deuda.fechaInicio, fechaPago: deuda.fechaPrimeraCuota, negocioId: deuda.negocioId };
  const vieja = lineas.find((m) => m.id === movId)?.valor || 0;
  const cambios = cambiosDeudaCompra(deuda, antes, { ...antes, valor: suma - vieja + (nuevo?.valor || 0), proveedor: nuevo?.proveedor || antes.proveedor, fechaPago: nuevo?.fechaPago || antes.fechaPago });
  if (!nuevo && /^Surtido · \d+ productos?$/.test(deuda.notas || '')) cambios.notas = textoSurtido(lineas.length - 1);
  return { borrar: false, cambios };
}

/** Editar la compra solo lleva a su deuda lo que cambió en la compra: las cuotas, la tasa, las notas y el estado puestos en Deudas se quedan.
 * antes y ahora: lo que decía y lo que dice la compra ({ proveedor, valor, fecha, fechaPago, negocioId, producto, unidades }). */
export function cambiosDeudaCompra(deuda, antes, ahora) {
  const [a, b] = [antes, ahora].map((c) => deudaProveedor({ ...c, id: deuda.id, compraId: deuda.compraId }));
  const c = Object.fromEntries(Object.entries(b).filter(([k, v]) => a[k] !== v));
  if (c.notas !== undefined && deuda.notas && !/^Mercancía: .+ \(\d+ u\.\)$/.test(deuda.notas)) delete c.notas;
  if (deudaSinCambiar(deuda, antes.valor)) return c;
  for (const k of ['fechaInicio', 'fechaPrimeraCuota', 'totalPagar', 'valorCuota']) delete c[k];
  if (ahora.valor === antes.valor) return c;
  // Con otro valor se conservan las cuotas: si debía todo (o con intereses), sube o baja en proporción; si había dado una parte, la diferencia va a la deuda.
  const nuevo = (v) => (v < antes.valor ? v + ahora.valor - antes.valor : Math.round((v * ahora.valor) / antes.valor));
  if (deuda.saldoCapital > 0) c.saldoCapital = nuevo(deuda.saldoCapital);
  c.totalPagar = nuevo(deuda.totalPagar);
  if (!deuda.soloIntereses) c.valorCuota = Math.round(c.totalPagar / deuda.numCuotas);
  return c;
}
/** La deuda sigue siendo un solo pago por el valor de la compra: la fecha se puede mover desde la compra. */
export const deudaSinCambiar = (d, valor) => !d.yaExistia && !d.cambios?.length && !d.soloIntereses && !(d.tasaMensual > 0) && d.numCuotas === 1 && d.totalPagar === valor;

/** X17: el registro de la tarjeta de una compra de mercancía. Es deuda de la tarjeta, no gasto. */
export function compraDeTarjeta({ movInventarioId, tarjetaId, cuotas, valor, fecha, producto, unidades, negocioId, nota }) {
  return {
    movInventarioId, tarjetaId, cuotas, valor, fecha, nota: nota || '',
    descripcion: `Mercancía: ${producto} (${unidades} u.)`, categoriaId: 'cat-otros-gasto', negocioId: negocioId || 'neg-personal',
  };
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

/** Valida el carrito: cada producto con sus unidades sumadas. errores = { clave: texto } (clave por producto: u:<id>, v:<id>). */
export function validarCarrito({ lineas, movs, modo, cuentaId, clienteId, fecha }) {
  const e = {};
  const juntas = juntarLineas(lineas);
  if (!juntas.length) e.productoId = 'Elige al menos un producto';
  for (const l of juntas) {
    const r = validarVenta({ producto: l.producto, movs, unidades: l.unidades, valor: l.valor, cuentaId: modo === 'contado' ? cuentaId : null, credito: modo !== 'contado', clienteId, fecha });
    for (const [k, v] of Object.entries(r.errores)) {
      if (k === 'unidades') e[`u:${l.producto.id}`] = v;
      else if (k === 'valor') e[`v:${l.producto.id}`] = v;
      else e[k] = v;
    }
  }
  return { ok: Object.keys(e).length === 0, errores: e };
}

/**
 * Venta con varios productos. modo 'contado' (cuentaId), 'fiado' (una cuota a 30 días, sin recargo) o 'cuotas' (plan de la persona).
 * Todos los movs llevan grupoVenta = movIds[0]; fiado y cuotas crean UN préstamo.
 */
export function crearVentaCarrito({ lineas, ids, modo = 'contado', cuentaId = null, clienteId = null, fecha, plan, ajustes, fechaCobro = null }) {
  const juntas = juntarLineas(lineas);
  const movIds = ids?.movIds || [];
  const grupoVenta = movIds[0];
  const credito = modo === 'fiado' || modo === 'cuotas';
  const prestamoId = credito ? ids?.prestamoId : null;
  const movs = juntas.map((l, i) => ({
    id: movIds[i], productoId: l.producto.id, tipo: 'venta', unidades: l.unidades, valor: l.valor, fecha,
    cuentaId: credito ? null : cuentaId, clienteId: clienteId || null, prestamoId: prestamoId || null,
    negocioId: l.producto.negocioId, nota: '', grupoVenta,
    ...(Number.isInteger(l.costo) ? { costo: l.costo } : {}),
  }));
  if (!credito) return { movs, prestamo: null };
  const entregado = juntas.reduce((s, l) => s + l.valor, 0);
  const planFinal = modo === 'fiado'
    ? { numCuotas: 1, totalDevolver: entregado, valorCuota: entregado, frecuencia: 'mensual', fechaPrimeraCuota: sumarDias(fecha, 30), mora: { porcentaje: 0, base: 'saldo', periodicidad: 'mensual' } }
    : plan;
  const prestamo = {
    id: prestamoId,
    ...normalizarPrestamo({
      ...planFinal, clienteId, entregado, cuentaId: null, fechaInicio: fecha, origen: 'venta', ventaId: grupoVenta,
      negocioId: juntas[0]?.producto.negocioId, nota: notaVenta(juntas), ...(modo === 'fiado' ? { fiado: true, fechaCobro: fechaCobro && esFechaValida(fechaCobro) ? fechaCobro : null } : {}),
    }, ajustes || {}),
  };
  return { movs, prestamo };
}

/** V22: todo lo que se borra con una venta: sus líneas, el préstamo enlazado y los pagos de ese préstamo. */
export function planBorrarVenta(datos, movId) {
  const movs = vivos(datos.movInventario);
  const m = movs.find((x) => x.id === movId);
  if (!m) return { movIds: [], prestamoId: null, pagoIds: [] };
  const grupo = m.grupoVenta ? movs.filter((x) => x.grupoVenta === m.grupoVenta) : [m];
  const prestamoId = grupo.map((x) => x.prestamoId).find(Boolean) || null;
  const pagoIds = prestamoId ? vivos(datos.pagos).filter((g) => g.prestamoId === prestamoId).map((g) => g.id) : [];
  return { movIds: grupo.map((x) => x.id), prestamoId, pagoIds };
}

/** «Devolvió»: saca `unidades` de una línea de venta. Si fue fiada o a cuotas, la deuda baja en la parte del total que era de esa prenda
 * (la rebaja o el recargo se reparten) y los abonos se quedan. `sobra` = lo abonado por encima de lo que queda debiendo.
 * Devuelve { mov, prestamo (cambios o null), devuelto, baja, total, sobra } o null si la venta quedaría vacía o no hay tantas. */
export function planDevolucion(datos, movId, unidades, hoy) {
  const movs = vivos(datos.movInventario);
  const m = movs.find((x) => x.id === movId && x.tipo === 'venta');
  if (!m || !esEntero(unidades) || unidades < 1) return null;
  const grupo = m.grupoVenta ? movs.filter((x) => x.grupoVenta === m.grupoVenta) : [m];
  const quedan = m.unidades - unidades;
  if (quedan < 0 || (!quedan && grupo.length === 1)) return null;
  const valorMov = Math.round((m.valor * quedan) / m.unidades);
  const devuelto = m.valor - valorMov;
  const mov = quedan ? { unidades: quedan, valor: valorMov, ...(Number.isInteger(m.costo) ? { costo: Math.round((m.costo * quedan) / m.unidades) } : {}) } : { deleted: true };
  const p = m.prestamoId ? vivos(datos.prestamos).find((x) => x.id === m.prestamoId) : null;
  if (!p) return { mov, prestamo: null, devuelto, baja: devuelto, total: 0, sobra: 0 };
  const contado = grupo.reduce((s, x) => s + x.valor, 0);
  const baja = Math.round((p.totalDevolver * devuelto) / contado);
  const total = p.totalDevolver - baja;
  const prestamo = { totalDevolver: total, entregado: Math.max(0, p.entregado - devuelto), valorCuota: calcularCuota({ totalDevolver: total, numCuotas: p.numCuotas }) };
  const lineas = (l) => l.map((x) => ({ producto: vivos(datos.productos).find((y) => y.id === x.productoId), unidades: x.unidades }));
  if (p.nota === notaVenta(lineas(grupo))) prestamo.nota = notaVenta(lineas(grupo.map((x) => (x === m ? { ...x, unidades: quedan } : x)).filter((x) => x.unidades > 0)));
  return { mov, prestamo, devuelto, baja, total, sobra: pagadoDeMas(datos, { ...p, ...prestamo }, hoy) };
}

/** «Te falta devolverle»: se calcula, no se guarda. Solo ventas fiadas o a cuotas. */
export function porDevolver(datos, prestamoId, hoy) {
  const p = vivos(datos.prestamos).find((x) => x.id === prestamoId);
  return p && (p.origen === 'venta' || p.fiado) ? pagadoDeMas(datos, p, hoy) : 0;
}

/** Editar una venta fiada o a cuotas: sus líneas siguen al préstamo. Solo pasa lo que se cambió (así una venta vieja
 * descuadrada no se toca sola); el precio de contado se reparte en proporción y suma exacto.
 * Devuelve { lineas: [{ id, cambios }], error } (error: la fecha nueva deja el inventario en negativo). */
export function planEditarVenta(datos, p, nuevo) {
  const movs = vivos(datos.movInventario);
  const suyas = movs.filter((m) => m.tipo === 'venta' && (m.prestamoId === p.id || (p.ventaId && m.id === p.ventaId)));
  const antes = suyas.reduce((s, m) => s + m.valor, 0);
  const reparte = nuevo.entregado !== p.entregado && nuevo.entregado > 0 && antes > 0;
  let acumulado = 0, repartido = 0;
  const lineas = suyas.map((m) => {
    const cambios = {};
    if (reparte) {
      acumulado += m.valor;
      const hasta = Math.round((nuevo.entregado * acumulado) / antes);
      cambios.valor = hasta - repartido;
      repartido = hasta;
    }
    if (nuevo.clienteId !== p.clienteId) cambios.clienteId = nuevo.clienteId;
    if (nuevo.fechaInicio !== p.fechaInicio) cambios.fecha = nuevo.fechaInicio;
    if ((nuevo.negocioId || null) !== (p.negocioId || null)) cambios.negocioId = nuevo.negocioId;
    return { id: m.id, cambios };
  }).filter((x) => Object.keys(x.cambios).length);
  const despues = movs.map((m) => ({ ...m, ...lineas.find((x) => x.id === m.id)?.cambios }));
  const sinStock = vivos(datos.productos).some((prod) => suyas.some((m) => m.productoId === prod.id)
    && estadoProducto(prod, despues).minUnidades < 0 && estadoProducto(prod, movs).minUnidades >= 0);
  return { lineas, error: sinStock ? 'En esa fecha todavía no tenías esas unidades: revisa la fecha' : null };
}

/** Devolver plata de lo abonado: se descuenta de los abonos más nuevos, así sale de la cuenta donde entró. */
export function planReembolso(datos, prestamoId, valor) {
  const abonos = vivos(datos.pagos).filter((g) => g.prestamoId === prestamoId && g.tipo === 'pago')
    .sort((a, b) => porFecha(b, a));
  const out = [];
  let resta = valor;
  for (const g of abonos) {
    if (resta <= 0) break;
    out.push({ id: g.id, cuentaId: g.cuentaId, cambios: g.valor <= resta ? { deleted: true } : { valor: g.valor - resta } });
    resta -= g.valor;
  }
  return out;
}

export function valorInventario(datos) {
  const movs = datos.movInventario || [];
  return vivos(datos.productos) // archivado no es vendido: la mercancía sigue ahí
    .reduce((s, p) => s + estadoProducto(p, movs).valorInventario, 0);
}

export function aportePatrimonio(datos) {
  return { tienes: [{ id: 'inventario', emoji: '📦', texto: 'Inventario (a costo)', valor: valorInventario(datos), ayuda: 'valor-inventario', ruta: 'inventario' }], debes: [] };
}

/** Ganancia de cada venta como ingreso (o gasto si se vendió con pérdida) en la fecha de la venta. */
export function transaccionesInventario(datos, desde, hasta) {
  const out = [];
  const movs = datos.movInventario || [];
  for (const p of vivos(datos.productos)) {
    for (const v of estadoProducto(p, movs).ventas) {
      if ((desde && v.fecha < desde) || (hasta && v.fecha > hasta)) continue;
      if (v.ganancia === 0) continue;
      const m = movs.find((x) => x.id === v.movId);
      const perdida = v.ganancia < 0;
      out.push({
        fecha: v.fecha, tipo: perdida ? 'gasto' : 'ingreso', valor: Math.abs(v.ganancia),
        categoriaId: perdida ? 'cat-otros-gasto' : 'cat-ventas',
        negocioId: m?.negocioId || p.negocioId || 'neg-personal',
        origen: 'movInventario', ref: { col: 'movInventario', id: v.movId },
        texto: perdida ? `Venta con pérdida · ${p.nombre}` : `Venta · ${p.nombre}`,
      });
    }
    for (const l of estadoProducto(p, movs).perdidas) {
      if ((desde && l.fecha < desde) || (hasta && l.fecha > hasta) || l.costo <= 0) continue;
      out.push({
        fecha: l.fecha, tipo: 'gasto', valor: l.costo, categoriaId: 'cat-otros-gasto', negocioId: p.negocioId || 'neg-personal',
        origen: 'movInventario', ref: { col: 'movInventario', id: l.movId }, texto: `Pérdida de inventario · ${p.nombre}`,
      });
    }
  }
  return out;
}

export function alertasInventario(datos) {
  const movs = datos.movInventario || [];
  const out = [];
  for (const p of vivos(datos.productos)) {
    if (p.archivado) continue;
    const est = estadoProducto(p, movs);
    if (!est.bajo) continue;
    const u = Math.max(0, est.unidades);
    out.push({
      id: `inventario-bajo-${p.id}`, tono: 'alerta', emoji: '📦',
      texto: u === 0 ? `Se te acabó ${p.nombre}` : u === 1 ? `Te queda 1 unidad de ${p.nombre}` : `Te quedan ${u} unidades de ${p.nombre}`,
      ruta: `producto?id=${p.id}`, prioridad: u === 0 ? 2 : 1,
    });
  }
  return out;
}
