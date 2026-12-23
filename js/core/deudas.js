// Mis deudas (lo que YO debo). Módulo puro: reutiliza el motor de préstamos (una deuda es un préstamo al revés).
import { sumarDias, sumarMeses, esFechaValida, formatoRelativo, diasEntre, hoy as fechaBogota } from './fechas.js';
import { formatoPesos, formatoPorcentaje } from './dinero.js';
import { cronograma, FRECUENCIAS, MESES_PERIODO } from './prestamos.js';
import { tasaReal, tir } from './tasa.js';
import { fechasTarjetas, estadoTarjeta, pagosPedidos, pagaTodo, cuentaDePago } from './tarjetas.js';

const esEntero = (n) => Number.isInteger(n);
const vivos = (l) => (l || []).filter((x) => x && !x.deleted);

export const FRECUENCIAS_DEUDA = [...FRECUENCIAS, 'semestral', 'anual', 'unica'];

// ---------- cálculos ----------

const aDiaria = (mensual) => Math.pow(1 + mensual, 12 / 365) - 1;

// Tasa de cada periodo a partir de la mensual (fracción). `dias`: del inicio al pago, solo para un pago único.
function tasaPeriodo(im, frecuencia, dias) {
  const meses = frecuencia === 'quincenal' ? 1 / 2 : frecuencia === 'semanal' ? 12 / 52 : frecuencia === 'diaria' ? 12 / 365
    : frecuencia === 'unica' && dias != null ? (dias * 12) / 365 : MESES_PERIODO[frecuencia] || 1;
  return meses === 1 ? im : Math.pow(1 + im, meses) - 1;
}

// Cuota fija (sistema francés). La tasa es mensual en «número humano» (2 = 2 %).
// soloIntereses: cada cuota es el interés del periodo y el capital va completo en la última.
export function cuotaPorTasa({ monto, tasaMensual, numCuotas, frecuencia, soloIntereses = false, dias = null }) {
  const n = numCuotas;
  const i = tasaPeriodo((tasaMensual || 0) / 100, frecuencia, dias);
  if (soloIntereses) { const interes = Math.round(monto * i); return { valorCuota: interes, totalPagar: interes * n + monto }; }
  const valorCuota = i === 0 ? Math.round(monto / n) : Math.round((monto * i) / (1 - Math.pow(1 + i, -n)));
  return { valorCuota, totalPagar: valorCuota * n };
}

function primeraCuotaPorDefecto(inicio, frecuencia) {
  if (frecuencia === 'semanal') return sumarDias(inicio, 7);
  if (frecuencia === 'quincenal') return sumarDias(inicio, 15);
  if (frecuencia === 'unica') return undefined; // esa fecha solo la sabe la persona
  if (MESES_PERIODO[frecuencia]) return sumarMeses(inicio, MESES_PERIODO[frecuencia]);
  return sumarDias(inicio, 1);
}

export function normalizarDeuda(campos) {
  const d = {
    tipoAcreedor: 'otro', recibido: 0, cuentaId: null, tasaMensual: null,
    categoriaId: 'cat-otros-gasto', negocioId: 'neg-personal',
    estado: 'activa', fechaEstado: null, notas: '',
    ...campos,
  };
  if (d.frecuencia === 'unica') d.numCuotas = 1;
  if (d.valorCuota == null && d.totalPagar != null && d.numCuotas >= 1) d.valorCuota = Math.round(d.totalPagar / d.numCuotas);
  if (!d.fechaPrimeraCuota && d.fechaInicio && esFechaValida(d.fechaInicio)) d.fechaPrimeraCuota = primeraCuotaPorDefecto(d.fechaInicio, d.frecuencia);
  return d;
}

export function validarDeuda(d) {
  const e = {};
  if (!String(d.acreedor || '').trim()) e.acreedor = 'Escribe a quién le debes';
  if (!esEntero(d.recibido) || d.recibido < 0) e.recibido = 'Escribe cuánto recibiste (0 si no fue en plata)';
  if (!esEntero(d.totalPagar) || d.totalPagar < 1) e.totalPagar = 'Escribe el total a pagar';
  else if (esEntero(d.recibido) && d.totalPagar < d.recibido) e.totalPagar = 'El total a pagar no puede ser menor que lo recibido';
  const n = d.numCuotas;
  if (!esEntero(n) || n < 1) e.numCuotas = 'Escribe el número de cuotas (mínimo 1)';
  if (!esEntero(d.valorCuota) || d.valorCuota < 1) e.valorCuota = 'Escribe el valor de la cuota';
  else if (!d.cambios?.length && esEntero(n) && n >= 1 && esEntero(d.totalPagar) && d.totalPagar - d.valorCuota * (n - 1) < 1) e.valorCuota = 'Con esa cuota sobran cuotas';
  if (!FRECUENCIAS_DEUDA.includes(d.frecuencia)) e.frecuencia = 'Elige la frecuencia';
  if (!esFechaValida(d.fechaInicio)) e.fechaInicio = 'Fecha de inicio no válida';
  if (!esFechaValida(d.fechaPrimeraCuota)) e.fechaPrimeraCuota = 'Fecha de primera cuota no válida';
  else if (esFechaValida(d.fechaInicio) && d.fechaPrimeraCuota < d.fechaInicio) e.fechaPrimeraCuota = 'La primera cuota no puede ser antes del inicio';
  if (d.tasaMensual != null && !(typeof d.tasaMensual === 'number' && d.tasaMensual >= 0)) e.tasaMensual = 'La tasa no es válida';
  return { ok: Object.keys(e).length === 0, errores: e };
}

// X4: cuándo se escribió «lo que debes hoy» (saldoCapital). null si la deuda no trae ese dato.
// viejo: lo guardó la versión 21, que no anotaba la fecha. Sigue con las cuentas de esa versión hasta que la persona escriba otro saldo.
const momento = (x) => (String(x || '') > '2001' && !Number.isNaN(Date.parse(x)) ? x : null);
function saldoEscrito(d) {
  if (!(d.saldoCapital > 0) || d.recibido > 0) return null;
  const en = momento(d.saldoEn);
  return { saldo: d.saldoCapital, fecha: d.saldoFecha || (en ? fechaBogota(new Date(en)) : d.fechaInicio), en, viejo: !d.saldoFecha && !en };
}
// Lo pagado antes de escribir el saldo (o de cambiar las cuotas) ya venía restado ahí.
const despuesDe = (p, s) => p.fecha >= s.fecha && !(s.en && momento(p.createdAt) && p.createdAt < s.en);

// Editar las cuotas no reescribe lo pasado: `condicionesIniciales` guarda cómo empezó y `cambios`, qué cambió y qué día.
// La deuda queda con las condiciones de hoy. Si algo más las toca (la compra de mercancía, otra versión), la firma no coincide y mandan esas.
const CONDICIONES = ['fechaInicio', 'fechaPrimeraCuota', 'numCuotas', 'valorCuota', 'totalPagar', 'frecuencia', 'tasaMensual', 'soloIntereses'];
const firma = (d) => CONDICIONES.map((k) => (d[k] === false ? '' : d[k] ?? '')).join('|');
const cambiosDe = (d) => (d.cambios?.length && d.firmaCambios === firma(d) ? d.cambios : []);
const alEmpezar = (d) => (cambiosDe(d).length ? { ...d, ...d.condicionesIniciales } : d);

export function comoPrestamo(d) {
  return {
    id: d.id, clienteId: '—', entregado: d.recibido || 0, arrastre: 0,
    totalDevolver: d.totalPagar, numCuotas: d.numCuotas, valorCuota: d.valorCuota, frecuencia: d.frecuencia,
    fechaInicio: saldoEscrito(d)?.fecha || d.fechaInicio, fechaPrimeraCuota: d.fechaPrimeraCuota,
    saltar: 'ninguno', mora: { porcentaje: 0, base: 'saldo', periodicidad: 'mensual' },
    parcial: 'pendiente', exceso: 'adelanta', estado: 'activo', fechaEstado: null,
    porCompletar: false, importado: null, cuentaId: d.cuentaId || null,
  };
}

// ---------- el libro de una deuda ----------
// Lo que debes hoy (saldo) y las cuotas que faltan se mueven juntos: si uno llega a 0, el otro también.
// vp: lo que debes es lo que valen hoy las cuotas que faltan (deudas sin saldo escrito y las de la versión 21). Si no, es el saldo escrito menos lo pagado más los intereses.
const porPagar = (x) => x.cuotas.reduce((s, c) => s + c.faltante, 0);
const valorHoy = (x, c) => c.faltante * Math.pow(1 + x.tasa, -Math.max(0, diasEntre(x.desde, c.fecha)));
const tapar = (c, v) => { c.faltante -= v; c.abonado += v; };
const saldar = (x) => { for (const c of x.cuotas) tapar(c, c.faltante); x.saldo = 0; x.capital = 0; };
const cubrir = (x, v) => { for (const c of x.cuotas) { const y = Math.min(v, c.faltante); tapar(c, y); v -= y; } };
// Solo intereses: la última cuota trae además el capital.
const interesEn = (x, c) => (c === x.cuotas[x.cuotas.length - 1] ? Math.max(0, c.faltante - x.capital) : c.faltante);
const cuadrarSolo = (x) => { x.saldo = x.capital > 0 ? x.capital + x.cuotas.reduce((s, c) => s + (c.fecha <= x.desde ? interesEn(x, c) : 0), 0) : porPagar(x); };

const valorPresente = (x) => x.cuotas.reduce((s, c) => s + valorHoy(x, c), 0);

