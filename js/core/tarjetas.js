// Tarjetas de crédito estilo Colombia (valores estimados). Módulo puro: recibe `hoy` como parámetro.
// NUNCA hay número completo ni CVV: solo los últimos 4 dígitos, opcionales.
import { esFechaValida, diasEntre, sumarDias, sumarMeses, formatoCorto } from './fechas.js';
import { formatoPesos } from './dinero.js';
import * as anotar from './anotar.js';
import { cuentaQueAlcance } from './capital.js';

// V1/V6: toda pantalla proyecta igual de lejos, así el mínimo y la fecha son los mismos en Pagar, Inicio y Agenda.
export const HORIZONTE_DIAS = 400;
export const AVISO_MINIMO_36 = 'Calculamos el mínimo como si pagaras esta deuda en 36 cuotas. Si tu extracto dice otra cifra, toca «Ajustar al extracto»: sale en la tarjeta cuando ya hay un extracto.';

const esEntero = (n) => Number.isInteger(n);
const vivos = (l) => (l || []).filter((x) => x && !x.deleted);
const pad = (n) => String(n).padStart(2, '0');
const ultimoDiaMes = (anio, mes) => new Date(Date.UTC(anio, mes, 0)).getUTCDate();

// ---------- fechas del ciclo ----------
// Lo de extractos anteriores que sigue sin pagar: nunca más que el mínimo pendiente (los pagos cubren primero lo viejo).
export function anteriorSinPagar(u, e) {
  if (!u) return 0;
  return Math.min(Math.max(0, (u.vencidoAnterior || 0) - (u.pagado || 0)), e.pendienteMinimo || 0);
}

export function fechaCorte(anio, mes, diaCorte) {
  return `${anio}-${pad(mes)}-${pad(Math.min(diaCorte, ultimoDiaMes(anio, mes)))}`;
}

export function fechaLimite(tarjeta, corte) {
  const { diaCorte, diaPago } = (tarjeta.cortesAnteriores || []).find((x) => corte <= x.hasta) || tarjeta;
  const [a, m] = corte.split('-').map(Number);
  const [a2, m2] = m === 12 ? [a + 1, 1] : [a, m + 1];
  const f = fechaCorte(a, m, diaPago);
  // Mes corto: el pago cae antes o el mismo día del corte (corte 30, pago 31 en febrero) → al día siguiente.
  const limite = diaPago > diaCorte && f > corte ? f
    : diaPago > diaCorte && corte === fechaCorte(a, m, diaCorte) ? sumarDias(corte, 1) : fechaCorte(a2, m2, diaPago);
  // Nunca llega al corte siguiente: si no, a quien paga ese día le cobran antes de pagar (o nunca cobra interés).
  const sig = fechaCorte(a2, m2, diaCorte);
  return limite < sig ? limite : sumarDias(sig, -1);
}

const primerCorte = (dia, fecha) => {
  const [a, m] = fecha.split('-').map(Number);
  const c = fechaCorte(a, m, dia);
  if (fecha <= c) return c;
  return m === 12 ? fechaCorte(a + 1, 1, dia) : fechaCorte(a, m + 1, dia);
};

// Una compra cae en el primer corte que sea igual o posterior a su fecha.
// cortesAnteriores: los días que tenía la tarjeta «hasta» una fecha; los extractos que ya salieron no se mueven.
export function corteDeCompra(tarjeta, fecha) {
  let f = fecha;
  for (const x of tarjeta.cortesAnteriores || []) {
    if (f > x.hasta) continue;
    const c = primerCorte(x.diaCorte, f);
    if (c <= x.hasta) return c;
    f = sumarDias(x.hasta, 1);
  }
  return primerCorte(tarjeta.diaCorte, f);
}

const siguienteCorte = (tarjeta, corte) => corteDeCompra(tarjeta, sumarDias(corte, 1));

// Al cambiar el día de corte: lo ya cortado conserva sus días y el nuevo vale desde el próximo extracto (uno por mes). Lo que se debe hoy no cambia.
export function cambiarCorte(tarjeta, ultimo, hoy) {
  const [a, m] = hoy.split('-').map(Number);
  const hasta = ultimo.fechaCorte.slice(0, 7) === hoy.slice(0, 7) ? fechaCorte(a, m, 31) : hoy;
  return [...(tarjeta.cortesAnteriores || []), { diaCorte: tarjeta.diaCorte, diaPago: tarjeta.diaPago, hasta }];
}

// Los cortes desde una fecha hasta el primero después de `limite`. Un extracto ajustado ya salió en su fecha:
// si la tarjeta cambió de día sin guardar el anterior, ese es el corte de su mes.
function listaCortes(tarjeta, desde, limite, ajustes) {
  const fijos = [...ajustes.keys()].filter((f) => f >= desde && f <= limite);
  const cortes = new Set(fijos);
  for (let f = corteDeCompra(tarjeta, desde), k = 0; k < 400; f = siguienteCorte(tarjeta, f), k++) {
    if (fijos.some((x) => x.slice(0, 7) === f.slice(0, 7))) continue;
    cortes.add(f);
    if (f > limite) break;
  }
  return [...cortes].sort();
}

