// Rutas por hash (#/nombre?clave=valor) y registro de pantallas.
const pantallas = new Map();
const oyentes = new Set();
let defActual = null;     // definición de la pantalla visible
let limpiarActual = null; // función que devolvió su render
let ficha = 0;            // invalida pintados viejos si llega uno nuevo
let rutaInicial = 'inicio';
let retrocediendo = false;
let pasos = 0;            // shortcut: cuenta navegaciones propias para saber si hay "atrás" dentro de la app; se desvía si el usuario usa el botón del navegador

export function registrarPantalla(nombre, def) {
  pantallas.set(nombre, { vivo: true, pestaña: null, atras: null, titulo: nombre, ...def });
}

// Extra de la pieza 4: la barra superior y la navegación se enteran de cada cambio de ruta.
export function alCambiarRuta(fn) { oyentes.add(fn); return () => oyentes.delete(fn); }

export function rutaActual() {
  const h = location.hash.replace(/^#\/?/, '');
  const i = h.indexOf('?');
  const nombre = i < 0 ? h : h.slice(0, i);
  const params = Object.fromEntries(new URLSearchParams(i < 0 ? '' : h.slice(i + 1)));
  return { nombre, params };
}

export function ir(nombre, params = {}) {
  const limpio = {};
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined) limpio[k] = v;
  const qs = new URLSearchParams(limpio).toString();
  const nuevo = `#/${nombre}${qs ? '?' + qs : ''}`;
  if (location.hash === nuevo) { pintar(true); return; }
  location.hash = nuevo;
}

export function atras() {
  if (pasos > 0) { retrocediendo = true; history.back(); return; }
  ir(defActual?.atras || 'inicio');
}

export function repintar() { if (defActual?.vivo) pintar(true); }

function tituloDe(def, params) {
  try { return typeof def.titulo === 'function' ? def.titulo(params) : def.titulo; } catch { return ''; }
}

function avisar(nombre, params, def) {
  const info = { nombre, params, def, titulo: tituloDe(def, params) };
  for (const f of oyentes) { try { f(info); } catch (e) { console.error('Error en oyente de ruta:', e?.message); } }
}

async function pintar(esRepintado = false) {
  const { nombre, params } = rutaActual();
  const def = pantallas.get(nombre);
  if (!def) {
    history.replaceState(null, '', `${location.pathname}${location.search}#/${rutaInicial}`);
    if (nombre !== rutaInicial) pintar();
    return;
  }
  const raiz = document.getElementById('vista');
  if (!raiz) return;
  const mia = ++ficha;
  const cont = document.createElement('div');
  cont.className = 'pantalla';
  const y = window.scrollY;

  if (esRepintado) {
    cont.hidden = true;
    raiz.append(cont);
  } else {
    try { limpiarActual?.(); } catch { /* una pantalla que falla al salir no debe frenar la navegación */ }
    limpiarActual = null;
    defActual = def;
    avisar(nombre, params, def);
    raiz.replaceChildren(cont);
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }

  let limpiar = null;
  try {
    limpiar = await def.render(cont, params);
  } catch (e) {
    console.error(`Error al pintar «${nombre}»:`, e?.message);
    cont.replaceChildren(mensajeError());
  }
  if (mia !== ficha) { // llegó un pintado más nuevo
    try { if (typeof limpiar === 'function') limpiar(); } catch { /* nada */ }
    if (esRepintado) cont.remove();
    return;
  }
  if (esRepintado) {
    try { limpiarActual?.(); } catch { /* nada */ }
    raiz.replaceChildren(cont);
    cont.hidden = false;
    window.scrollTo(0, y);
  } else {
    raiz.setAttribute('aria-label', (nombre === 'inicio' ? 'Inicio' : tituloDe(def, params)) || 'Inicio'); // el lector anuncia el cambio al llevar el foco
    raiz.focus({ preventScroll: true });
    requestAnimationFrame(() => { if (mia === ficha) window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); });
  }
  limpiarActual = typeof limpiar === 'function' ? limpiar : null;
  defActual = def;
}

function mensajeError() {
  const d = document.createElement('div');
  d.className = 'vacia';
  d.innerHTML = '<div class="vacia__titulo">Algo salió mal</div><p class="vacia__texto">No pudimos mostrar esta pantalla. Tus datos están a salvo. Prueba volver al inicio.</p><a class="btn btn--primario" href="#/inicio">Ir al inicio</a>';
  return d;
}

export function iniciarRouter({ inicial = 'inicio' } = {}) {
  rutaInicial = inicial;
  window.addEventListener('hashchange', () => {
    if (retrocediendo) { retrocediendo = false; pasos = Math.max(0, pasos - 1); } else pasos++;
    pintar();
  });
  if (!pantallas.has(rutaActual().nombre)) {
    history.replaceState(null, '', `${location.pathname}${location.search}#/${inicial}`);
  }
  pintar();
}