function crecer(x, fecha) {
  if (x.vp || fecha > x.desde) {
    if (!x.solo && !x.vp) x.saldo *= Math.pow(1 + x.tasa, diasEntre(x.desde, fecha));
    x.desde = fecha;
  }
  if (x.solo) cuadrarSolo(x);
  else x.saldo = Math.min(x.vp ? valorPresente(x) : x.saldo, porPagar(x)); // nunca más que las cuotas que faltan
}
// Abono a capital: quita de las últimas cuotas lo que valen hoy. Como una cuota lejana vale menos hoy, quita más de lo abonado: ese es el interés que se ahorra.
function abonar(x, v) {
  if (v >= x.saldo) return saldar(x);
  if (x.solo) {
    const a = Math.min(v, x.capital), queda = x.capital > 0 ? 1 - a / x.capital : 1;
    for (const c of x.cuotas) if (c.fecha > x.desde) { const i = interesEn(x, c), baja = i - Math.round(i * queda); c.monto -= baja; c.faltante -= baja; }
    if (queda > 0) x.cuota = Math.round(x.cuota * queda);
    if (a > 0) tapar(x.cuotas[x.cuotas.length - 1], a);
    x.capital -= a;
    cubrir(x, v - a);
    return cuadrarSolo(x);
  }
  let quitar = (v / x.saldo) * valorPresente(x);
  for (let i = x.cuotas.length - 1; i >= 0 && quitar > 0.5; i--) {
    const c = x.cuotas[i], vale = valorHoy(x, c);
    tapar(c, vale <= quitar + 0.5 ? c.faltante : Math.round((c.faltante * quitar) / vale));
    quitar -= vale;
  }
  bajar(x, v);
}
function bajar(x, v) {
  x.saldo = x.vp ? Math.min(valorPresente(x), porPagar(x)) : x.saldo - v;
  if ((x.saldo < 1 && !x.vp) || !porPagar(x)) saldar(x);
}
// Pago de cuota: cubre desde la primera que falta.
function pagar(x, v) {
  if (x.solo) {
    // Los intereses vencidos y los de la próxima cuota; lo que sobre baja el capital.
    const proxima = x.cuotas.findIndex((c) => c.fecha > x.desde && interesEn(x, c) > 0);
    const tocan = (proxima < 0 ? x.cuotas : x.cuotas.slice(0, proxima + 1)).map((c) => [c, interesEn(x, c)]);
    if (v >= x.saldo && v > tocan.reduce((s, [, i]) => s + i, 0)) return saldar(x);
    for (const [c, i] of tocan) { const y = Math.min(v, i); tapar(c, y); v -= y; }
    cuadrarSolo(x);
    if (v > 0) abonar(x, v);
    return;
  }
  // Pagar justo la cuota que vence no salda las que siguen, aunque hoy valgan casi nada.
  const vence = x.vp ? x.cuotas.reduce((s, c) => s + (c.fecha <= x.desde ? c.faltante : 0), 0) : 0;
  if (v * x.parte >= x.saldo && v > vence && x.desde >= x.inicio) return saldar(x); // antes de empezar, solo cuenta como cuota
  cubrir(x, v);
  bajar(x, v * x.parte);
}
const cuotasNuevas = (d) => cronograma(comoPrestamo(d)).map((c) => ({ ...c, faltante: c.monto, abonado: 0 }));

// Mide la deuda desde este día: cuánto se debe, cuánto falta en cuotas y la tasa que iguala las dos cosas.
function medir(x) {
  x.ancla = { fecha: x.desde, saldo: Math.round(x.saldo), falta: porPagar(x) };
  x.tir = tir([{ dias: 0, valor: -x.saldo }, ...x.cuotas.filter((c) => c.faltante > 0).map((c) => ({ dias: Math.max(0, diasEntre(x.desde, c.fecha)), valor: c.faltante }))]);
}
// Desde hoy se debe `saldo`, con las cuotas que faltan. Si la persona escribió la tasa, manda la suya.
function fijarSaldo(x, saldo) {
  const faltan = x.cuotas.filter((c) => c.faltante > 0), ultima = faltan[faltan.length - 1];
  if (!ultima) return;
  if (x.solo) {
    const interes = Math.min(x.cuota, interesEn(x, x.cuotas[x.cuotas.length - 1]));
    ultima.faltante = interes; x.capital = 0;
    x.capital = Math.max(0, Math.round(saldo) - x.cuotas.reduce((t, c) => t + (c.fecha <= x.desde ? c.faltante : 0), 0));
    ultima.faltante = interes + x.capital; ultima.monto = ultima.faltante + ultima.abonado;
    cuadrarSolo(x);
    return medir(x);
  }
  x.saldo = Math.min(saldo, porPagar(x));
  medir(x);
  x.tasa = x.escrita !== null ? aDiaria(x.escrita / 100) : x.conSaldo ? Math.max(0, x.tir || 0) : 0;
  x.parte = 1;
  const vale = valorPresente(x);
  x.vp = x.vp && Math.abs(vale - x.saldo) < 1;
  // Con esa tasa sobraría más de una cuota: la cuota trae otros cobros (seguros, manejo) y solo una parte baja la deuda.
  if (!x.vp && x.escrita !== null && vale - x.saldo > valorHoy(x, ultima)) x.parte = x.saldo / vale;
}
const medida = (x) => (x.solo ? x.capital : x.saldo); // lo que baja al pagar, sin contar los intereses de «solo intereses»
function abrirLibro(d, s, previos) {
  const anotada = d.tasaMensual ?? null;
  const x = {
    cuotas: cuotasNuevas(d), cuota: d.valorCuota, orden: { n: 0, fecha: d.fechaPrimeraCuota, frecuencia: d.frecuencia }, solo: !!d.soloIntereses,
    saldo: 0, capital: 0, conSaldo: !!s, inicio: s ? s.fecha : d.fechaInicio, desde: s ? s.fecha : d.fechaInicio, tasa: 0, parte: 1, vp: false, tir: null,
    anotada, escrita: s?.viejo && anotada > 0 ? null : anotada, registros: [],
  };
  // Lo pagado antes de escribir el saldo ya venía restado: solo tapa cuotas que ese día ya habían vencido, nunca una de las que vienen.
  const yaVencidas = { cuotas: x.cuotas.filter((c) => c.fecha <= x.inicio) };
  for (const p of previos) if (p.tipo !== 'abono') cubrir(yaVencidas, p.valor);
  if (s && (x.solo || !s.viejo)) fijarSaldo(x, s.saldo);
  else {
    if (x.solo && x.cuotas.length) x.capital = Math.min(x.cuotas[x.cuotas.length - 1].faltante, capitalDeuda(d) || 0);
    const real = tasaReal({ ...comoPrestamo(d), entregado: s ? s.saldo : d.recibido || 0 })?.diaria ?? null;
    x.tasa = anotada === 0 ? 0 : Math.max(0, real ?? (anotada > 0 ? aDiaria(anotada / 100) : 0));
    x.vp = !x.solo;
    crecer(x, x.desde);
    medir(x);
    x.tir = real;
  }
  x.base = medida(x); x.previo = x.saldo; x.ultimo = x.desde;
  return x;
}
const fechasDesde = (d, { fecha, frecuencia }, cuantas) => cronograma({ ...comoPrestamo(d), frecuencia, fechaPrimeraCuota: fecha, numCuotas: cuantas, valorCuota: 1, totalDevolver: cuantas }).map((c) => c.fecha);

// Una edición de las cuotas: vale para las que faltan. Las ya pagadas (las `pagadas` primeras) y lo abonado a las demás se quedan como estaban.
function cambiar(x, c, d) {
  const debia = x.saldo, hechas = x.cuotas.slice(0, c.pagadas), viejas = x.cuotas.slice(c.pagadas), mas = c.masCuotas || 0;
  const cuota = c.valorCuota ?? x.cuota, nueva = (monto) => ({ monto, faltante: monto, abonado: 0 });
  const tipo = c.soloIntereses !== undefined && c.soloIntereses !== x.solo;
  let nuevas, suelto = 0;
  if (tipo) {
    const faltaban = viejas.filter((q) => q.faltante > 0);
    nuevas = Array.from({ length: Math.max(1, faltaban.length + mas) }, (_, i) => ({ ...nueva(cuota), fecha: faltaban[i]?.fecha }));
    x.solo = c.soloIntereses; x.capital = 0;
  } else {
    // Se ponen o quitan cuotas antes de las últimas que ya bajó un abono (y de la que trae el capital en «solo intereses»).
    let i = viejas.length - (x.solo && viejas.length ? 1 : 0);
    while (i > 1 && viejas[i - 1].abonado > 0) i--;
    nuevas = viejas.slice(0, i);
    if (!x.solo || x.capital) for (let k = mas; k > 0; k--) nuevas.push(nueva(x.cuota));
    for (let k = mas; k < 0 && nuevas.length; k++) suelto += nuevas.pop().abonado;
    nuevas.push(...viejas.slice(i));
  }
  const fin = viejas[viejas.length - 1];
  // Los intereses de esa última fecha ya se pagaron: las cuotas que faltan siguen en la fecha de después y no se cobran otra vez.
  if (x.solo && !tipo && mas > 0 && fin?.fecha <= x.desde && x.capital && !interesEn(x, fin)) x.orden = { ...x.orden, n: x.orden.n - 1 };
  if (c.proxima) x.orden = { n: hechas.length, fecha: c.proxima, frecuencia: c.frecuencia || x.orden.frecuencia };
  x.cuotas = [...hechas, ...nuevas];
  const fechas = fechasDesde(d, x.orden, Math.max(1, x.cuotas.length - x.orden.n));
  x.cuotas.forEach((q, i) => {
    q.n = i + 1;
    if (i >= hechas.length) q.fecha = fechas[i - x.orden.n] || q.fecha || x.orden.fecha;
    else if (c.proxima && q.fecha > c.proxima) q.fecha = c.proxima; // una pagada nunca queda después de la próxima
  });
  if (!tipo && c.valorCuota !== undefined) for (const q of nuevas) {
    // Los intereses que ya se deben no cambian de valor.
    const debe = x.solo ? (q.fecha > x.desde ? interesEn(x, q) : 0) : q.faltante;
    if (!debe) continue;
    const sube = Math.max(-debe, cuota - (x.solo && q === nuevas[nuevas.length - 1] ? x.cuota : q.monto));
    if (!x.solo) suelto += q.monto + sube - cuota; // ya tenía abonado más que la cuota nueva
    q.monto += sube; q.faltante += sube;
  }
  x.cuota = cuota;
  if (suelto > 0) cubrir({ cuotas: nuevas }, suelto);
  if (c.tasaMensual !== undefined) x.anotada = x.escrita = c.tasaMensual;
  // Un pago anotado después, con fecha anterior, ya la había terminado de pagar.
  if (!debia && x.conSaldo && viejas.length) return saldar(x);
  if (x.solo && !tipo) { cuadrarSolo(x); return medir(x); }
  // Sin saldo escrito, lo que se debe sale de las cuotas y la tasa. Cambiar solo la fecha no lo mueve.
  if (!debia || (!x.conSaldo && !tipo && (c.valorCuota !== undefined || mas || c.tasaMensual !== undefined))) {
    if (c.tasaMensual !== undefined) x.tasa = c.tasaMensual > 0 ? aDiaria(c.tasaMensual / 100) : 0;
    x.vp = true; x.parte = 1;
    crecer(x, x.desde);
    return medir(x);
  }
  fijarSaldo(x, debia);
}