// ---------- lo que ya se debía al crear la tarjeta (X14) ----------
// Fechas de pago del último año, de la más vieja a la del próximo corte.
function pagosCercanos(tarjeta, hoy) {
  const out = [];
  for (let k = -12; k <= 1; k++) {
    const [a, m] = sumarMeses(`${hoy.slice(0, 7)}-01`, k).split('-').map(Number);
    const corte = fechaCorte(a, m, tarjeta.diaCorte);
    out.push({ corte, limite: fechaLimite(tarjeta, corte) });
    if (corte > hoy) break;
  }
  return out;
}

// La próxima fecha de pago y la última que ya pasó.
export function fechasDePago(tarjeta, hoy) {
  const l = pagosCercanos(tarjeta, hoy);
  return { proxima: l.find((x) => x.limite >= hoy).limite, vencida: l.filter((x) => x.limite < hoy).pop().limite };
}

// Fecha para la deuda previa: el corte cuyo pago cae más cerca de la fecha escrita; si ese corte no ha llegado, hoy.
export function fechaDeudaInicial(tarjeta, fechaPago, hoy) {
  const lejos = (x) => Math.abs(diasEntre(x.limite, fechaPago));
  const { corte } = pagosCercanos(tarjeta, hoy).reduce((a, b) => (lejos(b) < lejos(a) ? b : a));
  return { fecha: corte < hoy ? corte : hoy, yaCorto: corte <= hoy };
}

// ---------- validaciones ----------
export function validarTarjeta(t) {
  const e = {};
  if (!String(t.nombre || '').trim()) e.nombre = 'Ponle un nombre a la tarjeta';
  if (!esEntero(t.cupo) || t.cupo < 1) e.cupo = 'Escribe el cupo de la tarjeta';
  if (!esEntero(t.diaCorte) || t.diaCorte < 1 || t.diaCorte > 31) e.diaCorte = 'Un día entre 1 y 31';
  if (!esEntero(t.diaPago) || t.diaPago < 1 || t.diaPago > 31) e.diaPago = 'Un día entre 1 y 31';
  if (t.ultimos4 !== undefined && t.ultimos4 !== null && t.ultimos4 !== '' && !/^\d{4}$/.test(String(t.ultimos4))) e.ultimos4 = 'Solo los últimos 4 dígitos';
  if (t.tasaMensual != null && !(typeof t.tasaMensual === 'number' && t.tasaMensual >= 0 && t.tasaMensual <= 10)) e.tasaMensual = 'La tasa mensual va entre 0 y 10';
  if (t.cuotaManejo != null && (!esEntero(t.cuotaManejo) || t.cuotaManejo < 0)) e.cuotaManejo = 'Escribe 0 si no te cobran manejo';
  return { ok: Object.keys(e).length === 0, errores: e };
}

export function validarCompraTarjeta({ tarjeta, estado, compra, hoy }) {
  const e = {};
  if (compra.avance && !compra.cuentaId) e.cuentaId = 'Elige la cuenta a la que entró la plata';
  if (!esEntero(compra.valor) || compra.valor < 1) e.valor = 'Escribe un valor mayor que cero';
  if (!esEntero(compra.cuotas) || compra.cuotas < 1 || compra.cuotas > 36) e.cuotas = 'Las cuotas van de 1 a 36';
  if (!esFechaValida(compra.fecha)) e.fecha = 'Fecha no válida';
  else if (compra.fecha < estado?.desde) e.fecha = `Lo que anotaste que debías el ${formatoCorto(estado.desde)} ya trae las compras de antes`;
  else if (compra.avance && compra.fecha > hoy) e.fecha = 'La fecha no puede ser futura';
  if (!e.valor && estado && compra.valor > estado.cupoDisponible) e.valor = `Supera tu cupo disponible de ${formatoPesos(estado.cupoDisponible)}`;
  return { ok: Object.keys(e).length === 0, errores: e };
}

export function validarPagoTarjeta({ estado, pago, hoy }) {
  const e = {};
  if (!esEntero(pago.valor) || pago.valor < 1) e.valor = 'Escribe un valor mayor que cero';
  else if (estado && pago.valor > estado.saldo) e.valor = `El pago supera el saldo de ${formatoPesos(estado.saldo)}`;
  if (!esFechaValida(pago.fecha)) e.fecha = 'Fecha no válida';
  else if (pago.fecha > hoy) e.fecha = 'La fecha no puede ser futura';
  else if (pago.fecha < estado?.desde) { e.fecha = `Lo que anotaste que debías el ${formatoCorto(estado.desde)} ya tenía restados los pagos de antes`; delete e.valor; }
  if (!pago.cuentaId) e.cuentaId = 'Elige la cuenta de donde salió la plata';
  return { ok: Object.keys(e).length === 0, errores: e };
}

// ---------- simulación de extractos ----------
// Lo que se paga el día del corte va después: el extracto de ese día ya salió.
const ORDEN = { compra: 0, corte: 1, pago: 2 };

