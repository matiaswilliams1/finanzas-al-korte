// Saldos de cuentas, cartera, patrimonio neto y flujos de caja. Módulo puro.
// No importa motores de otras piezas: lee los campos del esquema.
import { estadoPrestamo, pagadoDeMas, pagosDe } from './prestamos.js';
import { hoy as hoyBogota } from './fechas.js';
import { opcionesPago } from './anotar.js';

const vivos = (l) => (l || []).filter((x) => !x.deleted);
const por = (lista, id) => vivos(lista).find((x) => x.id === id);

// Todo lo que mueve una cuenta (sin el saldo inicial). Cada entrada: { cuentaId, fecha, valor con signo, titulo, detalle, ref, c, transferencia }.
export function entradas(datos) {
  const cuentas = vivos(datos.cuentas), clientes = vivos(datos.clientes), cats = vivos(datos.categorias);
  const nombreCuenta = (id) => (cuentas.find((c) => c.id === id) || {}).nombre || 'otra cuenta';
  const porId = (l) => new Map(vivos(l).reverse().map((x) => [x.id, x])); // al revés: gana el primero, como find
  const cli = porId(clientes), pres = porId(datos.prestamos), prods = porId(datos.productos);
  const nombreCliente = (id) => (cli.get(id) || {}).nombre || 'cliente';
  const nombreProducto = (id) => (prods.get(id) || {}).nombre || 'producto';
  const out = [];
  const poner = (cuentaId, fecha, valor, titulo, detalle, col, id, c, transferencia = false, negocioId = 'neg-personal', yaEnSaldo = false) => {
    if (cuentaId) out.push({ cuentaId, fecha, valor, titulo, detalle: [detalle, yaEnSaldo ? 'ya estaba en tu saldo' : ''].filter(Boolean).join(' · '), ref: { col, id }, c: c || '', transferencia, negocioId: negocioId || 'neg-personal', yaEnSaldo });
  };

  for (const m of vivos(datos.movimientos)) {
    const cat = cats.find((c) => c.id === m.categoriaId);
    const etiqueta = cat ? ` · ${cat.emoji} ${cat.nombre}` : '';
    if (m.tipo === 'gasto') poner(m.cuentaId, m.fecha, -m.valor, `Gasto${etiqueta}`, m.nota, 'movimientos', m.id, m.createdAt, false, m.negocioId, !!m.yaEnSaldo);
    else if (m.tipo === 'ingreso') poner(m.cuentaId, m.fecha, m.valor, `Entrada${etiqueta}`, m.nota, 'movimientos', m.id, m.createdAt, false, m.negocioId, !!m.yaEnSaldo);
    else if (m.tipo === 'transferencia') {
      poner(m.cuentaId, m.fecha, -m.valor, `Transferencia a ${nombreCuenta(m.cuentaDestinoId)}`, m.nota, 'movimientos', m.id, m.createdAt, true, m.negocioId);
      poner(m.cuentaDestinoId, m.fecha, m.valor, `Transferencia de ${nombreCuenta(m.cuentaId)}`, m.nota, 'movimientos', m.id, m.createdAt, true, m.negocioId);
    }
  }
  // Los importados de la nota no mueven plata: sus saldos de cuenta ya venían descontados.
  for (const p of vivos(datos.prestamos)) {
    if (p.entregado > 0 && !p.importado && p.origen !== 'venta') poner(p.cuentaId, p.fechaInicio, -p.entregado, `Préstamo a ${nombreCliente(p.clienteId)}`, p.nota, 'prestamos', p.id, p.createdAt, false, p.negocioId || 'neg-prestamos');
  }
  for (const g of vivos(datos.pagos)) {
    if (g.tipo !== 'pago') continue;
    const p = pres.get(g.prestamoId);
    poner(g.cuentaId, g.fecha, g.valor, `Abono de ${nombreCliente(p && p.clienteId)}`, g.nota, 'pagos', g.id, g.createdAt, false, (p && p.negocioId) || 'neg-prestamos');
  }

  // v2: inventario, servicios, comisiones, deudas y tarjetas.
  const negProd = (m) => m.negocioId || (prods.get(m.productoId) || {}).negocioId || 'neg-personal';
  for (const m of vivos(datos.movInventario)) {
    if (m.tipo === 'compra') poner(m.cuentaId, m.fecha, -m.valor, `Compra · ${nombreProducto(m.productoId)}`, m.nota, 'movInventario', m.id, m.createdAt, false, negProd(m));
    else if (m.tipo === 'venta') poner(m.cuentaId, m.fecha, m.valor, `Venta · ${nombreProducto(m.productoId)}`, m.nota, 'movInventario', m.id, m.createdAt, false, negProd(m));
  }
  for (const s of vivos(datos.serviciosPrestados)) {
    if (s.estado !== 'cobrado') continue;
    const nombre = s.descripcion || (por(datos.servicios, s.servicioId) || {}).nombre || 'servicio';
    poner(s.cuentaId, s.fechaCobro || s.fecha, s.valor, `Servicio · ${nombre}`, s.nota, 'serviciosPrestados', s.id, s.createdAt, false, s.negocioId || 'neg-servicios');
  }
  for (const k of vivos(datos.comisiones)) {
    if (k.estado === 'cobrada') poner(k.cuentaId, k.fechaCobro || k.fecha, k.valor, `Comisión · ${k.descripcion || 'comisión'}`, k.nota, 'comisiones', k.id, k.createdAt, false, k.negocioId || 'neg-comisiones');
  }
  for (const d of vivos(datos.deudas)) {
    if (d.recibido > 0) poner(d.cuentaId, d.fechaInicio, d.recibido, `Préstamo de ${d.acreedor}`, d.notas, 'deudas', d.id, d.createdAt, false, d.negocioId);
  }
  for (const g of vivos(datos.pagosDeuda)) {
    const d = por(datos.deudas, g.deudaId);
    poner(g.cuentaId, g.fecha, -g.valor, `${g.tipo === 'abono' ? 'Abono' : 'Pago'} a ${d ? d.acreedor : 'deuda'}`, g.nota, 'pagosDeuda', g.id, g.createdAt, false, d && d.negocioId);
  }
  for (const g of vivos(datos.pagosTarjeta)) {
    const t = por(datos.tarjetas, g.tarjetaId);
    poner(g.cuentaId, g.fecha, -g.valor, `Pago tarjeta ${t ? t.nombre : ''}`.trim(), g.nota, 'pagosTarjeta', g.id, g.createdAt);
  }
  // Avance en efectivo: plata prestada por la tarjeta que entra a una cuenta (como «te prestaron», no es ingreso).
  for (const k of vivos(datos.comprasTarjeta)) {
    if (!k.avance) continue;
    const t = por(datos.tarjetas, k.tarjetaId);
    poner(k.cuentaId, k.fecha, k.valor, `Avance de ${t ? t.nombre : 'tarjeta'}`, k.descripcion || k.nota, 'comprasTarjeta', k.id, k.createdAt, false, k.negocioId);
  }
  for (const g of vivos(datos.pagosEquipo)) {
    const p = (datos.equipo || []).find((x) => x.id === g.equipoId); // aunque se haya borrado, el pago conserva su nombre
    poner(g.cuentaId, g.fecha, -g.valor, `Pago a ${p ? p.nombre : g.nombre || 'tu equipo'}`, g.nota, 'pagosEquipo', g.id, g.createdAt, false, g.negocioId);
  }
  return out;
}