function libro(d, pagosDeuda, hoy) {
  const lista = vivos(pagosDeuda).filter((p) => p.deudaId === d.id && p.fecha <= hoy)
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  const saldos = [...(d.saldosAnteriores || []), d].map((s) => ({ ...alEmpezar(d), saldoCapital: s.saldoCapital, saldoFecha: s.saldoFecha, saldoEn: s.saldoEn }));
  const d0 = saldos[0], [primero, ...otros] = saldos.map(saldoEscrito);
  // Lo que escribió después de anotarla, en orden: cada pago se calcula con lo que regía ese día.
  const ediciones = [...cambiosDe(d), ...otros.filter(Boolean)].filter((e) => e.fecha <= hoy).sort((a, b) => a.fecha.localeCompare(b.fecha) || String(a.en).localeCompare(String(b.en)));
  const turno = (p) => (primero && !primero.viejo && !despuesDe(p, primero) ? -1 : ediciones.filter((e) => despuesDe(p, e)).length);
  const x = abrirLibro(d0, primero, lista.filter((p) => turno(p) < 0));
  for (let i = 0; i <= ediciones.length; i++) {
    const e = ediciones[i - 1];
    if (e) {
      crecer(x, e.fecha);
      const debia = x.saldo, media = medida(x);
      if (e.saldo) { x.conSaldo = true; x.vp = false; x.escrita = x.anotada; fijarSaldo(x, e.saldo); } else cambiar(x, e, d0);
      x.base += medida(x) - media; x.previo += x.saldo - debia; // corregir una cifra no es pagar ni causar intereses
    }
    for (const p of lista) {
      if (turno(p) !== i) continue;
      crecer(x, p.fecha);
      const debia = x.saldo, capital = x.capital, enCuotas = porPagar(x);
      (p.tipo === 'abono' ? abonar : pagar)(x, p.valor);
      const crecio = Math.round(x.solo ? Math.min(p.valor, enCuotas) - (capital - x.capital) : Math.round(debia) - Math.round(x.previo));
      x.registros.push({ pago: p, interes: p.tipo === 'abono' ? 0 : Math.max(0, Math.min(p.valor, crecio)) });
      x.previo = x.saldo; x.ultimo = p.fecha > x.ultimo ? p.fecha : x.ultimo;
    }
  }
  crecer(x, hoy);
  x.saldo = porPagar(x) > 0 ? Math.max(1, Math.round(x.saldo)) : 0;
  const atrasada = x.solo && x.cuotas.find((c) => c.fecha <= x.desde && interesEn(x, c) > 0);
  x.intereses = Math.max(0, x.saldo - Math.round(x.solo ? x.capital : x.previo));
  if (atrasada) x.ultimo = atrasada.fecha;
  return x;
}

export function estadoDeuda(d, pagosDeuda, hoy) {
  const x = libro(d, pagosDeuda, hoy);
  const cuotas = x.cuotas.map((c) => ({ ...c, estado: c.faltante <= 0 ? 'pagada' : c.fecha < hoy ? 'vencida' : c.fecha === hoy ? 'hoy' : 'pendiente' }));
  const vencidas = cuotas.filter((c) => c.estado === 'vencida');
  const saldo = porPagar(x), cuotasPagadas = cuotas.filter((c) => c.estado === 'pagada').length;
  return {
    estado: d.estado === 'cerrada' ? 'cerrada' : saldo === 0 ? 'pagada' : vencidas.length ? 'atrasada' : 'al-dia',
    saldo,
    capital: x.saldo,
    pagado: vivos(pagosDeuda).reduce((s, p) => s + (p.deudaId === d.id && p.fecha <= hoy ? p.valor : 0), 0),
    cuotas,
    cuotasPagadas,
    cuotasPendientes: cuotas.length - cuotasPagadas,
    vencido: vencidas.reduce((s, c) => s + c.faltante, 0),
    proximaCuota: cuotas.find((c) => c.faltante > 0 && c.fecha >= hoy) || null,
    cuotaHoy: cuotas.find((c) => c.fecha === hoy) || null,
    diasAtraso: vencidas.length ? diasEntre(vencidas[0].fecha, hoy) : 0,
    fechaCierre: cuotas.length ? cuotas[cuotas.length - 1].fecha : null,
    costoTotal: d.recibido > 0 ? d.totalPagar - d.recibido : null,
  };
}

// Lo que se debe hoy: el capital con los intereses causados hasta hoy, sin los que aún no se causan.
export const capitalPendienteDeuda = (d, pagosDeuda, hoy, est = estadoDeuda(d, pagosDeuda, hoy)) => est.capital;