// Cuota de capital de un corte: la última toma lo que falte; con prepago se acorta el plazo.
// formaPago 'minimo' (saldo que ya debías pagado con el mínimo): se difiere a 36 cuotas. Sin formaPago, igual que siempre.
const CUOTAS_MINIMO = 36;
function cuotaCapital(c) {
  const n = c.formaPago === 'minimo' ? CUOTAS_MINIMO : c.cuotas;
  return c.cuotasFact + 1 >= n ? c.restante : Math.min(Math.round(c.valor / n), c.restante);
}

export function estadoTarjeta(tarjeta, comprasTodas, pagosTodos, ajustesTodos, hoy, { proyectarHasta = null } = {}) {
  const tasa = tarjeta.tasaMensual || 0;
  const manejo = tarjeta.cuotaManejo || 0;
  const propias = vivos(comprasTodas).filter((c) => c.tarjetaId === tarjeta.id && c.fecha <= hoy);
  // «Lo que debes hoy» ya trae las compras y los pagos de antes del día en que se anotó: no se cuentan otra vez.
  const desde = propias.reduce((f, c) => (c.saldoFecha > (f || '') ? c.saldoFecha : f), null);
  const compras = propias.filter((c) => c.saldoFecha || !(c.fecha < desde))
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  const pagos = vivos(pagosTodos).filter((p) => p.tarjetaId === tarjeta.id && p.fecha <= hoy && !(p.fecha < desde))
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  const ajustes = new Map(vivos(ajustesTodos).filter((a) => a.tarjetaId === tarjeta.id).map((a) => [a.fechaCorte, a]));

  if (!compras.length) return {
    saldo: 0, aFavor: pagos.reduce((s, p) => s + p.valor, 0), desde, capitalPendiente: 0, cargosPendientes: 0, cupoDisponible: tarjeta.cupo,
    hoy, compras: [], extractos: [], ultimo: null, proximoCorte: siguienteCorte(tarjeta, hoy), pendienteMinimo: 0, costoSoloMinimo: 0,
  };

  // Cortes desde el de la primera compra hasta el límite pedido, y el primero después de hoy.
  const limite = proyectarHasta && proyectarHasta > hoy ? proyectarHasta : hoy;
  const todos = listaCortes(tarjeta, compras[0].fecha, limite, ajustes);
  const proximoCorte = todos.find((f) => f > hoy);
  const cortes = todos.filter((f) => f <= limite);

  const eventos = [
    ...compras.map((c) => ({ f: c.fecha, o: ORDEN.compra, c })),
    ...pagos.map((p) => ({ f: p.fecha, o: ORDEN.pago, p })),
    ...cortes.map((f) => ({ f, o: ORDEN.corte })),
  ].sort((a, b) => a.f.localeCompare(b.f) || a.o - b.o);

  const lista = []; // cada compra: restante = sin facturar; fact = facturado sin pagar
  let cargos = 0;   // intereses, manejo y ajustes facturados sin pagar
  let diferido = 0; // cargos que el extracto del banco no metió en el mínimo: se piden en el corte siguiente
  let favor = 0;    // pagado por encima de lo facturado: baja la deuda ya, y en el corte cubre lo que se facture. Si pasa de lo que se debe, queda para las compras que vengan
  let abonado = 0;  // todo lo pagado de más desde el último corte
  let enPeriodo = false;
  const extractos = [];
  let foto = null;
  let limitePrevio = null; // fecha límite del corte anterior

  const sumaRestante = (l = lista) => l.reduce((s, c) => s + c.restante, 0);
  const yaFacturadas = () => lista.filter((c) => c.cuotasFact > 0); // las que ya salieron en un extracto (son las más viejas)
  const sumaFact = () => lista.reduce((s, c) => s + c.fact, 0);
  const debe = () => sumaRestante() + sumaFact() + cargos + diferido - favor;
  // Reparte el saldo a favor entre las compras, de la más vieja a la más nueva.
  const netas = () => { let v = favor; return lista.map((c) => { const y = Math.min(v, c.restante); v -= y; return { ...c, restante: c.restante - y }; }); };
  const tomarFoto = () => {
    if (foto) return;
    const l = netas();
    foto = { aFavor: Math.max(0, favor - sumaRestante()), capital: sumaRestante(l) + sumaFact(), cargos: cargos + diferido, minimo: sumaFact() + cargos, compras: l };
  };

  // Un pago cubre cargos y luego capital facturado (más viejo primero). Devuelve lo que sobra.
  const cubrir = (valor) => {
    let v = valor;
    const x = Math.min(v, cargos); cargos -= x; v -= x;
    for (const c of lista) { const y = Math.min(v, c.fact); c.fact -= y; v -= y; }
    return v;
  };
  const adelantar = (valor) => { let v = valor; for (const c of lista) { const y = Math.min(v, c.restante); c.restante -= y; v -= y; } return v; };
  const aplicarPago = (valor) => {
    let v = cubrir(valor);
    abonado += v;
    const x = Math.min(v, diferido); diferido -= x; v -= x;
    favor += v;
    // Pagó justo el total del extracto, o todo lo que debe: esas compras quedan saldadas y no se vuelven a cobrar.
    if (favor === sumaRestante(yaFacturadas()) || favor >= sumaRestante()) favor = adelantar(favor);
  };

  for (const ev of eventos) {
    if (ev.c) { lista.push({ id: ev.c.id, valor: ev.c.valor, cuotas: ev.c.cuotas, formaPago: ev.c.formaPago, avance: ev.c.avance, saldoFecha: ev.c.saldoFecha, restante: ev.c.valor, cuotasFact: 0, fact: 0 }); enPeriodo = true; continue; }
    if (ev.p) { aplicarPago(ev.p.valor); continue; }

    // ----- corte -----
    const proy = ev.f > hoy;
    if (proy) tomarFoto();
    const usado = enPeriodo || debe() > 0;
    const vencidoAnterior = sumaFact() + cargos;
    // X14: lo que ya debías trae adentro lo cobrado hasta el día en que se anotó (saldoFecha): esos cortes no le suman nada.
    const incluido = (c) => c.saldoFecha >= ev.f;
    const man = usado && !lista.some(incluido) ? manejo : 0;
    // Interés sobre lo que de verdad se debe: el saldo a favor ya lo bajó.
    const base = netas();
    // Lo facturado que ya venció sin pagarse también cobra interés, aunque fuera a 1 cuota. Nada si se pagó a tiempo.
    const vencido = limitePrevio !== null && limitePrevio < ev.f && limitePrevio < hoy;
    const plan = lista.map((c, i) => {
      if (c.restante <= 0) return { c, cap: 0, interes: vencido && tasa > 0 && !incluido(c) ? Math.round((c.fact * tasa) / 100) : 0 };
      const interes = (c.cuotas > 1 || c.formaPago === 'minimo' || c.avance) && tasa > 0 ? Math.round(((base[i].restante + c.fact) * tasa) / 100) : 0;
      const cap = cuotaCapital(c);
      return incluido(c) ? { c, cap: Math.min(cap + interes + manejo, c.restante), interes: 0 } : { c, cap, interes }; // el mínimo sí los pide
    });
    const intereses = plan.reduce((s, x) => s + x.interes, 0);
    // Pagó más que el total del extracto anterior: esas compras se saldan antes de cubrir las nuevas, salvo que la plata alcance para todo lo de este corte.
    const viejas = sumaRestante(yaFacturadas());
    const factura = diferido + intereses + man + plan.reduce((s, x) => s + x.cap, 0);
    if (viejas > 0 && favor >= viejas && !(favor >= factura && factura > viejas)) {
      for (const x of plan) if (x.c.cuotasFact > 0) { x.c.restante = 0; x.cap = 0; }
      favor -= viejas;
    }
    let capital = 0;
    const detalle = [];
    for (const { c, cap, interes } of plan) {
      if (cap <= 0) continue;
      c.restante -= cap; c.fact += cap; c.cuotasFact += 1;
      capital += cap;
      detalle.push({ compraId: c.id, cuotaN: c.cuotasFact, capital: cap, interes });
    }
    cargos += diferido + intereses + man; diferido = 0;
    favor = adelantar(cubrir(favor));
    let ajuste = 0, estimado = true;
    const aj = ajustes.get(ev.f);
    if (aj) {
      ajuste = aj.pagoTotal - (aj.pagoTotal > 0 ? debe() : Math.max(0, debe()));
      if (ajuste > 0) { cargos += ajuste; favor = cubrir(favor); } else if (ajuste < 0) adelantar(cubrir(-ajuste));
      estimado = false;
      // Lo facturado queda igual al mínimo del banco: así pagarlo no deja nada atrasado.
      let mas = Math.min(aj.pagoMinimo, aj.pagoTotal) - sumaFact() - cargos;
      for (const c of lista) {
        const y = mas > 0 ? Math.min(mas, c.restante) : -Math.min(-mas, c.fact);
        c.restante -= y; c.fact += y; mas -= y;
      }
      if (mas < 0) { diferido = -mas; cargos -= diferido; }
    }
    extractos.push({
      fechaCorte: ev.f, fechaLimite: fechaLimite(tarjeta, ev.f), capital, intereses, manejo: man, ajuste: lista.some(incluido) ? 0 : ajuste, // corregir lo que ya debías no es un cargo nuevo
      vencidoAnterior, pagoMinimo: sumaFact() + cargos, pagoTotal: Math.max(0, debe()), abonado, pagado: 0, estado: 'pendiente', estimado, proyectado: proy, detalle,
    });
    enPeriodo = false; abonado = favor;
    limitePrevio = fechaLimite(tarjeta, ev.f);
  }
  tomarFoto();

  // Cuenta lo pagado desde el día del corte hasta el del siguiente: un pago tardío también cubre el extracto. Lo pagado antes ya viene restado.
  for (const [i, x] of extractos.entries()) {
    if (x.proyectado) { x.minimoPropio = Math.max(0, x.pagoMinimo - x.vencidoAnterior); continue; } // lo atrasado ya se cuenta en el anterior
    const sig = extractos[i + 1]?.fechaCorte || hoy;
    const tope = x.fechaLimite > sig ? x.fechaLimite : sig; // si cambió los días, el corte nuevo puede salir antes de esta fecha límite
    x.pagado = pagos.filter((p) => p.fecha >= x.fechaCorte && p.fecha <= tope).reduce((s, p) => s + p.valor, 0);
    x.estado = x.pagado >= x.pagoTotal ? 'pagado-total'
      : x.pagado >= x.pagoMinimo ? 'pagado-minimo'
      : hoy > x.fechaLimite ? 'vencido' : 'pendiente';
  }

  // Costo de pagar solo el mínimo: intereses de lo que aún se debe (restante + facturado); el mínimo paga lo facturado.
  let costoSoloMinimo = 0;
  if (tasa > 0) {
    const sim = foto.compras.map((c) => ({ ...c }));
    for (let i = 0; i < 80; i++) {
      const vivas = sim.filter((c) => c.restante + c.fact > 0);
      if (!vivas.length) break;
      for (const c of vivas) {
        if (c.cuotas > 1 || c.formaPago === 'minimo' || c.avance) costoSoloMinimo += Math.round(((c.restante + c.fact) * tasa) / 100);
        c.fact = 0;
        if (c.restante > 0) {
          const cap = cuotaCapital(c);
          c.restante -= cap; c.cuotasFact += 1;
        }
      }
    }
  }

  const reales = extractos.filter((x) => !x.proyectado);
  const ultimo = reales.length ? reales[reales.length - 1] : null;
  // Si cambió los días de la tarjeta, al salir un corte el extracto anterior puede no haber vencido: mientras falte, manda su fecha.
  const previo = reales[reales.length - 2];
  if (previo && previo.fechaLimite >= hoy && previo.fechaLimite < ultimo.fechaLimite && ultimo.vencidoAnterior > ultimo.pagado) ultimo.fechaLimite = previo.fechaLimite;
  const saldo = foto.capital + foto.cargos;
  return {
    hoy, desde, saldo, aFavor: foto.aFavor, capitalPendiente: foto.capital, cargosPendientes: foto.cargos,
    compras: foto.compras, // lo que falta de cada compra: restante + fact
    cupoDisponible: Math.max(0, tarjeta.cupo - saldo),
    extractos, ultimo, proximoCorte,
    pendienteMinimo: foto.minimo,
    costoSoloMinimo,
    // V1: solo la proyección larga (la de Pagar, Inicio y Agenda) muestra «mínimo cubierto».
    proyeccionLarga: !!proyectarHasta && proyectarHasta >= sumarDias(hoy, HORIZONTE_DIAS),
  };
}

