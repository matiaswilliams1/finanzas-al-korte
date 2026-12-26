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
// Al entrar con Google, los otros negocios de este aparato también pasan a esa cuenta: cada uno la primera vez que se abre.
// Los que quedaron esperando a otra cuenta no se le pasan a esta.
const porPasar = () => intentar(() => JSON.parse(localStorage.getItem('finanzas-al-korte.pasar')));
export function anotarPorPasar(cuenta) {
  const antes = porPasar(), ajenos = antes && antes.de !== cuenta ? antes.ids : [];
  localStorage.setItem('finanzas-al-korte.pasar', JSON.stringify({ de: cuenta, ids: lista().map((p) => p.id).filter((id) => id !== ACTIVO && !ajenos.includes(id)) }));
}
export const tocaPasar = (cuenta) => { const p = porPasar(); return !!p && p.de === cuenta && p.ids.includes(ACTIVO); };
export const yaPaso = () => { const p = porPasar(); if (p) localStorage.setItem('finanzas-al-korte.pasar', JSON.stringify({ ...p, ids: p.ids.filter((id) => id !== ACTIVO) })); };

export const idNuevo = () => `n${[...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
