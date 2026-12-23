// Google Identity Services (token en el navegador). Permiso único: drive.file.
import { GOOGLE_CLIENT_ID } from '../../config.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
let cliente = null;
let actual = null; // { valor, expira }

export function disponible() {
  return GOOGLE_CLIENT_ID !== '';
}

function cargarGIS() {
  if (globalThis.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((ok, mal) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => ok();
    s.onerror = () => { const e = new Error('No se pudo cargar Google (¿sin internet?)'); e.status = 0; mal(e); };
    document.head.appendChild(s);
  });
}

// Pide un token. Se resuelve con la respuesta o se rechaza con Error (.tipo = tipo de error de Google).
async function pedirToken(prompt) {
  await cargarGIS();
  return new Promise((ok, mal) => {
    const limite = setTimeout(() => mal(Object.assign(new Error('Google no respondió'), { tipo: 'timeout' })), prompt === '' ? 15000 : 180000);
    cliente = google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPE,
      include_granted_scopes: false, // solo Drive
      ...(sesionGuardada()?.email ? { login_hint: sesionGuardada().email } : {}),
      callback: (r) => {
        clearTimeout(limite);
        if (r.error) return mal(Object.assign(new Error(r.error_description || r.error), { tipo: r.error }));
        if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return mal(Object.assign(new Error('Falta el permiso para guardar en tu Drive'), { tipo: 'sin_permiso' }));
        ok(r);
      },
      error_callback: (e) => { clearTimeout(limite); mal(Object.assign(new Error('No se completó el inicio con Google'), { tipo: e?.type || 'error' })); },
    });
    cliente.requestAccessToken({ prompt });
  });
}

// sessionStorage: el token sobrevive a la recarga tras entrar (si no, se perdía y pedía «Toca para conectar»)
// y se borra al cerrar la pestaña o la app. Vence en 1 hora de todos modos.
function guardarToken(r) {
  actual = { valor: r.access_token, expira: Date.now() + (Number(r.expires_in) || 3600) * 1000, scope: String(r.scope || '') };
  try { sessionStorage.setItem('finanzas-al-korte.token', JSON.stringify(actual)); } catch { /* sin almacenamiento: queda solo en memoria */ }
  return actual.valor;
}

export function token() {
  if (!actual) { try { actual = JSON.parse(sessionStorage.getItem('finanzas-al-korte.token')); } catch { actual = null; } }
  return actual && actual.expira - Date.now() > 60000 ? actual.valor : null;
}

// Llamar SOLO desde un toque del usuario: la ventana de Google la bloquean los navegadores si no.
export async function renovar({ interactivo = false } = {}) {
  let r;
  try {
    r = await pedirToken(interactivo ? 'select_account' : '');
  } catch (e) {
    if (interactivo && e.tipo !== 'popup_closed' && e.tipo !== 'timeout') throw e;
    return null;
  }
  // Si eligió otra cuenta de Google, no se usa: subiría los datos de esta sesión al Drive de un tercero.
  const esperado = sesionGuardada()?.email;
  if (esperado) {
    let correo = '';
    try {
      const u = await fetch('https://www.googleapis.com/drive/v3/about?fields=user', { headers: { Authorization: 'Bearer ' + r.access_token } });
      correo = u.ok ? String((await u.json()).user?.emailAddress || '').toLowerCase() : '';
    } catch { throw Object.assign(new Error('Sin conexión con Google'), { status: 0 }); }
    if (correo !== esperado) throw Object.assign(new Error('Elegiste otra cuenta de Google'), { tipo: 'otra_cuenta' });
  }
  return guardarToken(r);
}

export function sesionGuardada() {
  try { return JSON.parse(localStorage.getItem('finanzas-al-korte.sesion')); } catch { return null; }
}

// Llamar SOLO desde un toque del usuario (los navegadores bloquean la ventana si no).
export async function iniciarSesion() {
  const t = guardarToken(await pedirToken('select_account'));
  let r;
  try {
    r = await fetch('https://www.googleapis.com/drive/v3/about?fields=user', { headers: { Authorization: 'Bearer ' + t } });
  } catch { throw Object.assign(new Error('Sin conexión con Google'), { status: 0 }); }
  if (!r.ok) throw Object.assign(new Error('Google no dejó leer tu cuenta'), { status: r.status });
  const u = (await r.json()).user || {};
  const sesion = { email: String(u.emailAddress || '').toLowerCase(), nombre: u.displayName || u.emailAddress || '' };
  if (!sesion.email) throw new Error('No se pudo saber tu correo de Google');
  if (sesionGuardada()?.email !== sesion.email) localStorage.removeItem('finanzas-al-korte.drive');
  localStorage.setItem('finanzas-al-korte.sesion', JSON.stringify(sesion));
  return sesion;
}

// No se revoca el permiso en Google: es por identificador, y otras apps del mismo dueño lo comparten. El token se olvida y vence solo.
export function cerrarSesion() {
  actual = null;
  try { sessionStorage.removeItem('finanzas-al-korte.token'); } catch { /* nada que borrar */ }
  localStorage.removeItem('finanzas-al-korte.ultimaSync'); // era de esta cuenta, no de la próxima
  localStorage.removeItem('finanzas-al-korte.sesion');
  localStorage.removeItem('finanzas-al-korte.modo');
  localStorage.removeItem('finanzas-al-korte.drive');
}