// Intereses que cuesta una compra a cuotas, ella sola, pagando cada extracto a tiempo.
// Usa el mismo estadoTarjeta (misma fórmula y redondeo): se proyecta un corte a la vez y se paga ese extracto.
export function interesCompraCuotas({ valor, cuotas, tarjeta, avance = false }) {
  const n = Number(cuotas);
  if (!(valor > 0) || !(n > 1 || avance) || !(tarjeta?.tasaMensual > 0)) return 0;
  const f0 = '2026-01-01'; // la fecha no cambia el resultado: solo el ciclo de cortes
  const compras = [{ id: 'sim', tarjetaId: tarjeta.id, valor, cuotas: n, avance, fecha: f0, deleted: false }];
  const pagos = [];
  const t = { ...tarjeta, cuotaManejo: 0 };
  let corte = corteDeCompra(t, f0);
  let total = 0;
  for (let k = 0; k < n; k++) {
    const x = estadoTarjeta(t, compras, pagos, [], corte).extractos[k];
    if (!x) break;
    total += x.intereses;
    pagos.push({ id: `p${k}`, tarjetaId: tarjeta.id, valor: x.pagoMinimo, fecha: sumarDias(corte, 1), deleted: false });
    corte = siguienteCorte(t, corte);
  }
  return total;
}

