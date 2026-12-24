// Motor de préstamos. Módulo puro: recibe `hoy` como parámetro.
import { sumarDias, sumarMeses, diasEntre, diaSemana, esFechaValida, compararFechas, formatoCorto, NOMBRES_DIAS, hoy as hoyDe } from './fechas.js';
import { esFestivo } from './festivos.js';
import { formatoPesos } from './dinero.js';
import * as anotar from './anotar.js';

export const FRECUENCIAS = ['diaria', 'semanal', 'quincenal', 'mensual'];
export const DIAS_PERIODO = { diaria: 1, semanal: 7, quincenal: 15, mensual: 365 / 12, semestral: 365 / 2, anual: 365 };
// Semestral y anual solo se ofrecen en deudas (core/deudas.js); aquí solo se cuentan sus fechas.
export const MESES_PERIODO = { mensual: 1, semestral: 6, anual: 12 };

const MORA_FABRICA = { porcentaje: 5, base: 'saldo', periodicidad: 'mensual' };
const esEntero = (n) => Number.isInteger(n);
const activos = (l) => (l || []).filter((x) => !x.deleted);

// ---------- cálculos básicos ----------
export function calcularTotal({ entregado, arrastre = 0, porcentaje }) {
  return Math.round((entregado + arrastre) * (1 + porcentaje / 100));
}
export function calcularPorcentaje({ entregado, arrastre = 0, totalDevolver }) {
  const base = entregado + arrastre;
  if (!(base > 0)) return null;
  return Math.round((totalDevolver / base - 1) * 10000) / 100;
}
export function calcularCuota({ totalDevolver, numCuotas }) {
  return numCuotas >= 1 ? Math.round(totalDevolver / numCuotas) : 0;
}

// Avanza mientras el día esté excluido por `saltar` (solo diarias).
function ajustar(f, saltar) {
  const dom = saltar === 'domingos' || saltar === 'ambos';
  const fes = saltar === 'festivos' || saltar === 'ambos';
  while ((dom && diaSemana(f) === 0) || (fes && esFestivo(f))) f = sumarDias(f, 1);
  return f;
}

function primeraCuotaPorDefecto(inicio, frecuencia, saltar) {
  if (frecuencia === 'semanal') return sumarDias(inicio, 7);
  if (frecuencia === 'quincenal') return sumarDias(inicio, 15);
  if (frecuencia === 'mensual') return sumarMeses(inicio, 1);
  return ajustar(sumarDias(inicio, 1), saltar);
}

export function normalizarPrestamo(campos, ajustes = {}) {
  const { porcentaje, ...c } = campos;
  const p = {
    arrastre: 0,
    saltar: ajustes.saltarDefecto || 'ninguno',
    mora: { ...(ajustes.moraDefecto || MORA_FABRICA) },
    parcial: ajustes.parcialDefecto || 'pendiente',
    exceso: ajustes.excesoDefecto || 'adelanta',
    estado: 'activo', fechaEstado: null, motivoPerdida: '',
    renovadoDe: null, renovadoEn: null, porCompletar: false, importado: null, nota: '',
    ...c,
  };
  p.mora = { ...p.mora };
  // Solo los nuevos: el mensual que arranca 29, 30 o 31 vuelve a ese día después de un mes corto. Los guardados antes no se mueven.
  if (!p.createdAt) p.calendarioInicio = true;
  if (p.totalDevolver == null && porcentaje != null) {
    p.totalDevolver = calcularTotal({ entregado: p.entregado || 0, arrastre: p.arrastre, porcentaje });
  }
  if (p.valorCuota == null && p.totalDevolver != null && p.numCuotas != null) {
    p.valorCuota = calcularCuota(p);
  }
  if (!p.fechaPrimeraCuota && p.fechaInicio && esFechaValida(p.fechaInicio)) {
    p.fechaPrimeraCuota = primeraCuotaPorDefecto(p.fechaInicio, p.frecuencia, p.saltar);
  }
  return p;
}