// X37: lo anotado con fecha vieja que ya venía contado en el saldo escrito (yaEnSaldo) se le descuenta a ese saldo,
// para que el movimiento salga en listas y reportes sin cambiar el saldo de hoy.
export function saldoInicialReal(datos, cuenta) {
  let s = cuenta?.saldoInicial || 0;
  for (const m of vivos(datos.movimientos)) {
    if (!m.yaEnSaldo || m.cuentaId !== cuenta?.id) continue;
    if (m.tipo === 'ingreso') s -= m.valor;
    else if (m.tipo === 'gasto') s += m.valor;
  }
  return s;
}

export function saldoCuenta(datos, cuentaId) {
  const cuenta = por(datos.cuentas, cuentaId);
  let s = cuenta ? saldoInicialReal(datos, cuenta) : 0;
  for (const e of entradas(datos)) if (e.cuentaId === cuentaId) s += e.valor;
  return s;
}

export function saldosCuentas(datos) {
  const todas = entradas(datos);
  return vivos(datos.cuentas).map((cuenta) => ({
    cuenta,
    saldo: saldoInicialReal(datos, cuenta) + todas.reduce((s, e) => (e.cuentaId === cuenta.id ? s + e.valor : s), 0),
  }));
}

// La cuenta propuesta si alcanza para `valor`; si no, la que más tenga entre las que alcanzan (sin inversiones); si ninguna, la misma.
export function cuentaQueAlcance(datos, id, valor) {
  if (!id || !(valor > 0) || por(datos.cuentas, id)?.saldoPorPoner) return id; // sin saldo puesto no se sabe si alcanza
  const saldos = Object.fromEntries(saldosCuentas(datos).map((x) => [x.cuenta.id, x.saldo]));
  if (saldos[id] >= valor) return id;
  return opcionesPago({ cuentas: datos.cuentas, saldos, valor, cuentaId: id })[0]?.id || id;
}

