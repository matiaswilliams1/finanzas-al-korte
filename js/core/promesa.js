// «Quedó de pagar el viernes»: solo una nota con fecha. No cambia cuotas, saldo, atraso ni recargo. Módulo puro.
import { estadoPrestamo } from './prestamos.js';
import { sumarDias, diasEntre, diaSemana, formatoCorto } from './fechas.js';

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** { fecha, estado: 'espera'|'hoy'|'incumplida' } o null. La cumple cualquier pago anotado después. */
export function promesaVigente(prestamo, pagos, hoy) {
  const pr = prestamo?.promesa;
  if (!pr?.fecha || (prestamo.estado && prestamo.estado !== 'activo')) return null;
  const cumplida = (pagos || []).some((x) => !x.deleted && x.prestamoId === prestamo.id && x.tipo === 'pago'
    && (x.createdAt && pr.en ? x.createdAt > pr.en : x.fecha > String(pr.en || '').slice(0, 10)));
  if (cumplida) return null;
  return { fecha: pr.fecha, estado: pr.fecha > hoy ? 'espera' : pr.fecha === hoy ? 'hoy' : 'incumplida' };
}

export function cuandoPromesa(fecha, hoy) {
  const n = diasEntre(hoy, fecha);
  return n === 0 ? 'hoy' : n === 1 ? 'mañana' : n === -1 ? 'ayer' : Math.abs(n) <= 6 ? `el ${DIAS[diaSemana(fecha)]}` : `el ${formatoCorto(fecha)}`;
}

export function textoPromesa(promesa, hoy) {
  if (!promesa) return '';
  return `Quedó de pagar ${cuandoPromesa(promesa.fecha, hoy)}${promesa.estado === 'incumplida' ? ' y no pagó' : ''}`;
}

/** Botones de la hoja: el viernes, el sábado y el lunes son los que siguen (nunca hoy). */
export function opcionesPromesa(hoy) {
  const proximo = (dia) => sumarDias(hoy, ((dia - diaSemana(hoy) + 6) % 7) + 1);
  return [{ texto: 'Mañana', fecha: sumarDias(hoy, 1) }, { texto: 'Viernes', fecha: proximo(5) }, { texto: 'Sábado', fecha: proximo(6) }, { texto: 'El lunes', fecha: proximo(1) }];
}

/** Préstamos y fiados con promesa a futuro y saldo: los del pliegue «Quedaron de pagar», el más próximo primero. */
export function quedaronDePagar(datos, hoy) {
  const out = [];
  for (const p of datos.prestamos || []) {
    if (p.deleted) continue;
    const promesa = promesaVigente(p, datos.pagos, hoy);
    if (promesa?.estado !== 'espera') continue;
    const est = estadoPrestamo(p, datos.pagos || [], hoy);
    if (!est.cerrado && est.saldo > 0) out.push({ prestamo: p, promesa, est });
  }
  return out.sort((a, b) => a.promesa.fecha.localeCompare(b.promesa.fecha));
}
