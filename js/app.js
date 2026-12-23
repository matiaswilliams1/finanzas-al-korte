// Finanzas al Korte — arranque: service worker, modo, datos, sincronización, barra y navegación.
import * as store from './data/store.js';
import * as sync from './data/sync.js';
import * as auth from './data/auth.js';
import { iniciarRouter, alCambiarRuta, repintar, atras } from './ui/router.js';
import { html, montar, icono, $, $$, toast, delegar, recargar } from './ui/ui.js';

// Cada pantalla se carga por separado con import(): si una falla, el resto de la app sigue.
const PANTALLAS = ['entrada', 'guia', 'inicio', 'cliente', 'inventario', 'anotado', 'ajustes'];
const SIN_MARCO = new Set(['entrada', 'guia']); // pantallas completas: sin barra ni navegación
const TITULOS = { inicio: 'Finanzas al Korte', inventario: 'Inventario' };

const PILL = { // [color, texto corto para el celular]
  sincronizado: ['ok', 'Guardado'], pendiente: ['pendiente', 'Falta subir'], subiendo: ['pendiente', 'Subiendo…'],
  'sin-conexion': ['off', 'Sin internet'], reconectar: ['pendiente', 'Guardar'], 'otra-cuenta': ['error', 'Otra cuenta'],
  error: ['error', 'Reintentar'], 'actualizar-app': ['error', 'Actualizar'],
};

document.addEventListener('touchstart', () => {}, { passive: true }); // sin esto, iPhone no muestra el toque (:active)

function registrarSW() {
  if (!('serviceWorker' in navigator)) return;
  const habiaControlador = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').catch((e) => console.error('No se pudo registrar el service worker:', e?.message));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!habiaControlador) return; // primera instalación: nada que actualizar
    toast('Hay una versión nueva', { duracion: 15000, accion: { texto: 'Actualizar', alTocar: recargar } });
  });
}

function pintarEsqueleto(conGoogle) {
  montar($('#barra'), html`
    <div class="barra__in">
      <button type="button" class="btn btn--texto btn--icono" id="btn-atras" aria-label="Volver" hidden>${icono('atras')}</button>
      <span class="logo" id="logo"><img src="./icons/logo.svg" alt=""></span>
      <h1 class="barra__titulo" id="titulo-barra"></h1>
      ${conGoogle ? html`<button type="button" class="pill pill--off" id="indicador" hidden></button>` : ''}
      <a class="btn btn--texto btn--icono" id="btn-ajustes" href="#/ajustes" aria-label="Ajustes">${icono('engranaje')}</a>
    </div>`);
  montar($('#nav'), html`
    <a class="nav__btn" href="#/inicio" data-pestana="inicio">${icono('inicio')}<span>Inicio</span></a>
    <button type="button" class="btn btn--primario nav__anotar" data-anotar>+ Anotar</button>
    <a class="nav__btn" href="#/inventario" data-pestana="inventario">${icono('inventario')}<span>Inventario</span></a>`);
  $('#btn-atras').addEventListener('click', () => atras());
}

// La hoja «Anotar» se carga al tocar: si falla, la app sigue y se avisa.
async function abrirAnotar() {
  try { await (await import('./screens/registrar.js')).abrirRegistrar(); }
  catch (e) { console.error('Anotar:', e?.message); toast('No se pudo abrir «Anotar». Intenta de nuevo', { tipo: 'error' }); }
}

function pintarIndicador(est) {
  const b = $('#indicador');
  const p = PILL[est?.tipo];
  if (!b || !p) return;
  b.hidden = false;
  b.className = `pill pill--${p[0]}`;
  montar(b, html`<span class="pill__largo">${est.mensaje}</span><span class="pill__corto">${p[1]}</span>`);
  b.title = est.mensaje;
  b.setAttribute('aria-label', est.mensaje);
}

