// Fechas de negocio ('AAAA-MM-DD', hora de Bogotá). Módulo puro.
export const ZONA = 'America/Bogota';
export const NOMBRES_DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const FMT_DIA = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' });
const FMT_HORA = new Intl.DateTimeFormat('en-GB', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

const aUTC = (f) => { const [y, m, d] = f.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const deUTC = (ms) => new Date(ms).toISOString().slice(0, 10);

export function hoy(ahora = new Date()) { return FMT_DIA.format(ahora); }
export function horaBogota(ahora = new Date()) { return FMT_HORA.format(ahora); }

export function esFechaValida(f) {
  if (typeof f !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(f)) return false;
  return deUTC(aUTC(f)) === f;
}

export function sumarDias(f, n) { return deUTC(aUTC(f) + n * 86400000); }

export function sumarMeses(f, n) {
  const [y, m, d] = f.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const ya = Math.floor(total / 12), ma = total % 12;
  const ultimo = new Date(Date.UTC(ya, ma + 1, 0)).getUTCDate();
  return deUTC(Date.UTC(ya, ma, Math.min(d, ultimo)));
}

export function diasEntre(a, b) { return Math.round((aUTC(b) - aUTC(a)) / 86400000); }
export function diaSemana(f) { return new Date(aUTC(f)).getUTCDay(); }
export function compararFechas(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

// Un solo formato corto: «12 nov», con año solo si es otro.
export function formatoFecha(f, ref = hoy()) { return f.slice(0, 4) === ref.slice(0, 4) ? formatoCorto(f) : `${formatoCorto(f)} ${f.slice(0, 4)}`; }
export function formatoCorto(f) { const [, m, d] = f.split('-'); return `${Number(d)} ${MESES_CORTOS[Number(m) - 1]}`; }

export function formatoRelativo(f, hoyF) {
  const d = diasEntre(hoyF, f);
  if (d === 0) return 'hoy';
  if (d === 1) return 'mañana';
  if (d === -1) return 'ayer';
  if (d >= 2 && d <= 6) return `en ${d} días`;
  if (d <= -2 && d >= -6) return `hace ${-d} días`;
  return formatoFecha(f, hoyF);
}
