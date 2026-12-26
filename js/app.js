// Finanzas al Korte — arranque: service worker, modo, módulos, store, sincronización, barra y navegación dinámica.
import * as store from './data/store.js';
import * as db from './data/db.js';
import { ACTIVO, lista, nombreActivo, anotar, tocaPasar, yaPaso, modo, repartirCuenta, quitar, elegir } from './core/perfiles.js';
import { abrirPerfiles } from './screens/perfiles.js';
import * as sync from './data/sync.js';
import * as auth from './data/auth.js';
import { estadoGuia, COLECCIONES } from './data/esquema.js';
import * as registro from './modulos/registro.js';
import { iniciarRouter, alCambiarRuta, repintar, pintadas, atras, irPestana } from './ui/router.js';
import { html, montar, icono, $, $$, toast, delegar, recargar } from './ui/ui.js';
import { hoy } from './core/fechas.js';
import { pedir } from './ui/nativo.js';
import * as candado from './screens/candado.js'; // fijo también: si no carga, la app no abre saltándose el PIN
import { subirAGoogle } from './screens/copia.js'; // fijo, no con import(): la ventana de Google debe abrirse en el mismo toque

// Pantallas y módulos se cargan por separado con import(): si uno falla, el resto de la app sigue.
const PANTALLAS = [
  'entrada', 'inicio', 'ajustes', 'cuentas', 'clientes', 'prestamos', 'prestamo-form', 'prestamo-acciones',
  'registrar', 'importar', 'guia', 'movimientos', 'inventario', 'pasos',
];
const MODULOS = ['personal', 'prestamos', 'compraventa'];
const SIN_MARCO = new Set(['entrada']); // pantalla completa: sin barra ni navegación

const PILL = { // [color, texto corto para el celular]
  sincronizado: ['ok', 'Guardado'], pendiente: ['pendiente', 'Falta subir'], subiendo: ['pendiente', 'Subiendo…'],
  'sin-conexion': ['off', 'Sin internet'], reconectar: ['pendiente', 'Conectar'], 'otra-cuenta': ['error', 'Otra cuenta'],
  error: ['error', 'Reintentar'], 'actualizar-app': ['error', 'Actualizar'],
};

let pestanaActual = null, tituloVisible = '';
let firmaNav = '';

document.addEventListener('touchstart', () => {}, { passive: true }); // sin esto, iPhone no muestra el toque (:active)

function registrarSW() {
  if (pedir || !('serviceWorker' in navigator)) return; // el APK y el EXE ya traen los archivos por dentro
  const habiaControlador = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').catch((e) => console.error('No se pudo registrar el service worker:', e?.message));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!habiaControlador) return; // primera instalación: nada que actualizar
    toast('Hay una versión nueva', { duracion: 15000, accion: { texto: 'Actualizar', alTocar: recargar } });
  });
}

function pintarEsqueleto(perfil) {
  montar($('#barra'), html`
    <div class="barra__in">
      <button type="button" class="btn btn--texto btn--icono" id="btn-atras" aria-label="Volver" hidden>${icono('atras')}</button>
      <span class="logo" id="logo"><span>Finanzas al</span><img src="./icons/logo.webp" alt="Korte"></span>
      ${perfil ? html`<button type="button" class="pill n-negocio" id="negocio" hidden></button>` : ''}
      <h1 class="barra__titulo" id="titulo-barra"></h1>
      ${perfil && perfil !== 'local' ? html`<button type="button" class="pill pill--off" id="indicador" hidden></button>` : ''}
      ${perfil ? html`<a class="btn btn--texto btn--icono n-boton-ajustes" id="btn-ajustes" href="#/ajustes" aria-label="Ajustes">${icono('engranaje')}</a>` : ''}
    </div>
    <nav class="pestanas" id="pestanas" aria-label="Pantallas"></nav>`);
  $('#btn-atras').addEventListener('click', () => atras());
  delegar($('#pestanas'), 'click', '.pestana', (ev, a) => {
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey) return; // abrir en otra pestaña del navegador
    ev.preventDefault();
    irPestana(a.getAttribute('href').slice(2));
  });
}