// Lo que se pide pagar, en orden de fecha: el extracto pendiente y los que vienen. La única fuente de Agenda, Inicio, Deudas y la ficha.
// `todo`: la persona paga todo cada mes; se pide el total, y cada extracto solo lo que no pidió el anterior.
// Para ver los que vienen, `est` debe calcularse con proyectarHasta.
export function pagosPedidos(est, todo = false) {
  if (!(est?.saldo > 0)) return []; // X24: sin saldo no hay nada que pagar
  const out = [];
  let pedido = 0;
  const pedir = (x, minimo, total, anteriores = 0) => {
    // X22: el estimado trae los cargos del próximo corte, pero nunca se pide más de lo que se debe hoy.
    const tope = Math.min(total, est.saldo);
    const valor = todo ? tope - pedido : Math.min(minimo, est.saldo);
    if (valor <= 0) return;
    pedido += valor;
    out.push({ valor, minimo: Math.min(minimo, est.saldo), total: todo ? tope : total, fechaLimite: x.fechaLimite, fechaCorte: x.fechaCorte, estimado: x.proyectado, anteriores });
  };
  const u = est.ultimo;
  // Con el mínimo ya pagado, quien paga todo todavía tiene hasta la fecha límite para completar el total.
  if (u && (est.pendienteMinimo > 0 || (todo && u.fechaLimite >= est.hoy))) pedir(u, est.pendienteMinimo, Math.max(0, u.pagoTotal - u.pagado), anteriorSinPagar(u, est));
  for (const x of est.extractos) if (x.proyectado) pedir(x, x.minimoPropio, x.pagoTotal);
  return out;
}