export function movimientosDeCuenta(datos, cuentaId) {
  const out = entradas(datos).filter((e) => e.cuentaId === cuentaId);
  out.sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : String(b.c).localeCompare(String(a.c))));
  const res = out.map(({ fecha, valor, titulo, detalle, ref }) => ({ fecha, valor, titulo, detalle, ref }));
  const cuenta = por(datos.cuentas, cuentaId);
  const inicial = cuenta?.saldoInicial || 0; // el que la persona escribió
  if (inicial) {
    const creada = cuenta.createdAt ? hoyBogota(new Date(cuenta.createdAt)) : '';
    res.push({ fecha: out.reduce((f, e) => (!e.yaEnSaldo && (!f || e.fecha < f) ? e.fecha : f), creada), valor: inicial, // la misma fecha que en Movimientos
      titulo: 'Saldo inicial', detalle: '', ref: { col: 'cuentas', id: cuenta.id } });
  }
  return res;
}

// Entradas y salidas reales de plata entre dos fechas (sin pasar plata entre cuentas propias ni saldos iniciales).
export function flujosCaja(datos, desde, hasta) {
  return entradas(datos)
    .filter((e) => !e.transferencia && e.fecha >= desde && e.fecha <= hasta)
    .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : String(a.c).localeCompare(String(b.c))))
    .map(({ fecha, valor, cuentaId, titulo, detalle, ref, negocioId }) => ({ fecha, valor, cuentaId, titulo, detalle, ref, negocioId }));
}

/** Lo entregado (en toda la cadena de renovaciones) que no ha vuelto, perdonado incluido: la pérdida si el préstamo ya se cerró.
 * Los intereses que faltan no cuentan; los ya cobrados tampoco la bajan, porque ya se sumaron como ganancia. */
export function sinRecuperar(p, datos, hoy) {
  if (p.porCompletar && !(p.entregado > 0)) return 0; // no se sabe cuánto se entregó
  const { capital, pagos, partes } = repartoGanancia(p, datos);
  const cobrado = pagos.filter((g) => g.tipo === 'pago').reduce((s, g) => s + g.valor, 0);
  const ganado = partes.reduce((s, x) => s + x.valor, 0);
  const falta = Math.max(0, capital - cobrado + ganado);
  if (!p.importado) return falta;
  const est = estadoPrestamo(p, pagos, hoy); // importado: el total puede ser solo lo que faltaba, no hay pérdida que inventar
  return Math.min(falta, est.saldo + est.descontado);
}