// ---------- editar una deuda ----------
// El formulario muestra lo de HOY: lo que debes, las cuotas que faltan, cuánto es cada una y la próxima fecha. Si ya está pagada, lo que se anotó.
export function deudaDeHoy(d, pagosDeuda, hoy) {
  const x = libro(d, pagosDeuda, hoy), i = x.cuotas.findIndex((c) => c.faltante > 0);
  if (i < 0) return { saldoCapital: d.saldoCapital ?? null, numCuotas: d.numCuotas, fechaPrimeraCuota: d.fechaPrimeraCuota, valorCuota: d.valorCuota, pagadas: x.cuotas.length };
  return { saldoCapital: x.conSaldo ? x.saldo : null, numCuotas: x.cuotas.filter((c) => c.faltante > 0).length, fechaPrimeraCuota: x.cuotas[i].fecha, valorCuota: Math.max(1, x.cuota), pagadas: i };
}
// Pasa lo escrito en el formulario a lo que se guarda. `ahora`: fecha-hora ISO.
// Solo se anota lo que cambió: el saldo y su fecha no se tocan si la persona no cambió esa cifra.
export function guardarDesdeHoy(d, campos, pagosDeuda, hoy, ahora) {
  const historia = { saldoCapital: d.saldoCapital ?? null, saldoFecha: d.saldoFecha ?? null, saldoEn: d.saldoEn ?? null, saldosAnteriores: d.saldosAnteriores || [] };
  const antes = deudaDeHoy(d, pagosDeuda, hoy), pagada = antes.pagadas > 0 && !estadoDeuda(d, pagosDeuda, hoy).saldo;
  const cambio = { fecha: hoy, en: ahora, pagadas: antes.pagadas };
  const condiciones = Object.fromEntries(CONDICIONES.map((k) => [k, d[k] ?? null]));
  let inicio = cambiosDe(d).length ? d.condicionesIniciales : condiciones, corregido = false;
  if (campos.yaExistia) {
    if (!validarDeuda({ ...campos, cambios: null, acreedor: 'x' }).ok) return campos; // el formulario muestra el error
    const otroSaldo = campos.saldoCapital > 0 && campos.saldoCapital !== antes.saldoCapital;
    if (campos.valorCuota !== antes.valorCuota) cambio.valorCuota = campos.valorCuota;
    if (campos.frecuencia !== d.frecuencia) cambio.frecuencia = campos.frecuencia;
    if (cambio.frecuencia || campos.fechaPrimeraCuota !== antes.fechaPrimeraCuota) cambio.proxima = campos.fechaPrimeraCuota;
    // Una deuda ya pagada a la que le escriben otro saldo empieza de nuevo, con cuotas nuevas.
    const mas = campos.frecuencia === 'unica' && d.frecuencia === 'unica' && !(pagada && otroSaldo) ? 0 : campos.numCuotas - (pagada && otroSaldo ? 0 : antes.numCuotas);
    if (mas) cambio.masCuotas = mas;
    else if (pagada) delete cambio.proxima; // sin cuotas por venir, la fecha no mueve nada
    if ((campos.tasaMensual ?? null) !== (d.tasaMensual ?? null)) cambio.tasaMensual = campos.tasaMensual ?? null;
    if (!!campos.soloIntereses !== !!d.soloIntereses) cambio.soloIntereses = !!campos.soloIntereses;
    if (otroSaldo) {
      historia.saldosAnteriores = [...historia.saldosAnteriores, { saldoCapital: historia.saldoCapital, saldoFecha: historia.saldoFecha, saldoEn: historia.saldoEn }];
      Object.assign(historia, { saldoCapital: campos.saldoCapital, saldoFecha: hoy, saldoEn: ahora });
    }
  } else {
    // Deuda anotada desde el principio: el formulario muestra el trato completo y lo que se corrige vale desde el comienzo.
    // La cuota es la excepción: si cambiarla dañaría las ya pagadas, vale para las que faltan, también cuando después se corrige otra cosa.
    const limpia = (l) => !l.cuotas.some((c) => c.faltante > 0 && c.abonado > 0) && l.cuotas.filter((c) => c.faltante <= 0).length >= antes.pagadas;
    const otraCuota = campos.valorCuota > 0 && campos.valorCuota !== d.valorCuota;
    const otroTrato = firma({ ...d, ...campos, valorCuota: 0, totalPagar: 0 }) !== firma({ ...d, valorCuota: 0, totalPagar: 0 });
    if (firma({ ...d, ...campos }) !== firma(d)) {
      const seCorrige = !otroTrato || (!d.yaExistia && !!campos.soloIntereses === !!d.soloIntereses && validarDeuda({ ...campos, cambios: [cambio], acreedor: 'x' }).ok);
      const guardaPagadas = otraCuota ? !pagada && !limpia(libro({ ...d, ...campos, id: d.id }, pagosDeuda, hoy)) : cambiosDe(d).length > 0;
      if (!antes.pagadas || !seCorrige || !guardaPagadas) return campos;
    }
    if (otraCuota) cambio.valorCuota = campos.valorCuota;
    if (otroTrato) {
      const mas = campos.numCuotas - d.numCuotas;
      inicio = { ...inicio, numCuotas: inicio.numCuotas + mas, totalPagar: inicio.totalPagar + mas * inicio.valorCuota };
      for (const k of ['fechaInicio', 'fechaPrimeraCuota', 'frecuencia', 'tasaMensual']) if ((campos[k] ?? null) !== (d[k] ?? null)) inicio[k] = campos[k] ?? null;
      corregido = true;
    }
  }
  const cambios = Object.keys(cambio).length > 3 ? [...cambiosDe(d), cambio] : cambiosDe(d);
  const nueva = { ...campos, ...historia, createdAt: d.createdAt, ...condiciones };
  if (!cambios.length) return { ...nueva, cambios: [] };
  nueva.condicionesIniciales = inicio;
  if (corregido || Object.keys(cambio).length > 3) {
    Object.assign(nueva, { valorCuota: campos.valorCuota, frecuencia: campos.frecuencia, tasaMensual: campos.tasaMensual ?? null, soloIntereses: !!campos.soloIntereses });
    const { cuotas } = libro({ ...d, ...nueva, id: d.id, cambios, firmaCambios: firma(nueva) }, pagosDeuda, hoy);
    // Lo que se guarda como condiciones de hoy: todas las cuotas, con las ya pagadas.
    Object.assign(nueva, { numCuotas: cuotas.length, totalPagar: cuotas.reduce((s, c) => s + c.monto, 0), fechaPrimeraCuota: cuotas[0].fecha });
    nueva.fechaInicio = [corregido ? campos.fechaInicio : d.fechaInicio, nueva.fechaPrimeraCuota].sort()[0];
  }
  return { ...nueva, cambios, firmaCambios: firma(nueva) };
}

// ---------- la misma deuda editada en dos aparatos sin internet ----------
// `bitacora` guarda cómo era la deuda y qué escribió la persona en cada edición. Si dos aparatos editaron por aparte, se repiten todas en orden y no se pierde ninguna.
// `en` es el updatedAt de la última edición anotada: si no coincide, algo la cambió sin anotarlo y manda el registro más reciente, como en las demás colecciones.
const DEL_TRATO = [...CONDICIONES, 'saldoCapital', 'saldoFecha', 'saldoEn', 'saldosAnteriores', 'cambios', 'condicionesIniciales', 'firmaCambios', 'createdAt'];
const igual = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const bitacoraDe = (d) => (d.bitacora && d.bitacora.en === d.updatedAt ? d.bitacora : null);
const loQueMuestra = (d, pagosDeuda, hoy) => (d.yaExistia ? deudaDeHoy(d, pagosDeuda, hoy) : { ...d, pagadas: 0 });

// Lo que la persona cambió en el formulario. Las cuotas se guardan contando las ya pagadas.
export function edicionDeuda(d, campos, pagosDeuda, hoy) {
  const antes = loQueMuestra(d, pagosDeuda, hoy), trato = {};
  const { frecuencia, tasaMensual, soloIntereses, fechaInicio } = d;
  const previo = { ...antes, frecuencia, tasaMensual, soloIntereses, fechaInicio };
  for (const k of ['valorCuota', 'frecuencia', 'fechaPrimeraCuota', 'tasaMensual', ...(d.yaExistia ? ['saldoCapital'] : ['fechaInicio'])]) if (!igual(campos[k], previo[k])) trato[k] = campos[k] ?? null;
  if (!!campos.soloIntereses !== !!soloIntereses) trato.soloIntereses = !!campos.soloIntereses;
  if (campos.numCuotas !== antes.numCuotas) trato.numCuotas = antes.pagadas + campos.numCuotas;
  return { fecha: hoy, trato };
}

// Lo que se guarda al editar una deuda. `cambios.edicion` (de edicionDeuda) viene del formulario; sin ella se anotan los campos tal cual.
export function conBitacora(d, cambios, en) {
  const { edicion, ...c } = cambios;
  const { bitacora, ...base } = d;
  const previa = bitacoraDe(d) || { base, ediciones: [] };
  const plano = Object.fromEntries(Object.entries(c).filter(([k, v]) => !(edicion && DEL_TRATO.includes(k)) && !igual(v, d[k])));
  return { ...c, bitacora: { base: previa.base, ediciones: [...previa.ediciones, { en, ...(edicion || {}), plano }], en } };
}

function repetir(d, e, pagosDeuda) {
  let n = d;
  if (e.trato && Object.keys(e.trato).length) {
    const conocidos = vivos(pagosDeuda).filter((p) => p.deudaId === d.id && !(momento(p.createdAt) && p.createdAt > e.en));
    const { pagadas, ...antes } = loQueMuestra(d, conocidos, e.fecha);
    const campos = { ...d, ...antes, ...e.trato };
    for (const k of ['saldosAnteriores', 'cambios', 'condicionesIniciales', 'firmaCambios']) delete campos[k];
    if (e.trato.numCuotas) campos.numCuotas = Math.max(1, e.trato.numCuotas - pagadas);
    if (campos.frecuencia === 'unica') campos.numCuotas = 1;
    campos.totalPagar = campos.valorCuota * campos.numCuotas + (campos.soloIntereses ? (d.yaExistia ? campos.saldoCapital : campos.recibido) || 0 : 0);
    if (d.yaExistia) campos.fechaInicio = [d.fechaInicio, campos.fechaPrimeraCuota].sort()[0];
    n = { ...d, ...guardarDesdeHoy(d, campos, conocidos, e.fecha, e.en) };
  }
  return { ...n, ...e.plano };
}

// La deuda con las ediciones de los dos aparatos, o null si uno ya trae todo lo del otro (o no se puede saber) y basta el más reciente.
export function unirEdiciones(a, b, pagosDeuda) {
  const ba = a && b && !a.deleted && !b.deleted ? bitacoraDe(a) : null, bb = ba && bitacoraDe(b);
  if (!bb || ba.base.updatedAt !== bb.base.updatedAt) return null;
  const todas = new Map([...ba.ediciones, ...bb.ediciones].map((e) => [`${e.en}|${JSON.stringify(e)}`, e]));
  if (todas.size === ba.ediciones.length || todas.size === bb.ediciones.length) return null;
  const ediciones = [...todas].sort(([x], [y]) => (x < y ? -1 : 1)).map(([, e]) => e);
  const n = ediciones.reduce((d, e) => repetir(d, e, pagosDeuda), ba.base);
  const en = new Date(Date.parse(a.updatedAt > b.updatedAt ? a.updatedAt : b.updatedAt) + 1).toISOString();
  const ultimo = ediciones[ediciones.length - 1].fecha || fechaBogota(new Date(en));
  // Si juntas no dan una deuda válida, o la dejan pagada sin estarlo, manda el último cambio.
  if (!validarDeuda(n).ok || (!estadoDeuda(n, pagosDeuda, ultimo).saldo && (estadoDeuda(a, pagosDeuda, ultimo).saldo || estadoDeuda(b, pagosDeuda, ultimo).saldo))) return null;
  return { ...n, updatedAt: en, bitacora: { base: ba.base, ediciones, en } };
}

// Con saldo escrito: la tasa que iguala lo que se debía con las cuotas que faltaban, el último día que se escribieron.
function desdeLoEscrito(d, pagosDeuda) {
  const s = saldoEscrito(d);
  return s ? libro(d, pagosDeuda, [s.fecha, ...cambiosDe(d).map((c) => c.fecha)].sort().pop()) : null;
}
export function tasaRealDeuda(d, pagosDeuda = []) {
  if (d.recibido > 0) return tasaReal(comoPrestamo(alEmpezar(d)));
  const diaria = desdeLoEscrito(d, pagosDeuda)?.tir ?? null;
  return diaria === null ? null : { diaria, mensual: Math.pow(1 + diaria, 365 / 12) - 1, anual: Math.pow(1 + diaria, 365) - 1 };
}
// Lo que faltaba el último día que se escribieron las cifras, para decir cuántos intereses son y en cuánto tiempo.
export function tramoDeuda(d, pagosDeuda = []) {
  const x = desdeLoEscrito(d, pagosDeuda), ultima = x?.cuotas[x.cuotas.length - 1];
  if (!ultima) return { prestamo: comoPrestamo(alEmpezar(d)), capital: capitalDeuda(d) };
  return { prestamo: { ...comoPrestamo(d), totalDevolver: x.ancla.falta, fechaInicio: x.ancla.fecha, numCuotas: 1, valorCuota: x.ancla.falta, fechaPrimeraCuota: ultima.fecha }, capital: x.ancla.saldo };
}