// La hoja «Anotar» se carga al tocar: si falla, la app sigue y se avisa.
async function abrirAnotar() {
  try { await (await import('./screens/registrar.js')).abrirRegistrar(); }
  catch (e) { console.error('Anotar:', e?.message); toast('No se pudo abrir «Anotar». Intenta de nuevo', { tipo: 'error' }); }
}

// Pestañas arriba: Mi negocio, Cuentas e Inventario (si vende). Abajo, un solo botón: «Anotar». Ajustes, en el engranaje.
function pintarNav() {
  if (!store.listo()) return;
  const secs = registro.secciones(store.datos());
  const firma = JSON.stringify(secs);
  if (firma !== firmaNav) { // si nada cambió, no se repinta
    firmaNav = firma;
    montar($('#pestanas'), html`${secs.map((s) => html`<a class="pestana" href="#/${s.ruta}" data-seccion="${s.id}">${s.texto}</a>`)}`);
    montar($('#nav'), html`<button type="button" class="btn btn--primario btn--bloque nav__anotar" data-anotar>+ Anotar</button>`);
  }
  marcarNav(secs);
}

// Las fichas de préstamo y cliente cuelgan de «Mi negocio»; lo que no es de ningún botón, del engranaje.
const SECCION_DE = { prestamos: 'inicio', clientes: 'inicio' };
function marcarNav(secs) {
  const sec = secs.find((s) => s.id === (SECCION_DE[pestanaActual] || pestanaActual));
  if (document.activeElement?.classList?.contains('pestana')) document.activeElement.blur(); // R6 #11: el botón tocado antes no se queda marcado junto al nuevo
  $$('.pestana').forEach((a) => { if (sec && a.dataset.seccion === sec.id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  const mas = $('#btn-ajustes');
  if (sec) mas?.removeAttribute('aria-current'); else mas?.setAttribute('aria-current', 'page');
  $('#titulo-barra').textContent = tituloVisible;
}

function pintarIndicador(est) {
  const b = $('#indicador');
  const p = PILL[est?.tipo];
  if (!b || !p) return;
  b.hidden = false;
  b.className = `pill pill--${p[0]}`;
  const corto = est.tipo === 'reconectar' && est.pendientes ? 'Subir' : p[1];
  montar(b, html`<span class="pill__largo">${est.mensaje}</span><span class="pill__corto">${corto}</span>`);
  b.title = est.mensaje;
  b.setAttribute('aria-label', est.mensaje);
}

function conectarRutas() {
  alCambiarRuta(({ nombre, def, titulo }) => {
    document.body.dataset.pantalla = nombre;
    document.body.classList.toggle('sin-shell', SIN_MARCO.has(nombre));
    const tieneAtras = !!def.atras;
    const atrasBtn = $('#btn-atras'); const logo = $('#logo'); const tit = $('#titulo-barra');
    if (!atrasBtn) return;
    atrasBtn.hidden = !tieneAtras;
    logo.hidden = tieneAtras;
    $('#pestanas').hidden = tieneAtras;
    tituloVisible = tieneAtras ? (titulo || '') : ''; // en las principales el nombre ya está en la pestaña
    tit.textContent = tituloVisible;
    document.title = nombre === 'inicio' || !titulo ? 'Finanzas al Korte' : `${titulo} · Finanzas al Korte`;
    pestanaActual = def.pestaña;
    pintarNav();
  });
}

function mostrarFallo(mensaje) { // mensaje: texto o lista de párrafos
  montar($('#vista'), html`
    <div class="pantalla"><div class="vacia">
      <div class="vacia__titulo">No pudimos abrir Finanzas al Korte</div>
      ${[].concat(mensaje).map((m) => html`<p class="vacia__texto">${m}</p>`)}
      <button type="button" class="btn btn--primario">Volver a intentar</button>
    </div></div>`);
  $('#vista .btn').addEventListener('click', recargar);
}

async function cargarTodo() {
  const pedidos = [
    ...PANTALLAS.map((n) => [`screens/${n}`, import(`./screens/${n}.js`)]),
    ...MODULOS.map((n) => [`modulos/${n}`, import(`./modulos/${n}.js`)]),
    ['ui/ayuda', import('./ui/ayuda.js')],
  ];
  const res = await Promise.allSettled(pedidos.map(([, p]) => p));
  res.forEach((r, i) => { if (r.status === 'rejected') console.error('No se pudo cargar', pedidos[i][0], r.reason?.message); });
  const ayuda = res[res.length - 1];
  if (ayuda.status === 'fulfilled') { try { ayuda.value.instalarAyuda(); } catch (e) { console.error('Ayuda:', e?.message); } }
  if (res[0].status === 'rejected' || res[1].status === 'rejected') throw new Error('no cargó la pantalla principal'); // sin «entrada» o «inicio» se vería vacía
}

// Con más de un negocio, arriba siempre se ve en cuál se está anotando.
function pintarNegocio() {
  const b = $('#negocio');
  if (!b) return;
  b.hidden = lista().length < 2;
  b.textContent = `${nombreActivo()} ▾`;
}

// El nombre y la marca de cuál negocio es viajan con sus datos (y con sus copias); los de un perfil nuevo se escriben la primera vez.
async function bautizar() {
  const { negocio, negocioId } = store.ajustes();
  if (negocio) anotar(ACTIVO, negocio);
  if (ACTIVO && negocioId !== ACTIVO) await store.guardarAjustes({ negocio: negocio || nombreActivo(), negocioId: ACTIVO });
}

function perfilElegido() {
  const m = modo(), correo = auth.sesionGuardada()?.email;
  return m === 'local' ? 'local' : m === 'google' && correo ? `g:${correo}` : null;
}

async function arrancar() {
  registrarSW();
  repartirCuenta();
  await candado.alAbrir($('#vista'));
  const perfil = perfilElegido();
  const recien = sessionStorage.getItem('finanzas-al-korte.sin-cuenta'); // se acaba de tocar «Usar sin cuenta»: solo esa vez se sigue derecho
  sessionStorage.removeItem('finanzas-al-korte.sin-cuenta');
  // En otra pestaña se entró con otra cuenta o se salió: esta seguiría anotando donde ya nadie mira.
  for (const [quien, evento] of [[window, 'storage'], [window, 'pageshow'], [document, 'visibilitychange']]) quien.addEventListener(evento, () => { if (document.visibilityState === 'visible' && (perfilElegido() !== perfil || (localStorage.getItem('finanzas-al-korte.negocio') || '') !== ACTIVO)) recargar(); });

  await cargarTodo();
  pintarEsqueleto(perfil);
  conectarRutas();

  try {
    // Si se entró con Google desde otro negocio, lo anotado sin cuenta en este pasa a la cuenta ahora que se abre.
    const toca = !!perfil && tocaPasar(perfil);
    if (toca && await db.existe('local')) {
      await store.iniciar({ perfil: 'local' });
      if (COLECCIONES.some((c) => store.datos()[c]?.length)) await store.pasarA(perfil, yaPaso, { soloVivo: true }).catch(() => store.iniciar({ perfil }));
      else { yaPaso(); await store.iniciar({ perfil }); }
    } else {
      if (toca) yaPaso();
      if (perfil) await store.iniciar({ perfil });
    }
    if (perfil) await bautizar();
    pintarNegocio();
  } catch (e) {
    console.error('No se pudo abrir el almacenamiento:', e?.message);
    document.body.classList.add('sin-shell');
    const aviso = e?.name === 'BaseBloqueada' ? ['Está abierta en otra pestaña: ciérrala y vuelve a intentar.']
      : /versión más nueva/.test(e?.message || '') ? [e.message, 'Cierra y vuelve a abrir la app para que se actualice.']
      : ['No pudimos abrir tus datos en este aparato.', pedir ? 'Cierra la app y vuelve a abrirla. No la desinstales: ahí están tus datos.' : 'Cierra y vuelve a abrir. Si estás en una ventana privada, ábrela en una normal.'];
    mostrarFallo(aviso);
    return;
  }

  // Sin cuenta, la guía nunca sale de primera: cada vez que se abre se ofrece antes «Entrar con Google».
  if (!perfil || (perfil === 'local' && !recien && estadoGuia(store.ajustes(), store.datos()) === 'mostrar')) {
    if (location.hash !== '#/entrada') history.replaceState(null, '', `${location.pathname}${location.search}#/entrada`);
    window.addEventListener('hashchange', () => { if (location.hash !== '#/entrada') location.replace('#/entrada'); });
    iniciarRouter({ inicial: 'entrada' });
    return;
  }

  // Un negocio borrado (aquí o en otro aparato) al que ya no le falta nada por subir: se saca de este aparato.
  if (ACTIVO && store.ajustes().borrado && !store.hayAnotado() && !store.pendientes()) {
    sessionStorage.setItem('finanzas-al-korte.aviso', `«${nombreActivo()}» se borró y ya no sale en este aparato`);
    auth.soltarCuenta();
    quitar(ACTIVO);
    elegir('');
    history.replaceState(null, '', `${location.pathname}${location.search}#/inicio`);
    location.reload();
    return;
  }
  const aviso = sessionStorage.getItem('finanzas-al-korte.aviso');
  if (aviso) { sessionStorage.removeItem('finanzas-al-korte.aviso'); toast(aviso, { duracion: 6000 }); }
  // La pantalla de entrada no es para quien ya escogió cómo usarla.
  if (location.hash === '#/entrada') history.replaceState(null, '', `${location.pathname}${location.search}#/inicio`);

  import('./screens/clientes.js').then((m) => m.soltarFotosHuerfanas()).catch(() => {});
  sync.iniciar();
  pintarIndicador(sync.estado());
  sync.suscribir(pintarIndicador);
  $('#indicador')?.addEventListener('click', subirAGoogle);
  sync.suscribir(pintarNegocio); // puede llegar un negocio creado en otro aparato
  $('#negocio')?.addEventListener('click', () => abrirPerfiles(pintarNegocio));

  const aplicarLetra = () => document.documentElement.classList.toggle('letra-grande', !!store.ajustes()?.letraGrande);
  aplicarLetra();
  delegar($('#nav'), 'click', '[data-anotar]', abrirAnotar);
  pintarNav();
  let pendiente = null;
  const NO_GUARDO = { lleno: 'Este aparato está lleno: libera espacio y repite', cerrada: 'Cierra la app, vuelve a abrirla y repite', '': 'Repite y, si sigue igual, cierra la app y vuelve a abrirla' };
  store.suscribir(({ tipo, motivo }) => {
    if (tipo === 'ya-borrado') toast('Esto ya se había borrado', { tipo: 'error', fijo: true });
    if (tipo === 'no-guardo') toast(`No se pudo guardar y no se cambió nada. ${NO_GUARDO[motivo || '']}`, { tipo: 'error', fijo: true, duracion: 9000 });
    aplicarLetra();
    clearTimeout(pendiente);
    const antes = pintadas();
    pendiente = setTimeout(() => { pintarNav(); if (pintadas() === antes) repintar(); }, 120);
  });

  iniciarRouter({ inicial: 'inicio' });

  // Puede quedar abierta de un día para otro: lo que toca cobrar es lo de hoy. Al volver a ella, además, se cierran las ventanas de ayer sin nada escrito (ui.js).
  let dia = hoy();
  const revisarDia = (ev) => {
    if (document.visibilityState !== 'visible' || hoy() === dia) return;
    dia = hoy();
    if (ev) document.dispatchEvent(new Event('otro-dia'));
    repintar();
  };
  for (const [quien, evento] of [[document, 'visibilitychange'], [window, 'pageshow'], [window, 'focus']]) quien.addEventListener(evento, revisarDia);
  setInterval(revisarDia, 60000);
}

arrancar().catch((e) => {
  console.error('Error de arranque:', e?.message);
  document.body.classList.add('sin-shell');
  mostrarFallo(['No terminó de cargar. Revisa la señal y vuelve a intentar en un minuto.', 'Tus datos no se tocaron.']);
});