// Lo atrasado de una tarjeta y desde cuándo: la fecha límite del extracto más viejo que sigue sin cubrirse.
export function atrasoTarjeta(est, todo = false) {
  const u = est?.ultimo;
  const actual = est?.pendienteMinimo > 0 && pagosPedidos(est, todo)[0]; // mínimo cubierto = no hay atraso
  if (!actual) return null;
  // Un extracto anterior que todavía no vence no es atraso.
  const sinVencer = est.extractos.filter((x) => !x.proyectado && x !== u && x.fechaLimite >= est.hoy).reduce((s, x) => s + x.pagoMinimo - x.vencidoAnterior, 0);
  const valor = u.fechaLimite < est.hoy ? actual.valor : Math.min(actual.valor, Math.max(0, anteriorSinPagar(u, est) - sinVencer));
  const vencidos = est.extractos.filter((x) => !x.proyectado && x.fechaLimite < est.hoy);
  if (!(valor > 0) || !vencidos.length) return null;
  // Los pagos cubren primero lo viejo: se cuenta hacia atrás cuántos extractos hacen lo que falta.
  let falta = u.fechaLimite < est.hoy ? est.pendienteMinimo : valor;
  let i = vencidos.length;
  do { i -= 1; falta -= vencidos[i].pagoMinimo - vencidos[i].vencidoAnterior; } while (falta > 0 && i > 0);
  return { valor, fechaLimite: vencidos[i].fechaLimite, fechaCorte: vencidos[i].fechaCorte };
}

// pagosPedidos con lo atrasado aparte y en su fecha vencida. La suma no cambia.
function pedidosConAtraso(est, todo) {
  const pedidos = pagosPedidos(est, todo);
  const a = atrasoTarjeta(est, todo);
  if (!a) return pedidos;
  const [actual, ...siguen] = pedidos;
  const resto = actual.valor - a.valor;
  return [{ ...actual, ...a, total: a.valor, minimo: a.valor, anteriores: 0, atraso: true },
    ...(resto > 0 ? [{ ...actual, valor: resto, minimo: resto, anteriores: 0, masAtraso: a.valor }] : []), ...siguen];
}

// El «próximo pago mínimo» de la hoja de pago, el detalle, el plan y los avisos.
// V1: si lo abonado ya cubre el mínimo del extracto que viene, dice «cubierto»; con saltarCubierto pasa al siguiente.
export function proximoPagoMinimo(est, { saltarCubierto = false } = {}) {
  const p0 = est?.saldo > 0 && !(est.pendienteMinimo > 0) && est.extractos.find((x) => x.proyectado);
  if (!saltarCubierto && est?.proyeccionLarga && p0 && p0.minimoPropio === 0 && p0.abonado > 0) {
    return { valor: 0, fechaLimite: p0.fechaLimite, fechaCorte: p0.fechaCorte, estimado: true, anteriores: 0, cubierto: true, pagado: p0.abonado };
  }
  const p = pagosPedidos(est)[0];
  return p ? { valor: p.valor, fechaLimite: p.fechaLimite, fechaCorte: p.fechaCorte, estimado: p.estimado, anteriores: p.anteriores, cubierto: false }
    : { valor: 0, fechaLimite: null, fechaCorte: null, estimado: false, anteriores: 0, cubierto: false };
}

// V6: cuota de una compra a cuotas con la misma fórmula del motor (capital fijo, cuota que baja cada mes).
export function cuotaCompra({ valor, cuotas, tarjeta }) {
  const n = Number(cuotas);
  const tasa = tarjeta?.tasaMensual || 0;
  const primera = Math.round(valor / n) + (tasa > 0 && n > 1 ? Math.round((valor * tasa) / 100) : 0);
  const promedio = Math.round((valor + interesCompraCuotas({ valor, cuotas: n, tarjeta })) / n);
  return { primera, promedio };
}

export function textoPagoMinimo(m) {
  return `Pago mínimo ${formatoPesos(m.valor)}${m.anteriores > 0 ? ` · incluye ${formatoPesos(m.anteriores)} de extractos anteriores` : ''}${m.estimado ? ' (estimado)' : ''}`;
}