export function validarPrestamo(p) {
  const e = {};
  const entregado = p.entregado, arrastre = p.arrastre || 0;
  if (!p.clienteId) e.clienteId = 'Elige un cliente';
  if (!esEntero(entregado) || entregado < 0) e.entregado = 'Escribe cuánto entregaste';
  else if (entregado === 0 && !p.porCompletar) e.entregado = 'El monto entregado debe ser mayor que cero';
  const total = p.totalDevolver;
  if (!esEntero(total) || total < 0 || (total === 0 && !p.porCompletar)) e.totalDevolver = 'Escribe el total a devolver';
  else if (esEntero(entregado) && !p.importado && total < entregado + arrastre) e.totalDevolver = 'El total a devolver no puede ser menor que lo entregado';
  const n = p.numCuotas;
  if (!esEntero(n) || n < 0 || (n === 0 && total !== 0)) e.numCuotas = 'Escribe el número de cuotas (mínimo 1)';
  if (!esEntero(p.valorCuota) || p.valorCuota < 1) e.valorCuota = 'Escribe el valor de la cuota';
  else if (esEntero(n) && n >= 1 && esEntero(total) && total - p.valorCuota * (n - 1) < 1) e.valorCuota = 'Con esa cuota sobran cuotas';
  if (!FRECUENCIAS.includes(p.frecuencia)) e.frecuencia = 'Elige la frecuencia';
  if (!esFechaValida(p.fechaInicio)) e.fechaInicio = 'Fecha de inicio no válida';
  if (!esFechaValida(p.fechaPrimeraCuota)) e.fechaPrimeraCuota = 'Fecha de primera cuota no válida';
  else if (esFechaValida(p.fechaInicio) && p.fechaPrimeraCuota < p.fechaInicio) e.fechaPrimeraCuota = 'La primera cuota no puede ser antes del inicio';
  if (esEntero(entregado) && entregado > 0 && !p.cuentaId && !p.importado && p.origen !== 'venta') e.cuentaId = 'Elige la cuenta de donde salió la plata';
  const mp = p.mora && p.mora.porcentaje;
  if (typeof mp !== 'number' || !(mp >= 0 && mp <= 100)) e.mora = 'La mora debe estar entre 0 y 100';
  return { ok: Object.keys(e).length === 0, errores: e };
}

// ---------- cronograma ----------
const esCuentaAbierta = (p) => p.abierto === true || p.fiado === true;
export function cronograma(p) {
  const total = p.totalDevolver, n = p.numCuotas;
  // Cuenta abierta con fecha de pago: esa es su única fecha (datos viejos guardaban inicio + 30 días).
  const primera = esCuentaAbierta(p) && esFechaValida(p.fechaCobro) ? p.fechaCobro : p.fechaPrimeraCuota;
  if (!(total > 0) || !(n >= 1) || !esFechaValida(primera)) return [];
  const saltar = p.frecuencia === 'diaria' ? p.saltar : 'ninguno';
  // Si la primera cuota es la de siempre (un mes después del inicio), todas se cuentan desde el inicio (31 ene → 28 feb → 31 mar).
  const desdeInicio = p.calendarioInicio && p.frecuencia === 'mensual' && esFechaValida(p.fechaInicio) && primera === sumarMeses(p.fechaInicio, 1);
  const salida = [];
  let fecha = null;
  for (let k = 1; k <= n; k++) {
    if (p.frecuencia === 'diaria') fecha = ajustar(k === 1 ? primera : sumarDias(fecha, 1), saltar);
    else if (p.frecuencia === 'semanal') fecha = sumarDias(primera, 7 * (k - 1));
    else if (p.frecuencia === 'quincenal') fecha = sumarDias(primera, 15 * (k - 1));
    else if (desdeInicio) fecha = sumarMeses(p.fechaInicio, k);
    else fecha = sumarMeses(primera, (MESES_PERIODO[p.frecuencia] || 1) * (k - 1));
    salida.push({ n: k, fecha, monto: k < n ? p.valorCuota : total - p.valorCuota * (n - 1) });
  }
  return salida;
}

export function fechaCierre(p) {
  const c = cronograma(p);
  return c.length ? c[c.length - 1].fecha : null;
}

// ---------- estado ----------
function fechasMora(p, cierre, hasta) {
  const m = p.mora;
  if (!m || !(m.porcentaje > 0) || !cierre) return [];
  const ini = sumarDias(cierre, 1);
  if (m.periodicidad === 'unica') return ini <= hasta ? [ini] : [];
  const out = [];
  for (let k = 0; k < 1000; k++) {
    const f = m.periodicidad === 'semanal' ? sumarDias(ini, 7 * k) : sumarMeses(ini, k);
    if (f > hasta) break;
    out.push(f);
  }
  return out;
}