// Una sola tasa para todas las pantallas (fracción: 0.0175). La que escribió la persona manda; si no, la calculada.
export function tasaDeuda(d, pagosDeuda = []) {
  const vacio = { mensual: null, anual: null, fuente: null, nota: null };
  if (!d) return vacio;
  if (d.tasaMensual > 0) {
    const mensual = d.tasaMensual / 100;
    return { mensual, anual: Math.pow(1 + mensual, 12) - 1, fuente: 'escrita', nota: null };
  }
  const escrito = desdeLoEscrito(d, pagosDeuda)?.ancla;
  const capital = escrito ? escrito.saldo : capitalDeuda(d);
  const total = escrito ? escrito.falta : d.totalPagar ?? (d.valorCuota * d.numCuotas);
  if (d.tasaMensual === 0 || (capital > 0 && total > 0 && total <= capital)) return { mensual: 0, anual: 0, fuente: 'sin-interes', nota: null };
  const r = tasaRealDeuda(d, pagosDeuda);
  if (!r || r.mensual == null || !isFinite(r.mensual)) return vacio;
  const antes = !saldoEscrito(d) && d.frecuencia === 'mensual' && d.fechaInicio && d.fechaPrimeraCuota && d.fechaPrimeraCuota < sumarMeses(d.fechaInicio, 1);
  return {
    mensual: r.mensual, anual: r.anual ?? Math.pow(1 + r.mensual, 12) - 1, fuente: 'calculada',
    nota: antes ? 'La primera cuota llega antes de un mes: por eso la tasa real sale un poco más alta.' : null,
  };
}

// Intereses causados desde el último pago (o desde el inicio): explica por qué «lo que debes hoy» sube unos pesos.
export function interesesDeLosDias(d, pagosDeuda, hoy) {
  const { intereses, ultimo } = libro(d, pagosDeuda, hoy);
  return { valor: intereses, dias: Math.max(0, diasEntre(ultimo, hoy)), desde: ultimo };
}

export function validarPagoDeuda({ deuda, pagos, pago, hoy }) {
  const e = {};
  if (!esEntero(pago.valor) || pago.valor < 1) e.valor = 'Escribe un valor mayor que cero';
  if (!esFechaValida(pago.fecha)) e.fecha = 'Fecha no válida';
  else if (pago.fecha > hoy) e.fecha = 'La fecha no puede ser futura';
  if (!pago.cuentaId) e.cuentaId = 'Elige la cuenta de donde salió la plata';
  if (!e.valor) {
    const otros = vivos(pagos).filter((x) => !(pago.id && x.id === pago.id));
    const { saldo, capital } = estadoDeuda(deuda, otros, hoy);
    if (pago.tipo === 'abono' && pago.valor > capital) e.valor = `El abono supera lo que debes hoy (${formatoPesos(capital)})`;
    else if (pago.valor > saldo) e.valor = `El pago supera lo que falta por pagar en cuotas (${formatoPesos(saldo)})`;
  }
  return { ok: Object.keys(e).length === 0, errores: e };
}

// Lo que falta de la cuota de hoy o vencida; si no hay, de la próxima. Nunca más que el saldo.
export function pagoSugeridoDeuda(d, est) {
  const ahora = est.vencido + (est.cuotaHoy ? est.cuotaHoy.faltante : 0);
  const cuota = ahora > 0 ? ahora : (est.proximaCuota?.faltante || d.valorCuota);
  return Math.max(0, Math.min(est.saldo, cuota));
}

// Lo que de verdad te prestaron: lo recibido, el saldo de hoy (deuda que ya existía) o lo que sale de la tasa.
export function capitalDeuda(d) {
  if (d.recibido > 0) return d.recibido;
  if (d.saldoCapital > 0) return d.saldoCapital;
  const total = d.totalPagar ?? (d.valorCuota * d.numCuotas);
  if (d.soloIntereses) return total - d.valorCuota * d.numCuotas;
  if (d.tasaMensual === 0) return total > 0 ? total : null;
  if (d.tasaMensual > 0 && d.valorCuota > 0 && d.numCuotas >= 1) {
    const i = tasaPeriodo(d.tasaMensual / 100, d.frecuencia, d.fechaInicio && d.fechaPrimeraCuota ? diasEntre(d.fechaInicio, d.fechaPrimeraCuota) : null);
    return Math.round(d.valorCuota * (1 - Math.pow(1 + i, -d.numCuotas)) / i);
  }
  return null;
}

// Cuota que no cubre ni los intereses: devuelve los intereses de un mes, o null si la cuota sí baja la deuda.
export function interesSinCubrir(d) {
  const capital = d.saldoCapital || d.recibido;
  if (d.soloIntereses || d.frecuencia === 'unica' || !(d.tasaMensual > 0) || !(capital > 0)) return null;
  return d.valorCuota <= Math.round(capital * tasaPeriodo(d.tasaMensual / 100, d.frecuencia)) ? Math.round((capital * d.tasaMensual) / 100) : null;
}

// ---------- estrategias: avalancha y bola de nieve ----------
export const RAZONES = {
  avalancha: 'Tiene la tasa más alta: cada mes te cobra más',
  'bola-de-nieve': 'Es la más pequeña: la terminas rápido y te motivas',
};

export function ordenPago(lista, estrategia) {
  const tasa = (x) => (x.tasaMensual == null ? -1 : x.tasaMensual === 0 ? -2 : x.tasaMensual);
  const porTasa = (a, b) => tasa(b) - tasa(a) || a.saldo - b.saldo;
  const porSaldo = (a, b) => a.saldo - b.saldo || tasa(b) - tasa(a);
  const nieve = estrategia === 'bola-de-nieve';
  const razon = (x, puesto) => {
    if (nieve) return puesto === 1 ? `Es la más pequeña (${formatoPesos(x.saldo)}): la terminas rápido y te motivas` : `Sigue con esta: debes ${formatoPesos(x.saldo)}`;
    const t = x.tasaMensual;
    if (t == null) return 'No registraste su tasa: escríbela para ordenarla bien';
    if (t === 0) return 'No te cobra intereses: déjala para el final';
    return puesto === 1 ? `Tiene la tasa más alta (${formatoPorcentaje(t, 2)} al mes): cada mes te cobra más` : `Tasa de ${formatoPorcentaje(t, 2)} al mes: sigue cuando termines la anterior`;
  };
  return (lista || [])
    .filter((x) => x.saldo > 0)
    .sort(nieve ? porSaldo : porTasa)
    .map((x, i) => ({ ...x, puesto: i + 1, razon: razon(x, i + 1) }));
}

// ---------- plan para salir de deudas ----------
const DIAS_PERIODO = { diaria: 1, semanal: 7, quincenal: 15, mensual: 30 };
const primerDiaMes = (f) => `${f.slice(0, 7)}-01`;

// Lo que toca pagar este mes (cuotas de deudas y mínimos de tarjetas), incluido todo lo atrasado.
// total = delMes + atrasado. `atrasado` es lo vencido antes de hoy (la misma cifra de Inicio); `anterior`, la parte atrasada de cada renglón.
export function pagosDelMes(datos, hoy) {
  const hasta = sumarDias(sumarMeses(primerDiaMes(hoy), 1), -1);
  const vistos = new Set();
  const tomar = (items) => items.filter((i) => i.tipo === 'pago' && !i.marca && !vistos.has(i.clave) && vistos.add(i.clave));
  const renglon = (col, campo, i) => ({ id: i.extra[campo], nombre: vivos(datos[col]).find((x) => x.id === i.extra[campo])?.[col === 'deudas' ? 'acreedor' : 'nombre'] || i.titulo,
    valor: i.monto, fecha: i.fecha, anterior: i.vencido ? i.monto : 0, cuotasAnteriores: (i.vencido && i.extra.cuotas) || 0, fechaMes: i.fecha, cuotas: i.extra.cuotas || 0 });
  const deudas = tomar(fechasDeudas(datos, { desde: null, hasta, hoy })).map((i) => renglon('deudas', 'deudaId', i));
  const tarjetas = tomar(fechasTarjetas(datos, { desde: null, hasta, hoy })).map((i) => renglon('tarjetas', 'tarjetaId', i));
  const todos = [...deudas, ...tarjetas];
  const total = todos.reduce((s, x) => s + x.valor, 0), atrasado = todos.reduce((s, x) => s + x.anterior, 0);
  return { total, delMes: total - atrasado, atrasado, deudas, tarjetas };
}