// ---------- conexión con el resto de la app ----------
const tarjetasActivas = (datos) => vivos(datos.tarjetas).filter((t) => !t.archivada);
const estadoDe = (datos, t, hoy, opciones) =>
  estadoTarjeta(t, datos.comprasTarjeta, datos.pagosTarjeta, datos.ajustesExtracto, hoy, opciones);

// X22: ¿esta persona paga todo cada mes? Manda lo que dijo en la tarjeta (pagaTotal); en las viejas, lo que dijo en la compra inicial.
export const pagaTodo = (datos, t) => t.pagaTotal ?? vivos(datos.comprasTarjeta).some((c) => c.tarjetaId === t.id && c.saldoInicial && c.formaPago === 'total');

// X17: el movimiento de inventario de una compra de mercancía. null si ya no existe o apunta a otra compra: entonces es una compra normal.
export const movimientoDeCompra = (datos, c) => (c?.movInventarioId && vivos(datos.movInventario).find((m) => m.id === c.movInventarioId && m.compraTarjetaId === c.id)) || null;

// Cuenta de la que se paga: la del último pago de deuda o tarjeta, si no la última usada, con respaldo a efectivo o la primera viva.
// Con `valor`, si esa no alcanza se propone otra que sí.
export function cuentaDePago(datos, valor) {
  const vivas = (datos.cuentas || []).filter((c) => c && !c.deleted && !c.archivada);
  // Primero la del último pago a una deuda o tarjeta; el tinto de la mañana no cambia de dónde se pagan las cuotas.
  const ult = [...vivos(datos.pagosDeuda), ...vivos(datos.pagosTarjeta)].filter((x) => x.cuentaId && vivas.some((c) => c.id === x.cuentaId))
    .sort((a, b) => String(b.createdAt || b.fecha || '').localeCompare(String(a.createdAt || a.fecha || '')))[0];
  const id = cuentaQueAlcance(datos, ult?.cuentaId || anotar.cuentaReciente?.(datos, 'sale') || (vivas.find((c) => c.tipo === 'efectivo') || vivas[0])?.id || '', valor);
  return { id, nombre: vivas.find((c) => c.id === id)?.nombre || '' };
}

export function fechasTarjetas(datos, { desde = null, hasta, hoy }) {
  const dentro = (f) => f <= hasta && (desde === null || f >= desde);
  const items = [];
  for (const t of tarjetasActivas(datos)) {
    const est = estadoDe(datos, t, hoy, { proyectarHasta: sumarDias(hoy, HORIZONTE_DIAS) });
    const base = { modulo: 'tarjetas', tipo: 'pago', titulo: `Pagar tarjeta: ${t.nombre}`, ruta: `tarjeta?id=${t.id}`, enCalendario: true, marca: null };
    const pagar = (monto) => [{ clave: 'pagar', texto: `Pagar ${formatoPesos(monto)}`, variante: 'primario' }];
    for (const p of pedidosConAtraso(est, pagaTodo(datos, t))) {
      if (!dentro(p.fechaLimite)) continue;
      const cuenta = cuentaDePago(datos, Math.min(p.valor, est.saldo)); // el mismo valor que paga el botón
      items.push({ ...base, cuentaTexto: cuenta.nombre ? `de ${cuenta.nombre}` : undefined, clave: `tarjeta:${t.id}:${p.fechaCorte}`, fecha: p.fechaLimite, detalle: p.atraso ? 'Atrasada' : `Pago total ${formatoPesos(p.total)}${p.anteriores > 0 ? ` · incluye ${formatoPesos(p.anteriores)} de extractos anteriores` : ''}${p.masAtraso ? ` · y ${formatoPesos(p.masAtraso)} atrasados` : ''}`, monto: p.valor, acciones: pagar(p.valor), vencido: p.fechaLimite < hoy, extra: { tarjetaId: t.id, fechaCorte: p.fechaCorte, anteriores: p.anteriores, atraso: !!p.atraso } });
    }
  }
  return items.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.titulo.localeCompare(b.titulo, 'es'));
}

// Próximo pago de cada tarjeta con saldo, sin límite de ventana: el extracto pendiente más viejo o el próximo que cortará.
export function proximoPagoTarjetas(datos, hoy) {
  const out = [];
  for (const t of tarjetasActivas(datos)) {
    const est = estadoDe(datos, t, hoy, { proyectarHasta: sumarDias(hoy, HORIZONTE_DIAS) });
    const todo = pagaTodo(datos, t);
    const m = proximoPagoMinimo(est);
    if (m.cubierto && !todo) { out.push({ tarjetaId: t.id, nombre: t.nombre, fecha: m.fechaLimite, minimo: 0, total: est.saldo, pagaTotal: false, estimado: true, cubierto: true, pagado: m.pagado }); continue; }
    const [p] = pagosPedidos(est, todo);
    if (!p) continue;
    const item = { tarjetaId: t.id, nombre: t.nombre, fecha: p.fechaLimite, minimo: p.minimo, total: todo ? p.valor : p.total, pagaTotal: todo, estimado: p.estimado, cubierto: false };
    // Atrasada: la fecha es la vencida; `minimo` sigue siendo todo lo que se pide hoy (lo atrasado y lo de este mes).
    const [a, sigue] = pedidosConAtraso(est, todo);
    if (a.atraso) Object.assign(item, { fecha: a.fechaLimite, atrasado: a.valor, despues: sigue ? { valor: sigue.valor, fecha: sigue.fechaLimite } : null });
    out.push(item);
  }
  return out.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.nombre.localeCompare(b.nombre, 'es'));
}

