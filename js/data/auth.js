// Google Identity Services (token en el navegador). Permiso único: drive.file.
import { GOOGLE_CLIENT_ID } from '../../config.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
let cliente = null;
let actual = null; // { valor, expira }

export function disponible() {
  return GOOGLE_CLIENT_ID !== '';
}

let cargando = null;
function cargarGIS() {
  if (globalThis.google?.accounts?.oauth2) return Promise.resolve();
  return cargando ??= new Promise((ok, mal) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => ok();
    s.onerror = () => { cargando = null; mal(sinRed()); };
    document.head.appendChild(s);
  });
}

/** Antes del toque: si lo de Google se demora en cargar, el iPhone ya no deja abrir su ventana. */
export function preparar() {
  if (disponible() && globalThis.navigator?.onLine !== false) cargarGIS().catch(() => {});
}

// Lo que se le dice a la persona según lo que responda Google.
const QUEJAS = {
  popup_failed_to_open: 'El navegador frenó la ventana de Google. Toca otra vez',
  popup_closed: 'Se cerró la ventana de Google antes de terminar. Toca otra vez',
  timeout: 'Google no respondió. Toca otra vez',
  access_denied: 'Google no recibió tu permiso. Toca otra vez y acéptalo',
  sin_permiso: 'Faltó marcar la casilla de Google Drive. Toca otra vez y márcala',
};
const queja = (tipo) => Object.assign(new Error(QUEJAS[tipo] || 'No se completó la entrada con Google. Toca otra vez'), { tipo });
const sinRed = () => Object.assign(new Error('No hay conexión con Google. Revisa el internet y toca otra vez'), { status: 0 });

// Pide un token. Se resuelve con la respuesta o se rechaza con Error (.tipo = tipo de error de Google; .message ya es para la persona).
async function pedirToken(prompt) {
  await cargarGIS();
  return new Promise((ok, mal) => {
    const limite = setTimeout(() => mal(queja('timeout')), 180000);
    cliente = google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPE,
      include_granted_scopes: false, // solo Drive
      ...(sesionGuardada()?.email ? { login_hint: sesionGuardada().email } : {}),
      callback: (r) => {
        clearTimeout(limite);
        if (r.error) return mal(queja(r.error));
        if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return mal(queja('sin_permiso'));
        ok(r);
      },
      error_callback: (e) => { clearTimeout(limite); mal(queja(e?.type || 'error')); },
    });
    cliente.requestAccessToken({ prompt });
  });
}

// sessionStorage: el token sobrevive a la recarga tras entrar (si no, se perdía y pedía «Toca para conectar»)
// y se borra al cerrar la pestaña o la app. Vence en 1 hora de todos modos.
// `de`: el correo al que pertenece. Si en otra pestaña se entra con otra cuenta, este permiso ya no sirve: llevaría los datos de una al Drive de la otra.
function guardarToken(r, de) {
  actual = { valor: r.access_token, expira: Date.now() + (Number(r.expires_in) || 3600) * 1000, scope: String(r.scope || ''), de };
  try { sessionStorage.setItem('finanzas-al-korte.token', JSON.stringify(actual)); } catch { /* sin almacenamiento: queda solo en memoria */ }
  return actual.valor;
}

export function token() {
  if (!actual) { try { actual = JSON.parse(sessionStorage.getItem('finanzas-al-korte.token')); } catch { actual = null; } }
  return actual && actual.expira - Date.now() > 60000 && actual.de === sesionGuardada()?.email ? actual.valor : null;
}

// Llamar SOLO desde un toque del usuario: la ventana de Google la bloquean los navegadores si no.
// Va con la cuenta de esta sesión (login_hint) y sin volver a preguntar cuál; `elegir`: la última vez salió otra.
export async function renovar({ elegir = false } = {}) {
  const esperado = sesionGuardada()?.email; // antes de abrir la ventana: mientras tanto, en otra pestaña pueden entrar con otra cuenta
  const r = await pedirToken(elegir ? 'select_account' : '');
  // Si eligió otra cuenta de Google, no se usa: subiría los datos de esta sesión al Drive de un tercero.
  if (esperado) {
    let correo = '';
    try {
      const u = await fetch('https://www.googleapis.com/drive/v3/about?fields=user', { headers: { Authorization: 'Bearer ' + r.access_token } });
      correo = u.ok ? String((await u.json()).user?.emailAddress || '').toLowerCase() : '';
    } catch { throw sinRed(); }
    if (correo !== esperado) throw Object.assign(new Error('Elegiste otra cuenta de Google'), { tipo: 'otra_cuenta' });
  }
  return guardarToken(r, esperado);
}

export function sesionGuardada() {
  try { return JSON.parse(localStorage.getItem('finanzas-al-korte.sesion')); } catch { return null; }
}

// Llamar SOLO desde un toque del usuario (los navegadores bloquean la ventana si no).
export async function iniciarSesion() {
  const permiso = await pedirToken('select_account');
  let r;
  try {
    r = await fetch('https://www.googleapis.com/drive/v3/about?fields=user', { headers: { Authorization: 'Bearer ' + permiso.access_token } });
  } catch { throw sinRed(); }
  if (!r.ok) throw Object.assign(new Error('Google no dejó leer tu cuenta'), { status: r.status });
  const u = (await r.json()).user || {};
  const sesion = { email: String(u.emailAddress || '').toLowerCase(), nombre: u.displayName || u.emailAddress || '' };
  if (!sesion.email) throw new Error('No se pudo saber tu correo de Google');
  if (sesionGuardada()?.email !== sesion.email) localStorage.removeItem('finanzas-al-korte.drive');
  localStorage.setItem('finanzas-al-korte.sesion', JSON.stringify(sesion));
  guardarToken(permiso, sesion.email);
  return sesion;
}

/** Google dijo que este token ya no sirve: el próximo toque pide otro. */
export function olvidarToken() {
  actual = null;
  try { sessionStorage.removeItem('finanzas-al-korte.token'); } catch { /* nada que borrar */ }
}

// No se revoca el permiso en Google: es por identificador, y otras apps del mismo dueño lo comparten. El token se olvida y vence solo.
export function cerrarSesion() {
  olvidarToken();
  localStorage.removeItem('finanzas-al-korte.ultimaSync'); // era de esta cuenta, no de la próxima
  localStorage.removeItem('finanzas-al-korte.sesion');
  localStorage.removeItem('finanzas-al-korte.modo');
  localStorage.removeItem('finanzas-al-korte.drive');
}
