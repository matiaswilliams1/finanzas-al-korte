// Finanzas al Korte — archivos .ics: recordatorio diario y recordatorios de pagos/cobros (puro).
// Bogotá = UTC−5 fijo (sin horario de verano).
import { formatoPesos } from './dinero.js';
import { sumarDias } from './fechas.js';
const dos = (n) => String(n).padStart(2, '0');

// `horas`: 'HH:MM' o lista. La primera es la principal (conserva el UID de siempre); las demás son avisos extra.
export function generarICS(horas, hoyF) {
  const lista = [...new Set((Array.isArray(horas) ? horas : [horas]).filter(Boolean))];
  const f = /^(\d{4})-(\d{2})-(\d{2})$/.exec(hoyF || '');
  if (!lista.length || !f) throw new Error('Hora o fecha inválida para el recordatorio');
  const eventos = lista.flatMap((hora, i) => {
    const h = /^(\d{2}):(\d{2})$/.exec(hora);
    if (!h || Number(h[1]) > 23 || Number(h[2]) > 59) throw new Error('Hora o fecha inválida para el recordatorio');
    const u = new Date(Date.UTC(Number(f[1]), Number(f[2]) - 1, Number(f[3]), Number(h[1]) + 5, Number(h[2])));
    const inicio = `${u.getUTCFullYear()}${dos(u.getUTCMonth() + 1)}${dos(u.getUTCDate())}T${dos(u.getUTCHours())}${dos(u.getUTCMinutes())}00Z`;
    return [
      'BEGIN:VEVENT',
      i === 0 ? 'UID:finanzas-al-korte-recordatorio@finanzas-al-korte' : `UID:finanzas-al-korte-recordatorio-${h[1]}${h[2]}@finanzas-al-korte`,
      `DTSTAMP:${inicio}`,
      `DTSTART:${inicio}`,
      'DURATION:PT5M',
      'RRULE:FREQ=DAILY',
      'SUMMARY:Finanzas al Korte: ¿ya registraste lo de hoy?',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'DESCRIPTION:Finanzas al Korte: ¿ya registraste lo de hoy?',
      'TRIGGER:PT0M',
      'END:VALARM',
      'END:VEVENT',
    ];
  });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Finanzas al Korte//ES', 'CALSCALE:GREGORIAN', ...eventos, 'END:VCALENDAR', ''].join('\r\n');
}

/** Todas las horas de aviso del día, ordenadas: la principal más las extra. */
export function horasDeAviso(aj) {
  return [...new Set([aj?.horaRecordatorio, ...(Array.isArray(aj?.horasExtra) ? aj.horasExtra : [])].filter((x) => /^\d{2}:\d{2}$/.test(x || '')))].sort();
}

const esc = (t) => String(t ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const enc = new TextEncoder();

// Dobla a máximo 75 bytes UTF-8 por línea (sin partir caracteres); las siguientes empiezan con un espacio.
function doblar(linea) {
  const partes = [];
  let actual = '';
  let bytes = 0;
  for (const ch of linea) {
    const b = enc.encode(ch).length;
    const tope = partes.length ? 74 : 75; // la continuación gasta 1 byte en el espacio
    if (bytes + b > tope) { partes.push(actual); actual = ''; bytes = 0; }
    actual += ch; bytes += b;
  }
  partes.push(actual);
  return partes.map((p, i) => (i ? ' ' + p : p));
}

const sinGuiones = (f) => f.replace(/-/g, '');

// items: ItemFecha[] ({ clave, fecha, titulo, monto, detalle }). Eventos de día completo con alarma el día antes a `hora`.
export function generarRecordatoriosICS(items, { hora, hoy } = {}) {
  const h = /^(\d{2}):(\d{2})$/.exec(hora || '');
  const f = /^(\d{4})-(\d{2})-(\d{2})$/.exec(hoy || '');
  if (!h || !f || Number(h[1]) > 23 || Number(h[2]) > 59) throw new Error('Hora o fecha inválida para el recordatorio');
  const minutos = 1440 - (Number(h[1]) * 60 + Number(h[2]));
  const lineas = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Finanzas al Korte//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Finanzas al Korte pagos y cobros'];
  for (const it of items || []) {
    const resumen = `${it.titulo}${Number.isFinite(it.monto) ? ` · ${formatoPesos(it.monto)}` : ''}`;
    lineas.push(
      'BEGIN:VEVENT',
      `UID:finanzas-al-korte-${String(it.clave).replace(/[^A-Za-z0-9-]/g, '-')}@finanzas-al-korte`,
      `DTSTAMP:${sinGuiones(hoy)}T120000Z`,
      `DTSTART;VALUE=DATE:${sinGuiones(it.fecha)}`,
      `DTEND;VALUE=DATE:${sinGuiones(sumarDias(it.fecha, 1))}`,
      `SUMMARY:${esc(resumen)}`,
    );
    if (it.detalle) lineas.push(`DESCRIPTION:${esc(it.detalle)}`);
    lineas.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(resumen)}`, `TRIGGER:-PT${minutos}M`, 'END:VALARM', 'END:VEVENT');
  }
  lineas.push('END:VCALENDAR');
  return lineas.flatMap(doblar).join('\r\n') + '\r\n';
}