// Deudas y tarjetas con saldo, listas para planDePago. tasaMensual es fracción (0.02 = 2 %).
// minimo: lo que se paga cada mes. Lo que se paga una sola vez (cuota semestral, anual o única, el capital de «solo intereses», las compras a 1 cuota y la tarjeta que se paga completa) va aparte, en su fecha.
export function itemsPlan(datos, hoy) {
  const out = [];
  const pagos = datos.pagosDeuda || [];
  for (const d of activas(datos)) {
    const x = libro(d, pagos, hoy);
    if (!(x.saldo > 0)) continue;
    const cuotas = x.cuotas.filter((c) => c.faltante > 0);
    const cadaMes = d.numCuotas > 1 && DIAS_PERIODO[d.frecuencia];
    // Cuotas semanales o quincenales: en pocos meses pueden caer más de las del promedio; lo mensual alcanza para lo que se debe.
    const vienen = cuotas.filter((c) => c.fecha >= primerDiaMes(hoy));
    const meses = vienen.length ? mesesEntre(vienen[0].fecha, vienen[vienen.length - 1].fecha) + 1 : 1;
    const parejo = d.soloIntereses ? 0 : Math.ceil(Math.min(x.saldo, vienen.reduce((s, c) => s + c.faltante, 0)) / meses);
    out.push({
      id: d.id, tipo: 'deuda', nombre: d.acreedor, saldo: x.saldo, tasaMensual: tasaDeuda(d, pagos).mensual || 0,
      minimo: cadaMes ? Math.min(porPagar(x), Math.max(parejo, Math.round((x.cuota * 30) / cadaMes))) : 0,
      aparte: !cadaMes || x.solo, primeraFecha: cuotas[0].fecha, cuotas,
      solo: x.solo, capital: x.capital, tasa: x.tasa, parte: x.parte, vp: x.vp, desde: hoy,
    });
  }
  for (const t of vivos(datos.tarjetas).filter((x) => !x.archivada)) {
    // Proyecta hasta 38 meses: una compra dura 36 cuotas como máximo.
    const est = estadoTarjeta(t, datos.comprasTarjeta, datos.pagosTarjeta, datos.ajustesExtracto, hoy, { proyectarHasta: sumarMeses(hoy, 38) });
    if (!(est.saldo > 0)) continue;
    const cuotas = cuotasTarjeta(est, pagaTodo(datos, t));
    const x = { id: t.id, tipo: 'tarjeta', nombre: t.nombre, saldo: est.saldo, tasaMensual: (t.tasaMensual || 0) / 100, sinTasa: t.tasaMensual == null, minimo: Math.round(est.saldo * 0.05), primeraFecha: cuotas[0]?.fecha || null };
    if (cuotas.length) {
      // El mínimo es el mes más alto pagando cada extracto a tiempo: el pendiente o el que sigue.
      x.cuotas = cuotas; x.minimo = 0;
      const p = { ...x, cuotas: cuotas.map((c) => ({ ...c })) };
      for (let m = 0; m < 48 && p.saldo > 0; m++) { const y = tocaEsteMes(p, mesDe(hoy, m)); x.minimo = Math.max(x.minimo, y.toca - y.aparte); pagarMes(p, y.toca, mesDe(hoy, m)); }
    }
    out.push(x);
  }
  return out;
}

const porPedir = (c) => c.valor > 0 || (c.interes > 0 && !c.cobrada); // un extracto puede traer solo intereses
// Lo que pide cada extracto, desde el próximo pago (el mismo de Agenda e Inicio). `una`: lo que se paga una sola vez.
// interes: solo se conoce el que ya viene en el próximo pago; el de los que siguen depende de cuánto se deba para entonces.
function cuotasTarjeta(est, todo) {
  const pedidos = pagosPedidos(est, todo);
  if (!pedidos.length) return [];
  if (todo) return pedidos.map((p) => ({ fecha: p.fechaLimite, valor: p.valor, una: p.valor, interes: 0 }));
  const p = pedidos[0];
  const deUna = new Set(est.compras.filter((c) => c.cuotas === 1 && c.formaPago !== 'minimo' && !c.avance).map((c) => c.id));
  const una = (x) => x.detalle.reduce((s, y) => s + (deUna.has(y.compraId) ? y.capital : 0), 0);
  const siguen = est.extractos.filter((x) => x.proyectado && x.fechaCorte > p.fechaCorte);
  const capital = Math.max(0, est.saldo - siguen.reduce((s, x) => s + x.capital, 0));
  const interes = p.estimado ? Math.max(0, p.valor - capital) : 0;
  return [{ fecha: p.fechaLimite, valor: p.valor - interes, una: Math.min(p.valor - interes, una(est.extractos.find((x) => x.fechaCorte === p.fechaCorte))), interes },
    ...siguen.map((x) => ({ fecha: x.fechaLimite, valor: x.capital, una: una(x) }))].filter(porPedir);
}

// Suma de lo que se paga cada mes.
export const minimosPlan = (items) => items.reduce((s, x) => s + Math.min(x.minimo, x.saldo), 0);

const MAX_MESES = 360;
const mesesEntre = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
const mesDe = (hoy, n) => { const ini = sumarMeses(primerDiaMes(hoy), n); return { ini, fin: sumarDias(sumarMeses(ini, 1), -1) }; };
const deUnaVez = (x) => x.cuotas.reduce((s, c) => s + c.una, 0);

// Lo que toca pagar en el mes y cuánto de eso va aparte (no es de cada mes). A las tarjetas les suma el interés de su corte.
function tocaEsteMes(x, { ini, fin }) {
  if (!x.cuotas) { // sin fechas de cuotas: solo se sabe el mínimo
    x.saldo += Math.round(x.saldo * x.tasaMensual);
    return { toca: !x.primeraFecha || x.primeraFecha <= fin ? Math.min(x.minimo, x.saldo) : 0, aparte: 0 };
  }
  const vencen = x.cuotas.filter((c) => c.fecha <= fin);
  if (x.tipo === 'deuda') {
    const suma = (l) => l.reduce((s, c) => s + c.faltante, 0), todas = suma(vencen);
    if (x.aparte) return { toca: todas, aparte: Math.max(0, todas - x.minimo) };
    // Atrasada: se pone al día al ritmo de su cuota. Al día: paga todas las del mes (en la semanal a veces son 5).
    return { toca: vencen[0]?.fecha < ini ? Math.min(todas, x.minimo) : todas, aparte: 0 };
  }
  const nuevas = vencen.filter((c) => !c.cobrada);
  for (const c of nuevas.length ? nuevas : vencen.slice(0, 1)) {
    const i = (!c.cobrada && c.interes) ?? Math.round(Math.max(0, x.saldo - deUnaVez(x)) * x.tasaMensual); // a 1 cuota no hay intereses
    x.saldo += i; c.valor += i; c.cobrada = true;
  }
  const toca = vencen.length === x.cuotas.length ? x.saldo : Math.min(x.saldo, vencen.reduce((s, c) => s + c.valor, 0));
  return { toca, aparte: Math.min(toca, vencen.reduce((s, c) => s + c.una, 0)) };
}

// Paga `v` a lo que vence en el mes. Devuelve lo que de verdad salió del bolsillo.
function pagarMes(x, v, { fin }) {
  const saldo = x.saldo;
  if (x.tipo === 'deuda' && x.cuotas) {
    let salio = 0;
    for (const c of x.cuotas) {
      if (!(v - salio > 0) || c.fecha > fin || !(x.saldo > 0)) break;
      crecer(x, c.fecha);
      const y = Math.min(v - salio, c.faltante, x.solo || x.parte < 1 ? Infinity : Math.ceil(x.saldo));
      pagar(x, y); salio += y;
    }
    x.cuotas = x.cuotas.filter((c) => c.faltante > 0);
    return salio;
  }
  x.saldo = saldo - v < 1 ? 0 : saldo - v;
  if (x.cuotas) {
    let resto = v;
    for (const c of x.cuotas) if (c.fecha <= fin) { const y = Math.min(resto, c.valor); c.valor -= y; resto -= y; c.una = 0; }
    x.cuotas = x.cuotas.filter(porPedir);
  }
  return v;
}
// Un pago extra: a la deuda le entra como abono; a la tarjeta le baja las últimas cuotas (lo de 1 cuota no: se paga aparte).
function pagarExtra(x, disponible, fecha) {
  if (x.tipo === 'deuda' && x.cuotas) {
    crecer(x, fecha);
    const v = Math.min(disponible, Math.ceil(x.saldo));
    abonar(x, v);
    x.cuotas = x.cuotas.filter((c) => c.faltante > 0);
    return v;
  }
  const v = Math.max(0, Math.min(disponible, x.saldo - (x.cuotas ? deUnaVez(x) : 0)));
  let resto = v;
  for (const c of [...(x.cuotas || [])].reverse()) { const y = Math.min(resto, c.valor - c.una); c.valor -= y; resto -= y; }
  if (x.cuotas) x.cuotas = x.cuotas.filter(porPedir);
  x.saldo = x.saldo - v < 1 ? 0 : x.saldo - v;
  return v;
}

/* Simula mes a mes: cada deuda paga lo que le toca y, con `extra`, lo que queda del presupuesto va a la primera de la lista.
   Lo que no es de cada mes sale aparte del presupuesto. `alcanza` false: lo de cada mes se paga hasta donde dé el presupuesto. */
