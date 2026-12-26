// Un perfil por negocio: cada uno con sus cuentas, clientes, préstamos y productos aparte, en su propia base y su propio archivo de Google.
// El primero usa los nombres de siempre, así lo que ya estaba guardado no se mueve.
const intentar = (f) => { try { return f(); } catch { return null; } };
const anotados = () => intentar(() => JSON.parse(localStorage.getItem('finanzas-al-korte.negocios'))) || {};

// Se lee una sola vez al abrir: todo lo de esta sesión va a ese perfil, aunque en otra pestaña se cambie a otro.
export const ACTIVO = intentar(() => localStorage.getItem('finanzas-al-korte.negocio')) || '';
export const SUF = ACTIVO ? `.${ACTIVO}` : '';

export const esId = (id) => /^n[0-9a-f]{8}$/.test(id);
export const archivoDe = (id) => `finanzas-al-korte-datos${id ? `-${id}` : ''}.json`;
export const deArchivo = (nombre) => /^finanzas-al-korte-datos-(n[0-9a-f]{8})\.json$/.exec(nombre)?.[1] || null;

/** Los perfiles que conoce este aparato, el primero de cabeza. */
export function lista() {
  const a = anotados();
  return [{ id: '', nombre: a[''] || 'Korte' }, ...Object.entries(a).filter(([id]) => esId(id)).map(([id, nombre]) => ({ id, nombre }))];
}

export const nombreActivo = () => lista().find((p) => p.id === ACTIVO)?.nombre || 'Korte';
export const anotar = (id, nombre) => localStorage.setItem('finanzas-al-korte.negocios', JSON.stringify({ ...anotados(), [id]: nombre }));
export const elegir = (id) => localStorage.setItem('finanzas-al-korte.negocio', id);
// Cada negocio tiene su propia cuenta de Google: las llaves de cada uno llevan su marca; el primero usa las de siempre.
export const deNegocio = (llave, id = ACTIVO) => (id ? `${llave}.${id}` : llave);
export const modo = () => localStorage.getItem(deNegocio('finanzas-al-korte.modo'));
export const ponerModo = (m) => localStorage.setItem(deNegocio('finanzas-al-korte.modo'), m);

// Hasta la 5.4 la cuenta era una sola para todo el aparato: los negocios que ya estaban se quedan con ella (se mira una sola vez).
export function repartirCuenta() {
  if (localStorage.getItem('finanzas-al-korte.por-negocio')) return;
  for (const id of new Set([ACTIVO, ...lista().map((p) => p.id)])) for (const k of id ? ['modo', 'sesion'] : []) {
    const v = localStorage.getItem('finanzas-al-korte.' + k);
    if (v && !localStorage.getItem(deNegocio('finanzas-al-korte.' + k, id))) localStorage.setItem(deNegocio('finanzas-al-korte.' + k, id), v);
  }
  localStorage.setItem('finanzas-al-korte.por-negocio', '1');
}

/** Un negocio que está guardado en la cuenta del que está abierto: se anota aquí y se abre con esa misma cuenta. */
export function anotarConCuenta(id, nombre) {
  anotar(id, String(nombre).slice(0, 24));
  const sesion = localStorage.getItem(deNegocio('finanzas-al-korte.sesion'));
  if (!sesion) return;
  localStorage.setItem(deNegocio('finanzas-al-korte.sesion', id), sesion);
  localStorage.setItem(deNegocio('finanzas-al-korte.modo', id), 'google');
  const permiso = sessionStorage.getItem('finanzas-al-korte.token' + SUF); // el mismo de esta cuenta: en la página no pide otro toque
  if (permiso) sessionStorage.setItem(deNegocio('finanzas-al-korte.token', id), permiso);
}

/** Lo saca de la lista de este aparato. El primero no se puede. */
export function quitar(id) {
  if (!id) return;
  const a = anotados();
  delete a[id];
  localStorage.setItem('finanzas-al-korte.negocios', JSON.stringify(a));
  for (const k of ['modo', 'sesion', 'drive', 'ultimaSync', 'copia', 'antes']) localStorage.removeItem(deNegocio('finanzas-al-korte.' + k, id));
}

// Lo que en la 5.4 quedó esperando pasar a la cuenta todavía pasa al abrirse. Ya no se anota nada nuevo aquí.
const porPasar = () => intentar(() => JSON.parse(localStorage.getItem('finanzas-al-korte.pasar')));
export const tocaPasar = (cuenta) => { const p = porPasar(); return !!p && p.de === cuenta && p.ids.includes(ACTIVO); };
export const yaPaso = () => { const p = porPasar(); if (p) localStorage.setItem('finanzas-al-korte.pasar', JSON.stringify({ ...p, ids: p.ids.filter((id) => id !== ACTIVO) })); };

export const idNuevo = () => `n${[...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