// Los pagos de cada préstamo se agrupan una sola vez por lista, no se recorren todos en cada préstamo.
const indices = new WeakMap();
export function pagosDe(pagos, prestamoId) {
  if (!pagos) return [];
  let x = indices.get(pagos);
  if (!x || x.largo !== pagos.length) {
    x = { largo: pagos.length, por: new Map() };
    for (const g of pagos) { const l = x.por.get(g.prestamoId); if (l) l.push(g); else x.por.set(g.prestamoId, [g]); }
    indices.set(pagos, x);
  }
  return activos(x.por.get(prestamoId));
}

export function estadoPrestamo(p, pagos, hoy) {
  const cerradoManual = p.estado && p.estado !== 'activo';
  const hoyEf = cerradoManual && p.fechaEstado && p.fechaEstado < hoy ? p.fechaEstado : hoy;
  const todos = pagosDe(pagos, p.id);
  const eventos = todos
    .filter((x) => (x.tipo === 'pago' || x.tipo === 'descuento') && x.fecha <= hoyEf)
    .sort((a, b) => compararFechas(a.fecha, b.fecha) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  const cuotas = cronograma(p).map((c) => ({ ...c, faltante: c.monto, abonado: 0 }));
  const cierre = cuotas.length ? cuotas[cuotas.length - 1].fecha : null;
  const cargos = fechasMora(p, cierre, hoyEf);

  let moraCausada = 0, moraPendiente = 0, pagado = 0, descontado = 0, descontadoCuotas = 0; // perdonar mora no baja la ganancia
  const aplicados = []; // pagos y perdones en el orden en que se aplicaron, con lo que se fue a mora
  const cubrirMora = (v) => { const x = Math.min(v, moraPendiente); moraPendiente -= x; return v - x; };
  const cubrirAtras = (v) => {
    for (let i = cuotas.length - 1; i >= 0 && v > 0; i--) {
      const x = Math.min(v, cuotas[i].faltante); cuotas[i].faltante -= x; cuotas[i].abonado += x; v -= x;
    }
  };
  const cubrirAdelante = (v, hasta) => {
    for (let i = 0; i < cuotas.length && v > 0; i++) {
      if (hasta && cuotas[i].fecha > hasta) break;
      const x = Math.min(v, cuotas[i].faltante); cuotas[i].faltante -= x; cuotas[i].abonado += x; v -= x;
    }
    return v;
  };
  const aplicarEvento = (ev) => {
    let resto = cubrirMora(ev.valor);
    aplicados.push({ ev, mora: ev.valor - resto });
    if (ev.tipo === 'descuento') { descontado += ev.valor; descontadoCuotas += resto; cubrirAtras(resto); return; }
    pagado += ev.valor;
    if (p.exceso === 'saldo') { resto = cubrirAdelante(resto, ev.fecha); cubrirAtras(resto); }
    else cubrirAdelante(resto);
    if (p.parcial === 'proxima') {
      for (let i = 0; i < cuotas.length - 1; i++) {
        const c = cuotas[i];
        if (c.fecha <= ev.fecha && c.faltante > 0 && c.abonado > 0) {
          cuotas[i + 1].monto += c.faltante; cuotas[i + 1].faltante += c.faltante;
          c.monto -= c.faltante; c.faltante = 0;
        }
      }
    }
  };
  const aplicarCargo = () => {
    const saldoCuotas = cuotas.reduce((s, c) => s + c.faltante, 0);
    if (saldoCuotas <= 0) return;
    const monto = Math.round((p.mora.porcentaje / 100) * (p.mora.base === 'total' ? p.totalDevolver : saldoCuotas));
    moraCausada += monto; moraPendiente += monto;
  };

  // Por fecha; el mismo día primero eventos y después el cargo.
  let ie = 0, ic = 0;
  while (ie < eventos.length || ic < cargos.length) {
    if (ie < eventos.length && (ic >= cargos.length || eventos[ie].fecha <= cargos[ic])) aplicarEvento(eventos[ie++]);
    else { aplicarCargo(); ic++; }
  }

  const saldoSinMora = cuotas.reduce((s, c) => s + c.faltante, 0);
  const saldo = Math.max(0, saldoSinMora + moraPendiente);
  const sinFecha = esCuentaAbierta(p) && !esFechaValida(p.fechaCobro); // fiado o «me abona cuando pueda»: sin fecha no se atrasa
  const marcas = todos
    .filter((x) => (x.tipo === 'pago' || x.tipo === 'nopago') && x.fecha === hoy)
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  const ultima = marcas[marcas.length - 1];
  // «No pagó» hoy: la cuota de hoy ya cuenta como vencida (si no, el cliente seguía «Al día»).
  const noPagoHoy = ultima?.tipo === 'nopago' && !cerradoManual && !sinFecha;
  for (const c of cuotas) {
    c.estado = c.faltante <= 0 ? 'pagada' : (c.fecha < hoyEf || (noPagoHoy && c.fecha === hoyEf)) && !sinFecha ? 'vencida' : c.fecha === hoyEf ? 'hoy' : 'pendiente';
  }
  const vencidas = cuotas.filter((c) => c.estado === 'vencida');
  const vencido = vencidas.reduce((s, c) => s + c.faltante, 0);
  const cuotaHoy = cuotas.find((c) => c.fecha === hoyEf && c.estado !== 'vencida') || null; // con «No pagó» hoy ya cuenta como vencida
  const proximaCuota = cuotas.find((c) => c.faltante > 0 && c.fecha >= hoyEf) || null;

  let estado;
  if (cerradoManual) estado = p.estado;
  else if (saldo === 0) estado = 'pagado';
  else if (moraCausada > 0 || (cierre && hoyEf > cierre && !sinFecha)) estado = 'en-mora';
  else if (vencido > 0) estado = 'atrasado';
  else estado = 'al-dia';

  return {
    estado,
    cerrado: estado === 'pagado' || estado === 'renovado' || estado === 'perdida',
    totalDevolver: p.totalDevolver,
    pagado, aplicados, descontado, descontadoCuotas, moraCausada, moraPendiente, saldo, saldoSinMora,
    cuotas,
    cuotasPagadas: cuotas.filter((c) => c.estado === 'pagada').length,
    cuotasPendientes: cuotas.filter((c) => c.estado !== 'pagada').length,
    cuotasVencidas: vencidas.length,
    vencido, cuotaHoy, proximaCuota,
    aCobrarHoy: vencido + (cuotaHoy ? cuotaHoy.faltante : 0) + moraPendiente,
    fechaCierre: cierre,
    diasAtraso: vencidas.length ? Math.max(0, diasEntre(vencidas[0].fecha, hoyEf)) : 0, // 0 con vencido > 0 = «No pagó hoy»
    marcaHoy: ultima ? { tipo: ultima.tipo, pagoId: ultima.id } : null,
    ganancia: p.porCompletar && !p.entregado ? null : p.totalDevolver - (p.entregado || 0) - (p.arrastre || 0) - descontadoCuotas,
  };
}

// ---------- listas de la pantalla de inicio ----------
const nombreDe = (i) => (i.cliente && i.cliente.nombre) || '';

export function cobrosDeHoy(datos, hoy) {
  const clientes = datos.clientes || [];
  const items = [];
  for (const prestamo of activos(datos.prestamos)) {
    // X2: renovado o perdido solo sale si hoy entró plata suya (para «Cobrado hoy»).
    const cerrado = prestamo.estado !== 'activo';
    if (cerrado && !pagosDe(datos.pagos, prestamo.id).some((x) => x.tipo === 'pago' && x.fecha === hoy)) continue;
    const est = estadoPrestamo(prestamo, datos.pagos, hoy);
    const porCobrar = !cerrado && est.saldo > 0 && (est.vencido > 0 || est.estado === 'en-mora' || (est.cuotaHoy && est.cuotaHoy.faltante > 0));
    if (!porCobrar && !est.marcaHoy) continue;
    items.push({
      prestamo, cliente: clientes.find((c) => c.id === prestamo.clienteId) || null, est,
      tipo: est.vencido > 0 || est.estado === 'en-mora' ? 'atrasado' : 'hoy',
      sugerido: pagoSugerido(prestamo, est), marcaHoy: est.marcaHoy,
    });
  }
  const rango = (i) => (i.marcaHoy ? 1 : 0);
  return items.sort((a, b) => rango(a) - rango(b)
    || (a.tipo === 'atrasado' ? 0 : 1) - (b.tipo === 'atrasado' ? 0 : 1)
    || b.est.diasAtraso - a.est.diasAtraso
    || nombreDe(a).localeCompare(nombreDe(b), 'es'));
}

export function proximosCobros(datos, hoy, dias = 7) {
  const limite = sumarDias(hoy, dias);
  const clientes = datos.clientes || [];
  const items = [];
  for (const prestamo of activos(datos.prestamos)) {
    if (prestamo.estado !== 'activo' || prestamo.frecuencia === 'diaria') continue;
    const c = estadoPrestamo(prestamo, datos.pagos, hoy).cuotas.find((q) => q.faltante > 0 && q.fecha > hoy);
    if (c && c.fecha <= limite) {
      items.push({ prestamo, cliente: clientes.find((x) => x.id === prestamo.clienteId) || null, fecha: c.fecha, monto: c.faltante });
    }
  }
  return items.sort((a, b) => compararFechas(a.fecha, b.fecha));
}

// Cobros de los días que vienen en préstamos diarios: un solo ítem por día para no llenar la agenda.
// `filtro(p)` (opcional) deja pasar solo los préstamos que el módulo muestra.
export function cobrosDiariosFuturos(datos, { desde, hasta, hoy }, filtro = () => true, { agrupar = false } = {}) {
  const clientes = datos.clientes || [];
  const porDia = new Map();
  for (const p of activos(datos.prestamos)) {
    if (p.estado !== 'activo' || p.frecuencia !== 'diaria' || !filtro(p)) continue;
    const est = estadoPrestamo(p, datos.pagos, hoy);
    if (est.cerrado) continue;
    const nombre = clientes.find((c) => c.id === p.clienteId)?.nombre || 'Cliente';
    for (const c of est.cuotas) {
      if (c.faltante <= 0 || c.fecha <= hoy || c.fecha < desde || c.fecha > hasta) continue;
      const d = porDia.get(c.fecha) || { n: 0, suma: 0, nombres: [], soloVentas: true };
      if (p.origen !== 'venta') d.soloVentas = false;
      d.n += 1; d.suma += c.faltante;
      if (!d.nombres.includes(nombre)) d.nombres.push(nombre);
      porDia.set(c.fecha, d);
    }
  }
  const dias = [...porDia.entries()].sort((a, b) => compararFechas(a[0], b[0]));
  if (agrupar) {
    if (!dias.length) return [];
    const soloVentas = dias.every(([, d]) => d.soloVentas);
    // C27: número de clientes y suma salen del MISMO primer día.
    const [fPrimero, dPrimero] = dias[0];
    const n = dPrimero.nombres.length;
    const cuando = fPrimero === sumarDias(hoy, 1) ? 'Mañana' : fPrimero === hoy ? 'Hoy' : `El ${NOMBRES_DIAS[diaSemana(fPrimero)].slice(0, 3)} ${formatoCorto(fPrimero)}`;
    return [{
      clave: `diarios:${desde}:${hasta}`, modulo: 'prestamos', tipo: 'cobro', fecha: desde, titulo: `${cuando} cobras a ${n} · ${formatoPesos(dPrimero.suma)}`,
      detalle: `${formatoPesos(dPrimero.suma)} por día · hasta el ${formatoCorto(hasta)}`, monto: dPrimero.suma, vencido: false,
      ruta: soloVentas ? 'agenda' : 'prestamos', enCalendario: false, acciones: [], marca: null, extra: { desde, hasta },
    }];
  }
  return dias.map(([fecha, d]) => ({
    clave: `diarios:${fecha}`, modulo: 'prestamos', tipo: 'cobro', fecha, titulo: `Cobros del día: ${d.n}`,
    detalle: d.nombres.slice(0, 3).join(', ') + (d.nombres.length > 3 ? ` y ${d.nombres.length - 3} más` : ''),
    monto: d.suma, vencido: false, ruta: d.soloVentas ? 'agenda' : 'prestamos', enCalendario: false, acciones: [], marca: null, extra: { fecha },
  }));
}

// Texto claro del pago de hoy: completo, parcial o adelantado, y a qué cuota corresponde.
export function marcaPagoHoy(p, pagos, hoy) {
  const deHoy = (x) => x.prestamoId === p.id && x.tipo === 'pago' && x.fecha === hoy;
  const antes = estadoPrestamo(p, activos(pagos).filter((x) => !deHoy(x)), hoy);
  const ahora = estadoPrestamo(p, pagos, hoy);
  const pagado = activos(pagos).filter(deHoy).reduce((s, x) => s + x.valor, 0);
  const debia = antes.aCobrarHoy;
  const falta = Math.max(0, ahora.aCobrarHoy);
  const destino = antes.cuotas.find((c) => c.faltante > 0) || null;
  const cuotaN = destino?.n ?? antes.cuotaHoy?.n ?? antes.proximaCuota?.n ?? null;
  const fechaCuota = destino?.fecha ?? null;
  // Cuotas que debía (o, si iba adelantado, las que tocó) y que quedaron en 0.
  const cuotasCubiertas = antes.cuotas.filter((c, i) => c.faltante > 0 && ahora.cuotas[i]?.faltante <= 0
    && (debia === 0 || c.estado === 'vencida' || c.estado === 'hoy')).length;
  const $ = formatoPesos;
  let texto, tono = 'ok';
  if (ahora.saldo === 0) texto = 'Pagado ✓ · préstamo terminado';
  else if (debia === 0) {
    const faltaDest = destino ? ahora.cuotas[destino.n - 1]?.faltante ?? 0 : 0;
    if (destino && faltaDest > 0) texto = `Abonó ${$(pagado)} a la cuota ${cuotaN} (${formatoCorto(fechaCuota)}) · faltan ${$(faltaDest)}`;
    else if (cuotasCubiertas >= 2) texto = `Pagó ✓ ${$(pagado)} · adelantó ${cuotasCubiertas} cuotas`;
    else texto = `Pagó ✓ ${$(pagado)} · adelantó la cuota ${cuotaN} (${formatoCorto(fechaCuota)})`;
  } else if (falta > 0) { texto = `Pagó ${$(pagado)} · abona a la cuota ${cuotaN} · faltan ${$(falta)}`; tono = 'neutro'; }
  else if (antes.cuotasVencidas > 0 && cuotasQueDebe(antes) >= 2) texto = `Pagó ${cuotasQueDebe(antes)} cuotas atrasadas · queda al día`;
  else if (pagado > debia) texto = `Pagó ✓ ${$(pagado)} · adelantó ${$(pagado - debia)}`;
  else texto = `Pagó ✓ ${$(pagado)}`;
  return { debia, pagado, falta, texto, tono, cuotaN, cuotasCubiertas, fechaCuota };
}

// ---------- pagos y acciones ----------
// Sugiere todo lo que toca cobrar hoy (vencido + cuota de hoy + mora, tope saldo); si no hay nada vencido, la cuota de hoy o la próxima.
export function pagoSugerido(p, est) {
  const debe = est.aCobrarHoy ?? ((est.vencido || 0) + (est.cuotaHoy?.faltante || 0));
  const cuota = debe > 0 ? debe : (est.cuotaHoy?.faltante > 0 ? est.cuotaHoy.faltante : (est.proximaCuota?.faltante || p.valorCuota));
  return Math.max(0, Math.min(est.saldo, cuota));
}

/** Cuántas cuotas debe el cliente a hoy (vencidas con faltante + la de hoy si falta algo). */
export function cuotasQueDebe(est) {
  return est.cuotas.filter((c) => c.faltante > 0 && (c.estado === 'vencida' || c.estado === 'hoy')).length;
}

export function validarPago({ prestamo, pagos, pago, hoy }) {
  const e = {};
  if (!esEntero(pago.valor) || pago.valor < 1) e.valor = 'Escribe un valor mayor que cero';
  if (!esFechaValida(pago.fecha)) e.fecha = 'Fecha no válida';
  else if (pago.fecha > hoy) e.fecha = 'La fecha no puede ser futura';
  else if (pago.fecha < prestamo.fechaInicio) e.fecha = 'La fecha no puede ser antes del inicio del préstamo';
  if (pago.tipo !== 'descuento' && !pago.cuentaId) e.cuentaId = 'Elige la cuenta donde entró la plata';
  if (!e.valor) {
    const otros = activos(pagos).filter((x) => !(pago.id && x.id === pago.id));
    const saldo = estadoPrestamo(prestamo, otros, hoy).saldo;
    if (pago.valor > saldo) e.valor = `El pago supera el saldo de ${formatoPesos(saldo)}`;
  }
  return { ok: Object.keys(e).length === 0, errores: e };
}

export function vistaPreviaPago(p, pagos, { valor, fecha }, hoy) {
  const antes = estadoPrestamo(p, pagos, hoy);
  const simulado = [...activos(pagos), { prestamoId: p.id, tipo: 'pago', fecha, valor, createdAt: '9999', deleted: false }];
  const despues = estadoPrestamo(p, simulado, hoy);
  // Lo que el pago abona a cuotas que no alcanza a cubrir completas (después de mora y cuotas enteras).
  const sobrante = despues.cuotas.reduce((s, c, i) => s + (c.faltante > 0 ? Math.max(0, c.abonado - (antes.cuotas[i]?.abonado || 0)) : 0), 0);
  return {
    sinCuotas: p.abierto === true,
    saldoAntes: antes.saldo,
    saldoDespues: despues.saldo,
    sobrante,
    cuotasCubiertas: Math.max(0, despues.cuotasPagadas - antes.cuotasPagadas),
    moraCubierta: Math.max(0, antes.moraPendiente - despues.moraPendiente),
    moraAntes: antes.moraPendiente,
    moraDespues: despues.moraPendiente,
  };
}

/** C7: frase del pago, honesta con el recargo que se recalcula sobre lo que queda. */
export function textoVistaPago(vista, valor) {
  const $ = formatoPesos;
  if (vista.saldoDespues <= 0) return 'Con esto termina de pagar.';
  const n = vista.cuotasCubiertas;
  const antes = vista.moraAntes || 0, despues = vista.moraDespues || 0;
  if (n === 0) {
    const queda0 = `Queda debiendo ${$(vista.saldoDespues)}.`;
    if (antes > despues && despues === 0) return `Tus ${$(valor)} pagan el recargo de ${$(antes)} y abonan ${$(Math.max(0, valor - antes))} a la cuota más atrasada. ${queda0}`;
    if (antes > despues) return `Tus ${$(valor)} abonan a la cuota más atrasada y el recargo baja de ${$(antes)} a ${$(despues)}. ${queda0}`;
    if (vista.sinCuotas) return queda0.replace('Queda', `Tus ${$(valor)} abonan. Queda`);
    return `Tus ${$(valor)} abonan a la ${antes > 0 ? 'cuota más atrasada' : 'cuota que sigue'}. ${queda0}`;
  }
  const cuotas = `${n} cuota${n === 1 ? '' : 's'}`;
  const queda = `Queda debiendo ${$(vista.saldoDespues)}.`;
  if (vista.sobrante > 0) {
    const rec = antes > despues ? ` El recargo baja de ${$(antes)} a ${$(despues)}.` : '';
    return `Tus ${$(valor)} cubren ${cuotas} y abonan ${$(vista.sobrante)} a la cuota que sigue.${rec} ${queda}`;
  }
  if (antes > despues && despues > 0) return `Tus ${$(valor)} cubren ${cuotas}. El recargo baja de ${$(antes)} a ${$(despues)} porque ya debe menos. ${queda}`;
  if (antes > 0 && despues === 0) return `Tus ${$(valor)} cubren ${cuotas} y el recargo de ${$(antes)}. ${queda}`;
  return `Tus ${$(valor)} cubren ${cuotas}. ${queda}`;
}

/** Montos rápidos para «Pagó otra cantidad», sacados del préstamo: la cuota, la mitad del saldo y todo el saldo (redondeados a miles). */
export function chipsPago(sugerido, { cuota = 0, saldo = 0 } = {}) {
  const mil = (v) => Math.ceil(v / 1000) * 1000;
  const tope = saldo > 0 ? saldo : sugerido;
  const out = [];
  for (const v of [cuota > 0 ? mil(cuota) : 0, mil(tope / 2), tope]) if (v > 0 && v <= tope && v !== sugerido && !out.includes(v)) out.push(v);
  return out.sort((a, b) => a - b).slice(0, 3);
}

/** V32: «No pagó» no tiene sentido en cuenta abierta, fiado ni antes de la primera cuota. */
export function puedeMarcarNoPago(p, hoy) {
  return !(p.fiado || p.abierto || (p.fechaPrimeraCuota && hoy < p.fechaPrimeraCuota));
}

/** ¿La persona escogió su recargo, o es el de fábrica que nunca tocó? */
export function recargoEscogido(ajustes) {
  const m = ajustes?.moraDefecto;
  return !!m && (!!ajustes.moraElegida || m.porcentaje !== MORA_FABRICA.porcentaje || m.base !== MORA_FABRICA.base || m.periodicidad !== MORA_FABRICA.periodicidad);
}

/** V30: título del crédito con producto y cantidad (la nota guarda «3 × Blusa»). */
export function tituloCreditoTexto(p, palabras) {
  if (p.fiado) return p.nota ? `Fiado · ${p.nota}` : 'Fiado';
  if (p.origen === 'venta') return p.nota ? `${palabras.singular} · ${p.nota}` : palabras.singular;
  return 'Préstamo';
}

/** V13: línea única de la cuenta abierta (sin cuotas, fecha ni cierre). */
export function lineaCuentaAbierta(p) {
  const f = p.fechaCobro && esFechaValida(p.fechaCobro) ? ` · quedó de pagar el ${formatoCorto(p.fechaCobro)}` : '';
  return `Cuenta abierta · paga cuando pueda${f}`;
}

/** Plan 8: qué abre «Me abonó» para una persona de quienMeDebe. */
export function accionAbono(persona) {
  const items = (persona && persona.items) || [];
  // X21: fiados y ventas a cuotas se abonan juntos; el préstamo de plata, aparte.
  if (items.some((i) => i.tipo === 'fiado' || i.tipo === 'venta')) return { tipo: 'fiado', clienteId: persona.clienteId || persona.id };
  const it = items.find((i) => i.tipo === 'prestamo');
  return it ? { tipo: 'pago', prestamoId: it.prestamoId || it.id } : null;
}

/** C16: cuenta para un cobro: la del último pago vivo del mismo cliente, luego la recordada, luego la del préstamo, si no efectivo. */
export function cuentaParaCobro(datos, p) {
  const viva = (id) => id && (datos.cuentas || []).some((c) => c.id === id && !c.archivada && !c.deleted);
  const suyos = new Set(activos(datos.prestamos).filter((x) => p.clienteId && x.clienteId === p.clienteId).map((x) => x.id));
  const ult = activos(datos.pagos).filter((x) => x.tipo === 'pago' && suyos.has(x.prestamoId) && x.cuentaId)
    .sort((a, b) => compararFechas(a.fecha, b.fecha) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')))
    .pop();
  if (ult && viva(ult.cuentaId)) return ult.cuentaId;
  if (p.importado && viva(p.cuentaId)) return p.cuentaId; // en los importados es la cuenta de cobros
  const rec = anotar.cuentaReciente?.(datos, 'entra', { sinRespaldo: true });
  if (viva(rec)) return rec;
  if (viva(p.cuentaId)) return p.cuentaId; // en los demás es de donde salió la plata: va después de la cuenta recordada
  const vivas = (datos.cuentas || []).filter((c) => !c.archivada && !c.deleted);
  return (vivas.find((c) => c.tipo === 'efectivo') || vivas[0])?.id || null;
}

export function renovar(viejo, pagosViejo, camposNuevo, hoy, ajustes) {
  const saldoViejo = estadoPrestamo(viejo, pagosViejo, hoy).saldo;
  return {
    cambiosViejo: { estado: 'renovado', fechaEstado: hoy },
    nuevo: normalizarPrestamo({ ...camposNuevo, clienteId: viejo.clienteId, arrastre: saldoViejo, renovadoDe: viejo.id }, ajustes),
  };
}

export function marcarPerdida(p, pagos, hoy, motivo) {
  return { estado: 'perdida', fechaEstado: hoy, motivoPerdida: motivo || '' };
}

export function crearDescuento({ prestamoId, valor, motivo, fecha }) {
  return { prestamoId, tipo: 'descuento', fecha, valor, cuentaId: null, motivo, nota: '' };
}
export function crearNoPago({ prestamoId, fecha }) {
  return { prestamoId, tipo: 'nopago', fecha, valor: 0, cuentaId: null, motivo: '', nota: '' };
}
export function crearPago({ prestamoId, valor, fecha, cuentaId, nota = '' }) {
  return { prestamoId, tipo: 'pago', fecha, valor, cuentaId, motivo: '', nota };
}

// ¿Hay alguna cuota por cobrar (préstamo o venta a cuotas)? El fiado rápido no tiene cuotas.
export const hayCuotasPorCobrar = (datos, hoy) => (datos.prestamos || []).some((p) => !p.deleted && (p.estado || 'activo') === 'activo'
  && !(p.fiado === true && !p.ventaId) && estadoPrestamo(p, datos.pagos || [], hoy).saldo > 0);

/** Lo abonado por encima del total (y de la mora) de la venta. */
export function pagadoDeMas(datos, p, hoy) {
  const suyos = pagosDe(datos.pagos, p.id);
  const suma = (tipo) => suyos.filter((g) => g.tipo === tipo).reduce((s, g) => s + g.valor, 0);
  // Un pago anotado hoy con fecha vieja pudo incluir la mora que se debía al anotarlo: esa mora se cobró, no sobra.
  const alAnotar = suyos.map((g) => { const dia = g.createdAt ? hoyDe(new Date(g.createdAt)) : g.fecha; return dia > g.fecha ? { ...g, fecha: dia } : g; });
  const mora = Math.max(estadoPrestamo(p, suyos, hoy).moraCausada || 0, estadoPrestamo(p, alAnotar, alAnotar.reduce((f, g) => (g.fecha > f ? g.fecha : f), hoy)).moraCausada || 0);
  return Math.max(0, Math.min(suma('pago'), suma('pago') + suma('descuento') - p.totalDevolver - mora));
}