function simular(items, presupuesto, estrategia, hoy, { extra = true, alcanza = true } = {}) {
  // Una tarjeta sin tasa anotada sí cobra intereses: va antes que una deuda sin interés (con la familia).
  const peso = (x) => x.tasaMensual || (x.sinTasa ? 1e-9 : 0);
  const cara = (a, b) => peso(b) - peso(a) || a.saldo0 - b.saldo0;
  const pequena = (a, b) => a.saldo0 - b.saldo0 || b.tasaMensual - a.tasaMensual;
  const est = items.map((x) => ({
    ...x, saldo0: x.saldo, minimo: Math.min(x.minimo, x.saldo), cuotas: x.cuotas?.map((c) => ({ ...c })), pagado: 0, mesPago: null, pagoPrimerMes: 0, mesLibre: null,
  })).sort(estrategia === 'pequena' ? pequena : cara);
  // Empieza este mes si algo vence (o no se sabe cuándo); si no, el que viene, aunque la primera cuota esté más lejos.
  const primera = est.map((x) => x.primeraFecha).filter((f) => f && esFechaValida(f)).sort()[0];
  const salto = primera && primera > mesDe(hoy, 0).fin ? 1 : 0;
  const apartes = [];
  let k = 0;
  while (k < MAX_MESES && est.some((x) => !x.mesLibre)) {
    const mes = mesDe(hoy, salto + k), nombre = mes.ini.slice(0, 7);
    k++;
    let sobra = presupuesto;
    const anotar = (x, v) => {
      if (!(v > 0)) return;
      x.pagado += v;
      x.mesPago ??= nombre;
      if (x.mesPago === nombre) x.pagoPrimerMes += v;
    };
    const vivas = est.filter((x) => !x.mesLibre);
    for (const x of vivas) {
      const { toca, aparte } = tocaEsteMes(x, mes);
      const v = pagarMes(x, aparte + (alcanza ? toca - aparte : Math.min(toca - aparte, sobra)), mes);
      sobra = Math.max(0, sobra - Math.max(0, v - aparte));
      anotar(x, v);
      if (Math.min(v, aparte) > 0) apartes.push({ id: x.id, nombre: x.nombre, mes: nombre, valor: Math.round(Math.min(v, aparte)) });
    }
    // Este mes ya va corriendo: lo extra empieza el que viene. Si no, tener una cuota este mes adelantaba la salida.
    if (extra && (!primera || salto + k > 1)) for (const x of vivas) {
      if (!(sobra > 0)) break;
      if (!(x.saldo > 0)) continue;
      const v = pagarExtra(x, sobra, sumarMeses(hoy, salto + k - 1));
      sobra -= v; anotar(x, v);
    }
    for (const x of vivas) if (!(x.saldo > 0)) x.mesLibre = nombre;
  }
  const termino = est.every((x) => x.mesLibre);
  return {
    termino, meses: termino ? k : null, mes: termino ? est.map((x) => x.mesLibre).sort().pop() || null : null, apartes,
    intereses: Math.round(est.reduce((s, x) => s + x.pagado - x.saldo0, 0)),
    orden: est.map((x) => ({ id: x.id, nombre: x.nombre, pagoPrimerMes: Math.round(x.pagoPrimerMes), mesPago: x.mesPago, mesLibre: x.mesLibre })),
  };
}

// estrategia: 'cara' (la de mayor tasa primero) o 'pequena' (la de menor saldo primero). `apartes`: pagos que no son de cada mes, con su mes.
// automatico: la persona no escribió un monto; paga cada cuota cuando toca y nada más. Así, deber más nunca adelanta la salida.
export function planDePago(items, presupuesto, estrategia, hoy, { automatico = false } = {}) {
  const vivas = (items || []).filter((x) => x.saldo > 0);
  const minimos = minimosPlan(vivas);
  const alcanza = automatico || presupuesto >= minimos;
  const m = simular(vivas, 0, estrategia, hoy, { extra: false });
  const r = automatico ? m : simular(vivas, Math.max(0, presupuesto), estrategia, hoy, { alcanza });
  const soloMin = alcanza && m.termino ? m.intereses : null;
  return {
    alcanza, minimos, faltan: alcanza ? 0 : minimos - presupuesto, orden: r.orden, apartes: r.apartes, mesLibre: alcanza ? r.mes : null, meses: alcanza ? r.meses : null,
    intereses: alcanza ? r.intereses : null, interesesSoloMinimos: soloMin, ahorro: soloMin !== null && r.termino ? Math.max(0, soloMin - r.intereses) : null,
  };
}

// Lo pagado y lo total de las deudas vivas (sin tarjetas), más el avance sobre lo que debes hoy.
// V15: `debes` es EXACTAMENTE «Lo que debes en total» (capital de deudas + saldo de tarjetas); `bajado` es lo que ya bajó de eso.
export function pagadoTotal(datos, hoy) {
  const pagos = datos.pagosDeuda || [];
  let pagado = 0, total = 0, bajado = 0, debes = 0;
  for (const d of activas(datos)) {
    const x = libro(d, pagos, hoy);
    const pagadoD = estadoDeuda(d, pagos, hoy).pagado;
    pagado += pagadoD; total += d.totalPagar || 0; debes += x.saldo;
    bajado += Math.max(0, Math.min(pagadoD - x.registros.reduce((s, y) => s + y.interes, 0), Math.round(x.base) - x.saldo)); // X27: lo pagado menos los intereses
  }
  for (const t of vivos(datos.tarjetas).filter((x) => !x.archivada)) {
    const e = estadoTarjeta(t, datos.comprasTarjeta, datos.pagosTarjeta, datos.ajustesExtracto, hoy);
    debes += e.saldo;
    // Lo que bajó la tarjeta: lo pagado menos los intereses, el manejo y los cargos que se le sumaron.
    const pagadoT = vivos(datos.pagosTarjeta).filter((x) => x.tarjetaId === t.id && x.fecha <= hoy).reduce((s, x) => s + x.valor, 0);
    const cargos = e.extractos.filter((x) => !x.proyectado).reduce((s, x) => s + x.intereses + x.manejo + Math.max(0, x.ajuste), 0);
    bajado += Math.max(0, pagadoT - cargos);
  }
  const pct = bajado + debes > 0 ? Math.round((100 * bajado) / (bajado + debes)) : 0;
  return { pagado, total, bajado, debes, pct };
}

// V4: el gasto fijo y la cuota de la deuda caen en días distintos del mes.
export function fechaDelFijo(rec, fechaDeuda) {
  const fechaFijo = rec?.proximaFecha || null;
  return { distinta: !!(fechaFijo && fechaDeuda && fechaFijo.slice(8, 10) !== fechaDeuda.slice(8, 10)), fechaFijo, fechaDeuda };
}

// R6 #30: mientras la persona no escriba cuánto puede pagar, el plan arranca con la suma de los mínimos (no con lo que sobra del sueldo, que se ve irreal).
export function presupuestoInicial(d, minimos) {
  return Math.ceil(minimos || 0);
}

// R6 #31: lo que falta pagar del plan este mes (presupuesto − pagado en el mes − lo que ya se cuenta como cuota o mínimo pendiente).
export function faltaDelPlanMes(datos, hoy, presupuesto, yaContado = 0) {
  if (!(presupuesto > 0)) return 0;
  const mes = hoy.slice(0, 7);
  const delMes = (l) => vivos(l).filter((x) => String(x.fecha).slice(0, 7) === mes && x.fecha <= hoy).reduce((s, x) => s + (x.valor || 0), 0);
  const pagado = delMes(datos.pagosDeuda) + delMes(datos.pagosTarjeta);
  return Math.max(0, Math.round(presupuesto - pagado - yaContado));
}

// E24: un gasto fijo vivo con valor y día (o nombre) parecidos a la cuota de la deuda: se contaría dos veces.
const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const palabras = (t) => norm(t).split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
export function gastoFijoParecido(deuda, recurrentes) {
  const cuota = deuda.valorCuota;
  if (!(cuota > 0)) return null;
  const diaD = deuda.fechaPrimeraCuota ? Number(deuda.fechaPrimeraCuota.slice(8, 10)) : null;
  const pa = palabras(deuda.acreedor);
  return vivos(recurrentes).find((r) => {
    if (r.activo === false || r.tipo !== 'gasto' || Math.abs(r.valor - cuota) > cuota * 0.1) return false;
    const diaR = r.proximaFecha ? Number(r.proximaFecha.slice(8, 10)) : null;
    const dia = diaD != null && diaR != null && Math.abs(diaD - diaR) <= 3;
    return dia || palabras(r.nombre).some((w) => pa.includes(w));
  }) || null;
}

// ---------- fechas (hoy, próximos, agenda, Google Calendar) ----------
const activas = (datos) => vivos(datos.deudas).filter((d) => d.estado !== 'cerrada');

// V5: con abono, «Pagaste $100.000 · falta $1.050.000» (nunca parece que ya se pagó todo).
const detalleCuota = (texto, abonado, falta) => (abonado > 0 ? `Pagaste ${formatoPesos(abonado)} · falta ${formatoPesos(falta)}` : texto);

