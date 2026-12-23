// Comparar nombres sin tildes, emojis ni mayúsculas. PURO y SIN IMPORTS.
const RE_EMOJI = /[\p{Extended_Pictographic}\uFE0F\u200D\u20E3]/gu;
const sinEmojis = (s) => String(s).replace(RE_EMOJI, '');
const quitarTildes = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function normalizarNombre(s) { return quitarTildes(sinEmojis(s)).toLowerCase().replace(/\s+/g, ' ').trim(); }