/** X51: plata prestada (o vendida a crédito) que todavía deben. Nunca más que el saldo: lo perdonado no lo debe nadie. */
export function capitalSinVolver(p, datos, hoy) {
  return Math.min(sinRecuperar(p, datos, hoy), estadoPrestamo(p, datos.pagos, hoy).saldo);
}

// Ganancia de cada pago: la mora cuenta entera y el resto se reparte en proporción a lo que falta de ganancia y de total.
// Así al terminar la suma es exacta (todo lo recibido − lo entregado) y un perdón no cambia los meses ya contados.
function repartoGanancia(p, datos) {
  const pagos = pagosDe(datos.pagos, p.id);
  const viejo = p.renovadoDe ? vivos(datos.prestamos).find((x) => x.id === p.renovadoDe) : null;
  // El saldo que viene de una renovación no es plata nueva: solo cuenta lo que del anterior no había vuelto.
  const capital = (p.entregado || 0) + (viejo && !viejo.porCompletar ? sinRecuperar(viejo, datos, '9999-12-31') : p.arrastre || 0);
  if (!(p.totalDevolver > 0)) return { capital, pagos, partes: [] };
  const fin = pagos.reduce((f, g) => (g.fecha > f ? g.fecha : f), p.fechaInicio || '');
  let base = p.totalDevolver, ganancia = Math.max(0, base - capital);
  const partes = [];
  for (const { ev, mora } of estadoPrestamo({ ...p, estado: 'activo' }, pagos, fin).aplicados) {
    const cuota = ev.valor - mora, dentro = Math.min(cuota, Math.max(0, base));
    let parte = 0;
    if (ev.tipo === 'descuento') ganancia = Math.max(0, ganancia - cuota); // lo perdonado sale de la ganancia que faltaba
    else {
      if (base > 0) parte = Math.round((dentro * ganancia) / base);
      ganancia -= parte;
      // Lo que sobra sobre lo debido es recargo: se pagó con fecha anterior a cuando la mora se causó.
      const recargo = mora + cuota - dentro;
      partes.push({ pago: ev, valor: recargo + parte, mora: recargo });
    }
    base -= cuota;
  }
  // En una venta, lo abonado de más (devolvió algo o le bajaste el precio) es plata del cliente, no ganancia.
  let ajena = (p.origen === 'venta' || p.fiado) && partes.some((x) => x.mora > 0) ? pagadoDeMas(datos, p, fin) : 0;
  for (const x of partes.reverse()) {
    const q = Math.min(ajena, x.mora);
    x.mora -= q; x.valor -= q; ajena -= q;
  }
  return { capital, pagos, partes: partes.reverse() };
}

export function carteraPorCobrar(datos, hoy) {
  let total = 0, mora = 0, intereses = 0;
  const prestamos = [];
  for (const p of vivos(datos.prestamos)) {
    if (p.estado !== 'activo') continue;
    const est = estadoPrestamo(p, datos.pagos, hoy);
    if (est.saldo > 0) {
      total += est.saldo; mora += est.moraPendiente; prestamos.push({ id: p.id, saldo: est.saldo });
      // Parte del saldo que es ganancia aún no cobrada: lo que no es capital. Lo traído de un préstamo renovado no es interés.
      if ((p.entregado || 0) + (p.arrastre || 0) > 0) intereses += Math.max(0, est.saldoSinMora - capitalSinVolver(p, datos, hoy));
    }
  }
  return { total, mora, intereses: Math.round(intereses), prestamos };
}