export function fechasDeudas(datos, { desde = null, hasta, hoy }) {
  const items = [];
  const pagos = datos.pagosDeuda || [];
  const cuentaTexto = (valor) => {
    const { nombre } = cuentaDePago(datos, valor);
    return nombre ? `de ${nombre}` : undefined;
  };
  for (const d of activas(datos)) {
    const est = estadoDeuda(d, pagos, hoy);
    const diaria = d.frecuencia === 'diaria';
    const total = est.cuotas.length;
    const base = {
      modulo: 'deudas', tipo: 'pago', titulo: `Pagar: ${d.acreedor}`,
      ruta: `deuda?id=${d.id}`, enCalendario: !diaria, marca: null,
    };
    const pendientes = est.cuotas.filter((c) => c.faltante > 0 && c.fecha <= hasta);
    if (desde === null) {
      // Lo atrasado (antes de hoy) va aparte: la cuota de hoy y las que vienen no cuentan como atrasadas.
      for (const [grupo, vencido] of [[pendientes.filter((c) => c.fecha < hoy), true], [pendientes.filter((c) => c.fecha >= hoy), false]]) {
        if (!grupo.length) continue;
        const primera = grupo[0];
        const monto = grupo.reduce((s, c) => s + c.faltante, 0);
        items.push({
          ...base, clave: `deuda:${d.id}:${primera.n}`, fecha: primera.fecha,
          detalle: detalleCuota(grupo.length > 1 ? `${grupo.length} cuotas${vencido ? ' atrasadas' : ''}` : `Cuota ${primera.n} de ${total}`, grupo.reduce((s, c) => s + (c.abonado || 0), 0), monto),
          monto, vencido, cuentaTexto: cuentaTexto(monto),
          acciones: [{ clave: 'pague', texto: `Pagar ${formatoPesos(monto)}`, variante: 'primario' }],
          extra: { deudaId: d.id, cuotas: grupo.length },
        });
      }
      if (!pendientes.length) {
        // Si hoy se registró un pago, se muestra marcado para poder deshacerlo.
        const hechos = vivos(pagos).filter((x) => x.deudaId === d.id && x.tipo === 'pago' && x.fecha === hoy)
          .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
        const ultimo = hechos[hechos.length - 1];
        if (ultimo && hoy <= hasta) {
          items.push({
            ...base, clave: `deuda:${d.id}:pago:${hoy}`, fecha: hoy, enCalendario: false,
            detalle: '', monto: ultimo.valor, vencido: false, acciones: [],
            marca: { texto: `Pagado ✓ ${formatoPesos(ultimo.valor)}`, tono: 'ok', deshacer: 'deshacer' },
            extra: { deudaId: d.id, pagoId: ultimo.id },
          });
        }
      }
      continue;
    }
    for (const c of est.cuotas) {
      if (c.faltante <= 0 || c.fecha < desde || c.fecha > hasta) continue;
      items.push({
        ...base, clave: `deuda:${d.id}:${c.n}`, fecha: c.fecha, detalle: detalleCuota(`Cuota ${c.n} de ${total}`, c.abonado || 0, c.faltante),
        monto: c.faltante, vencido: c.fecha < hoy, cuentaTexto: cuentaTexto(c.faltante),
        acciones: [{ clave: 'pague', texto: `Pagar ${formatoPesos(c.faltante)}`, variante: 'primario' }],
        extra: { deudaId: d.id },
      });
    }
  }
  return items.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.titulo.localeCompare(b.titulo, 'es'));
}

export function aportePatrimonio(datos, hoy) {
  const pagos = datos.pagosDeuda || [];
  const valor = activas(datos).reduce((s, d) => s + capitalPendienteDeuda(d, pagos, hoy), 0);
  return { tienes: [], debes: [{ id: 'deudas', emoji: '🧾', texto: 'Mis deudas', valor, ayuda: 'deuda-saldo', ruta: 'deudas' }] };
}

// Solo el interés de cada pago es gasto; el capital no (va en «otros movimientos» del reporte).
// V7: interés de cada pago = lo que creció la deuda desde el pago anterior (la misma cuenta de la ficha).
export function transaccionesDeudas(datos, desde, hasta) {
  const out = [];
  for (const d of vivos(datos.deudas)) {
    for (const { pago: p, interes } of libro(d, datos.pagosDeuda, hasta).registros) {
      if (p.fecha >= desde && interes > 0) out.push({ fecha: p.fecha, tipo: 'gasto', valor: interes, categoriaId: 'cat-intereses-pagados', negocioId: d.negocioId || 'neg-personal', origen: 'pagosDeuda', ref: { col: 'pagosDeuda', id: p.id }, texto: `Intereses · ${d.acreedor}` });
    }
  }
  return out;
}

// ---------- bloque «Tus deudas» de Inicio ----------
const debesEn = (datos, fecha) => {
  const pagos = datos.pagosDeuda || [];
  const deudas = activas(datos).filter((d) => !d.fechaInicio || d.fechaInicio <= fecha || saldoEscrito(d)).reduce((s, d) => s + capitalPendienteDeuda(d, pagos, fecha), 0);
  return deudas + vivos(datos.tarjetas).filter((t) => !t.archivada).reduce((s, t) => s + estadoTarjeta(t, datos.comprasTarjeta, datos.pagosTarjeta, datos.ajustesExtracto, fecha).saldo, 0);
};

// Sin monto escrito: los mínimos de hoy o los del inicio del mes (los mayores), así pagar de más no lo baja ni aleja la fecha.
export const presupuestoAutomatico = (datos, hoy, items = itemsPlan(datos, hoy)) =>
  presupuestoInicial(datos, Math.max(minimosPlan(items), minimosPlan(itemsPlan(datos, `${hoy.slice(0, 7)}-01`))));

export function resumenDeudasInicio(datos, hoy, { presupuesto } = {}) {
  const items = itemsPlan(datos, hoy);
  const vacio = { hay: false, mesLibre: null, bajado: 0, debes: 0, pct: 0, bajasteMes: 0, siguiente: null, totalMes: 0, atrasado: 0, tarjetasMes: 0, consejo: null };
  if (!items.length) return vacio;
  const guardado = datos.ajustes?.presupuestoDeudas;
  const escrito = [presupuesto, guardado].find((v) => Number.isInteger(v) && v > 0);
  const automatico = !escrito;
  const pres = escrito || presupuestoAutomatico(datos, hoy, items);
  const plan = planDePago(items, pres, 'cara', hoy, { automatico });
  const mesLibre = plan.mesLibre;
  const pt = pagadoTotal(datos, hoy);
  // Corregir a mano lo que debes no es haber pagado: nunca más de lo que se pagó en el mes.
  const pagadoMes = [...vivos(datos.pagosDeuda), ...vivos(datos.pagosTarjeta)].reduce((s, x) => s + (x.fecha <= hoy && x.fecha.slice(0, 7) === hoy.slice(0, 7) ? x.valor : 0), 0);
  const bajasteMes = Math.max(0, Math.min(pagadoMes, debesEn(datos, `${hoy.slice(0, 7)}-01`) - pt.debes));

  const nombreDe = (col, id) => vivos(datos[col]).find((x) => x.id === id);
  const limite = sumarDias(hoy, 45);
  const candidatos = [
    ...fechasDeudas(datos, { desde: null, hasta: hoy, hoy }),
    ...fechasDeudas(datos, { desde: sumarDias(hoy, 1), hasta: limite, hoy }),
    ...fechasTarjetas(datos, { desde: null, hasta: limite, hoy }),
  ].filter((i) => i.tipo === 'pago' && !i.marca && i.monto > 0)
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
  // W18: primero lo que vence en 7 días o está atrasado; si no hay nada urgente, el extra va a la 1.ª del plan.
  const c = candidatos.find((i) => i.fecha <= sumarDias(hoy, 7));
  // «Abona extra» no sirve en una tarjeta que se paga completa; y si la plata no alcanza (sinExtra), no se sugiere abonar de más.
  const completa = (id) => { const t = nombreDe('tarjetas', id); return !!t && pagaTodo(datos, t); };
  const p1 = datos.sinExtra ? null : plan.orden?.find((x) => !completa(x.id));
  const siguiente = !c ? (p1 ? { tipo: items.find((x) => x.id === p1.id)?.tipo === 'tarjeta' ? 'tarjeta' : 'deuda', id: p1.id, nombre: p1.nombre, extra: true, valor: 0, fecha: null, vencido: false } : null) : (c.modulo === 'tarjetas'
    ? { tipo: 'tarjeta', id: c.extra.tarjetaId, nombre: nombreDe('tarjetas', c.extra.tarjetaId)?.nombre || c.titulo, valor: c.monto, fecha: c.fecha, vencido: c.fecha < hoy, cuentaTexto: c.cuentaTexto }
    : { tipo: 'deuda', id: c.extra.deudaId, nombre: nombreDe('deudas', c.extra.deudaId)?.acreedor || c.titulo, valor: c.monto, fecha: c.fecha, vencido: c.fecha < hoy, cuentaTexto: c.cuentaTexto });

  const mes = pagosDelMes(datos, hoy);
  // Los $100.000 se comparan con lo mismo pasando lo que se libera a la siguiente, no con pagar cada cuota cuando toca.
  const conLoMismo = automatico ? planDePago(items, pres, 'cara', hoy) : plan;
  const mejor = planDePago(items, pres + 100000, 'cara', hoy).mesLibre;
  const consejo = !datos.sinExtra && conLoMismo.alcanza && mejor && (!conLoMismo.mesLibre || mejor < conLoMismo.mesLibre) ? { extra: 100000, mesLibre: mejor } : null;
  return { hay: true, faltan: plan.faltan, mesLibre, bajado: pt.bajado, debes: pt.debes, pct: pt.pct, bajasteMes, siguiente, totalMes: mes.total, atrasado: mes.atrasado, tarjetasMes: mes.tarjetas.reduce((s, x) => s + x.valor, 0), consejo }; // totalMes: lo atrasado más lo de este mes
}

export function alertasDeudas(datos, hoy) {
  const out = [];
  for (const d of activas(datos)) {
    const est = estadoDeuda(d, datos.pagosDeuda || [], hoy);
    if (est.vencido > 0) {
      out.push({ id: `deuda-atrasada-${d.id}`, tono: 'peligro', emoji: '⏰', texto: `Tienes ${formatoPesos(est.vencido)} atrasados con ${d.acreedor}`, ruta: `deuda?id=${d.id}`, prioridad: 3 });
    } else if (est.proximaCuota && est.saldo > 0) {
      const dias = Math.round((Date.parse(est.proximaCuota.fecha) - Date.parse(hoy)) / 86400000);
      if (dias >= 0 && dias <= 3 && d.frecuencia !== 'diaria') {
        out.push({ id: `deuda-vence-${d.id}`, tono: 'alerta', emoji: '🧾', texto: `Tu cuota con ${d.acreedor} vence ${formatoRelativo(est.proximaCuota.fecha, hoy)}: ${formatoPesos(est.proximaCuota.faltante)}`, ruta: `deuda?id=${d.id}`, prioridad: 2 });
      }
    }
  }
  return out;
}