// «Visa · paga antes del 10 ene · mínimo $350.667» o «Visa · Ya pagaste el mínimo del 20 ene».
export function textoProximoPago(t) {
  if (t.atrasado) return `${t.nombre} · Atrasada ${formatoPesos(t.atrasado)}${t.despues ? ` · y ${formatoPesos(t.despues.valor)} el ${formatoCorto(t.despues.fecha)}` : ''}`;
  if (t.cubierto) return `${t.nombre} · Ya pagaste el mínimo del ${formatoCorto(t.fecha)}`;
  if (t.pagaTotal && t.total > 0) return `${t.nombre} · paga antes del ${formatoCorto(t.fecha)} · paga el total ${formatoPesos(t.total)}${t.estimado ? ' (aprox.)' : ''}`;
  return `${t.nombre} · paga antes del ${formatoCorto(t.fecha)} · mínimo ${formatoPesos(t.minimo)}${t.estimado ? ' (aprox.)' : ''}`;
}

export function aportePatrimonio(datos, hoy) {
  // Archivada no es pagada: su saldo sigue siendo deuda.
  const valor = vivos(datos.tarjetas).reduce((s, t) => s + estadoDe(datos, t, hoy).saldo, 0);
  return { tienes: [], debes: [{ id: 'tarjetas', emoji: '💳', texto: 'Tarjetas de crédito', valor, ayuda: 'pago-total', ruta: 'deudas' }] };
}

// Compras: gasto en su fecha (la mercancía no: es inventario, X17). Intereses y manejo: gasto en la fecha de cada corte.
export function transaccionesTarjetas(datos, desde, hasta) {
  const out = [];
  for (const t of vivos(datos.tarjetas)) {
    for (const c of vivos(datos.comprasTarjeta)) {
      if (c.tarjetaId !== t.id || c.saldoInicial || c.avance || movimientoDeCompra(datos, c) || c.fecha < desde || c.fecha > hasta) continue;
      out.push({ fecha: c.fecha, tipo: 'gasto', valor: c.valor, categoriaId: c.categoriaId || 'cat-otros-gasto', negocioId: c.negocioId || 'neg-personal', origen: 'comprasTarjeta', ref: { col: 'comprasTarjeta', id: c.id }, texto: c.descripcion || `Compra con ${t.nombre}` });
    }
    const est = estadoDe(datos, t, hasta);
    for (const x of est.extractos) {
      if (x.proyectado || x.fechaCorte < desde || x.fechaCorte > hasta) continue;
      const cargo = Math.max(0, x.intereses + x.manejo + x.ajuste);
      if (cargo > 0) out.push({ fecha: x.fechaCorte, tipo: 'gasto', valor: cargo, categoriaId: 'cat-intereses-pagados', negocioId: 'neg-personal', origen: 'tarjetas', ref: { col: 'tarjetas', id: t.id }, texto: `Intereses y manejo · ${t.nombre}` });
    }
  }
  return out;
}

const cuando = (dias) => (dias <= 0 ? 'hoy' : dias === 1 ? 'mañana' : `en ${dias} días`);

export function alertasTarjetas(datos, hoy) {
  const out = [];
  for (const t of tarjetasActivas(datos)) {
    const est = estadoDe(datos, t, hoy);
    const u = est.ultimo;
    const minimo = proximoPagoMinimo(est);
    const atraso = atrasoTarjeta(est);
    if (atraso) {
      out.push({ id: `tarjeta-vencida-${t.id}`, tono: 'peligro', emoji: '⏰', texto: `Tu tarjeta ${t.nombre} está atrasada: ${formatoPesos(atraso.valor)}`, ruta: `tarjeta?id=${t.id}`, prioridad: 3 });
    } else if (u && est.pendienteMinimo > 0) {
      const dias = diasEntre(hoy, u.fechaLimite);
      if (dias >= 0 && dias <= 3) {
        out.push({ id: `tarjeta-vence-${t.id}`, tono: 'peligro', emoji: '💳', texto: `Tu tarjeta ${t.nombre} vence ${cuando(dias)}: pago mínimo ${formatoPesos(minimo.valor)}`, ruta: `tarjeta?id=${t.id}`, prioridad: 3 });
      }
    }
    if (est.costoSoloMinimo > 0) {
      out.push({ id: `tarjeta-minimo-${t.id}`, tono: 'info', emoji: '🧮', texto: `Pagando solo el mínimo de ${t.nombre}, los intereses llegan a ${formatoPesos(est.costoSoloMinimo)}`, ruta: `tarjeta?id=${t.id}`, prioridad: 2 });
    }
  }
  return out;
}