export function capitalTotal(datos, hoy) {
  const detalle = saldosCuentas(datos).map(({ cuenta, saldo }) => ({ id: cuenta.id, nombre: cuenta.nombre, tipo: cuenta.tipo, saldo }));
  const totalCuentas = detalle.reduce((s, c) => s + c.saldo, 0);
  const cartera = carteraPorCobrar(datos, hoy);
  return {
    total: totalCuentas + cartera.total,
    cuentas: { total: totalCuentas, detalle },
    inversiones: detalle.filter((c) => c.tipo === 'inversion').reduce((s, c) => s + c.saldo, 0),
    cartera: { total: cartera.total, mora: cartera.mora, intereses: cartera.intereses, sinIntereses: cartera.total - cartera.intereses }, // sinIntereses: lo ya prestado, sin la ganancia por cobrar
  };
}

// Patrimonio neto = lo que tienes (cuentas + lo que te deben + inventario…) − lo que debes.
// `aportes` viene de registro.aportesPatrimonio (todos los módulos, estén activos o no).
export function patrimonioNeto(datos, hoy, aportes = { tienes: [], debes: [] }) {
  const detalle = saldosCuentas(datos).map(({ cuenta, saldo }) => ({ id: cuenta.id, nombre: cuenta.nombre, tipo: cuenta.tipo, saldo }));
  const totalCuentas = detalle.reduce((s, c) => s + c.saldo, 0);
  const sinCeros = (l) => (l || []).filter((x) => x && x.valor !== 0);
  const tienes = [{ id: 'cuentas', emoji: '👛', texto: 'Plata en tus cuentas', valor: totalCuentas, ayuda: 'cuentas', detalle }, ...sinCeros(aportes.tienes)];
  const debes = sinCeros(aportes.debes);
  const sumar = (l) => l.reduce((s, x) => s + x.valor, 0);
  const t = sumar(tienes), d = sumar(debes);
  return { neto: t - d, tienes: { total: t, lineas: tienes }, debes: { total: d, lineas: debes } };
}

// Ganancia cobrada de préstamos (intereses y mora). `mora` dice cuánto de `valor` fue recargo.
export function interesesCobrados(datos, desde, hasta) {
  const clientes = vivos(datos.clientes);
  const enRango = (g) => g.tipo === 'pago' && g.fecha >= desde && g.fecha <= hasta;
  const conPago = new Set(vivos(datos.pagos).filter(enRango).map((g) => g.prestamoId));
  const out = [];
  for (const p of vivos(datos.prestamos)) {
    if (!conPago.has(p.id) || (p.porCompletar && !(p.entregado > 0))) continue; // sin lo entregado no se sabe cuánto ganó
    const cli = clientes.find((c) => c.id === p.clienteId);
    for (const { pago: g, valor, mora } of repartoGanancia(p, datos).partes) {
      if (!enRango(g) || valor <= 0) continue;
      out.push({
        fecha: g.fecha, tipo: 'ingreso', valor, ...(mora > 0 ? { mora } : {}), categoriaId: 'cat-intereses', negocioId: p.negocioId || 'neg-prestamos',
        origen: 'pagos', ref: { col: 'pagos', id: g.id }, texto: `Intereses de ${cli ? cli.nombre : 'un cliente'}`,
      });
    }
  }
  return out;
}

export function transaccionesMovimientos(datos, desde, hasta) {
  const cats = vivos(datos.categorias);
  const out = [];
  for (const m of vivos(datos.movimientos)) {
    if ((m.tipo !== 'gasto' && m.tipo !== 'ingreso') || m.fecha < desde || m.fecha > hasta || !(m.valor > 0)) continue;
    const cat = cats.find((c) => c.id === m.categoriaId);
    out.push({
      fecha: m.fecha, tipo: m.tipo, valor: m.valor, categoriaId: m.categoriaId || null, negocioId: m.negocioId || 'neg-personal',
      origen: 'movimientos', ref: { col: 'movimientos', id: m.id }, texto: m.nota || (cat ? cat.nombre : m.tipo === 'gasto' ? 'Gasto' : 'Ingreso'),
    });
  }
  return out;
}