function conectarRutas() {
  alCambiarRuta(({ nombre, def, titulo }) => {
    document.body.dataset.pantalla = nombre;
    document.body.classList.toggle('sin-shell', SIN_MARCO.has(nombre));
    $('#btn-atras').hidden = !def.atras;
    $('#logo').hidden = !!def.atras;
    $('#titulo-barra').textContent = TITULOS[nombre] || titulo || '';
    document.title = nombre === 'inicio' || !titulo ? 'Finanzas al Korte' : `${titulo} · Finanzas al Korte`;
    $$('#nav [data-pestana]').forEach((a) => { if (a.dataset.pestana === def.pestaña) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    if (def.pestaña === 'ajustes') $('#btn-ajustes').setAttribute('aria-current', 'page'); else $('#btn-ajustes').removeAttribute('aria-current');
  });
}

function mostrarFallo(mensaje) { // mensaje: texto o lista de párrafos
  document.body.classList.add('sin-shell');
  montar($('#vista'), html`
    <div class="pantalla"><div class="vacia">
      <div class="vacia__titulo">No pudimos abrir Finanzas al Korte</div>
      ${[].concat(mensaje).map((m) => html`<p class="vacia__texto">${m}</p>`)}
      <button type="button" class="btn btn--primario">Volver a intentar</button>
    </div></div>`);
  $('#vista .btn').addEventListener('click', recargar);
}

async function arrancar() {
  registrarSW();
  const modo = localStorage.getItem('finanzas-al-korte.modo');
  let perfil = null;
  if (modo === 'local') perfil = 'local';
  else if (modo === 'google') { const s = auth.sesionGuardada(); if (s?.email) perfil = `g:${s.email}`; }

  const cargas = await Promise.allSettled(PANTALLAS.map((n) => import(`./screens/${n}.js`)));
  cargas.forEach((r, i) => { if (r.status === 'rejected') console.error('No se pudo cargar', PANTALLAS[i], r.reason?.message); });
  pintarEsqueleto(modo === 'google' && !!perfil);
  conectarRutas();

  if (!perfil) { // sin modo elegido: solo la pantalla de entrada
    if (location.hash !== '#/entrada') history.replaceState(null, '', `${location.pathname}${location.search}#/entrada`);
    window.addEventListener('hashchange', () => { if (location.hash !== '#/entrada') location.hash = '#/entrada'; });
    iniciarRouter({ inicial: 'entrada' });
    return;
  }

  try {
    await store.iniciar({ perfil });
  } catch (e) {
    console.error('No se pudo abrir el almacenamiento:', e?.message);
    mostrarFallo(e?.name === 'BaseBloqueada' ? 'Está abierta en otra pestaña: ciérrala y vuelve a intentar.'
      : /versión más nueva/.test(e?.message || '') ? [e.message, 'Cierra y vuelve a abrir la app para que se actualice.']
      : ['No pudimos abrir tus datos en este aparato.', 'Si estás en una ventana privada, ábrela en una normal.']);
    return;
  }

  sync.iniciar();
  pintarIndicador(sync.estado());
  sync.suscribir(pintarIndicador);
  $('#indicador')?.addEventListener('click', () => {
    sync.sincronizar({ interactivo: true }).catch(() => toast('No se pudo guardar en Google. Intenta de nuevo', { tipo: 'error' }));
  });

  delegar($('#nav'), 'click', '[data-anotar]', abrirAnotar);
  let pendiente = null;
  store.suscribir(({ tipo }) => {
    if (tipo === 'ya-borrado') toast('Esto ya se había borrado', { tipo: 'error', fijo: true });
    clearTimeout(pendiente);
    pendiente = setTimeout(repintar, 120);
  });

  iniciarRouter({ inicial: 'inicio' });
}

arrancar().catch((e) => {
  console.error('Error de arranque:', e?.message);
  mostrarFallo('Ocurrió un error al arrancar. Tus datos no se tocaron.');
});
