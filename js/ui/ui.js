// Ayudantes de interfaz. Todo texto del usuario pasa por html`` (escapa).
import { revisarPesos, formatoMiles, formatoPesos, formatearEnVivo } from '../core/dinero.js';
import { retroceder, enTurno, reemplazar, alCambiarRuta } from './router.js';
import { despertar, sonar } from './sonido.js';

// ---------- Seguridad ----------
class HtmlSeguro {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}

export function esc(s) {
  if (s === null || s === undefined) return '';
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function aTexto(v) {
  if (v === null || v === undefined || v === false || v === true) return '';
  if (v instanceof HtmlSeguro) return v.s;
  if (Array.isArray(v)) return v.map(aTexto).join('');
  return esc(String(v));
}

export function html(strings, ...valores) {
  let out = strings[0];
  for (let i = 0; i < valores.length; i++) out += aTexto(valores[i]) + strings[i + 1];
  return new HtmlSeguro(out);
}

// SOLO para texto constante del programador.
export function crudo(s) { return new HtmlSeguro(String(s)); }

export function montar(el, contenido) {
  el.innerHTML = contenido instanceof HtmlSeguro ? contenido.s : esc(contenido);
  activarCamposDinero(el);
}

/** Igual, pero si ya muestra lo mismo no lo toca. Al salir de un campo se vuelve a calcular: cambiar en ese momento el botón que se está tocando pierde el toque. */
const puesto = new WeakMap();
export function montarSiCambia(el, contenido) {
  if (puesto.get(el) === contenido.s) return;
  puesto.set(el, contenido.s);
  montar(el, contenido);
}

// Atributos extra: { 'data-accion': 'x', disabled: true }. Ignora nombres raros y onXxx.
function atr(attrs) {
  if (!attrs) return '';
  let out = '';
  for (const [k, v] of Object.entries(attrs)) {
    if (!/^[a-zA-Z][\w:-]*$/.test(k) || /^on/i.test(k)) continue;
    if (v === false || v === null || v === undefined) continue;
    out += v === true ? ` ${k}` : ` ${k}="${esc(v)}"`;
  }
  return out;
}
const A = (attrs) => new HtmlSeguro(atr(attrs));

// ---------- DOM ----------
export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const $$ = (sel, raiz = document) => Array.from(raiz.querySelectorAll(sel));

export const recargar = () => enTurno(() => location.reload()); // en iPhone, un «atrás» en camino anularía la recarga

export function delegar(raiz, evento, selector, fn) {
  const manejador = (ev) => {
    const objetivo = ev.target instanceof Element ? ev.target.closest(selector) : null;
    if (objetivo && raiz.contains(objetivo)) fn(ev, objetivo);
  };
  raiz.addEventListener(evento, manejador);
  return () => raiz.removeEventListener(evento, manejador);
}

// ---------- Toast ----------
function capaToasts() {
  let c = document.getElementById('toasts');
  if (!c) {
    c = document.createElement('div');
    c.id = 'toasts'; c.className = 'toasts';
    c.setAttribute('aria-live', 'polite');
    document.body.append(c);
  }
  return c;
}

// Al marcar algo, la lista puede subir y el segundo toque de un doble toque caería sobre otra persona: ese no cuenta.
// Más tarde sí: es la persona marcando al siguiente de la lista, que quedó en el mismo sitio.
let ultimoToque = null;
export function toqueRepetido(ev, ahora = Date.now()) {
  if (!ev?.detail) return false; // teclado o lector de pantalla: no hay sitio
  const u = ultimoToque;
  const rep = !!u && ahora - u.t < 700 && Math.hypot(ev.clientX - u.cx, ev.clientY - u.cy) < 48;
  if (!rep) ultimoToque = { t: ahora, cx: ev.clientX, cy: ev.clientY };
  return rep;
}

// El segundo toque de un doble toque caería en lo que acaba de aparecer ahí: «Abonó» tocado dos veces guardaba el abono sin mostrar la ventana.
// No cuenta si cae en el mismo sitio, sobre otra cosa y con la pantalla recién cambiada.
let tocado = null, cambio = 0;
const algoCambio = () => { cambio = Date.now(); };
alCambiarRuta(algoCambio);
document.addEventListener('click', (ev) => {
  if (!ev.detail) return; // teclado
  const u = tocado, t = Date.now(), en = ev.target.closest?.('button, a, summary') || ev.target;
  tocado = { t, en, x: ev.clientX, y: ev.clientY };
  if (!u || cambio < u.t || t - u.t > 450 || en === u.en || Math.hypot(ev.clientX - u.x, ev.clientY - u.y) > 48) return;
  ev.preventDefault(); ev.stopImmediatePropagation();
}, true);

// ---------- Sonido ----------
// Los toques no suenan: solo dejan listo el audio (el iPhone lo exige dentro del toque). Suena lo que pide `toast`.
document.addEventListener('click', () => {
  despertar();
  if (tocado) tocado.t = Date.now(); // crear el audio tarda: no le puede gastar tiempo al freno de doble toque
}, true);

let ultimoAviso = null;
// Al correr la lista con el dedo se quita: si no, taparía los botones de otra persona y «Deshacer» quedaría donde iba «Abonó».
let desde = null;
document.addEventListener('touchstart', () => { desde = null; }, { passive: true, capture: true });
document.addEventListener('touchmove', () => { desde ??= window.scrollY; }, { passive: true, capture: true });
window.addEventListener('scroll', () => { if (desde !== null && Math.abs(window.scrollY - desde) > 80) ultimoAviso?.quitar(); }, { passive: true });
export function toast(mensaje, { tipo = 'info', duracion = 3000, accion, enlace, fijo = false, suena } = {}) {
  // Uno solo a la vez: el nuevo reemplaza al viejo, salvo que el viejo (recién salido) traiga «Deshacer» y el nuevo no traiga botón.
  const u = ultimoAviso;
  if (u && !accion && Date.now() - u.t < 1000 && u.nodo.isConnected !== false && (u.fijo || (u.deshacer && tipo !== 'error' && u.nodo.querySelector?.('.toast__accion') !== null))) return;
  sonar(tipo === 'error' || tipo === 'fin' ? tipo : suena);
  const t = document.createElement('div');
  t.className = `toast toast--${tipo}`;
  t.setAttribute('role', tipo === 'error' ? 'alert' : 'status');
  const txt = document.createElement('span');
  txt.textContent = mensaje;
  t.append(txt);
  let cerrado = false;
  const nacio = Date.now();
  const quitar = () => {
    if (cerrado) return; cerrado = true;
    if (ultimoAviso?.nodo === t) ultimoAviso = null; // ya tocado o vencido: no frena al siguiente
    t.remove();
  };
  const agregar = (clase, texto, alTocar) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = clase; b.textContent = texto;
    // El aviso sale donde estaba «Guardar»: el segundo toque de un doble toque no cuenta.
    b.addEventListener('click', () => {
      if (Date.now() - nacio < 600) return;
      quitar(); alTocar?.();
    });
    t.append(b);
    return b;
  };
  if (accion || enlace) agregar('toast__cerrar', '×').setAttribute('aria-label', 'Quitar este aviso');
  if (accion) agregar('toast__accion', accion.texto, accion.alTocar);
  if (enlace) agregar('toast__accion toast__enlace', enlace.texto, enlace.alTocar); // va después de «Deshacer»: { texto, alTocar }
  const c = capaToasts();
  while (c.children.length) c.firstChild.remove();
  c.append(t);
  document.documentElement?.style?.setProperty?.('--aviso', `${t.offsetHeight || 64}px`); // una ventana abierta le deja ese espacio: si no, le taparía la «✕»
  ultimoAviso = { nodo: t, t: nacio, fijo, deshacer: accion?.texto === 'Deshacer', quitar };
  setTimeout(quitar, enlace ? Math.max(duracion, 12000) : accion ? Math.max(duracion, 8000) : duracion);
}

// ---------- Hojas ----------
let hojasAbiertas = 0;
let contadorHoja = 0;
const cierresPorHash = new Set();

// El puesto de una ventana que ya no está (se recargó con ella abierta, o se cambió de pantalla sin cerrarla) sería un «atrás» muerto: se salta.
const saltarSobrante = () => enTurno(() => { if (history.state?.hoja && !hojasAbiertas) retroceder(); });
window.addEventListener('popstate', () => setTimeout(saltarSobrante, 0));
if (globalThis.history?.state?.hoja) saltarSobrante();
window.addEventListener('hashchange', () => { for (const f of [...cierresPorHash]) f(); });

// iPhone no encoge la página al abrir el teclado: lo pone encima y tapa «Guardar». Aquí se mide cuánto tapa y css/base.css sube la ventana.
const vista = globalThis.visualViewport;
if (vista?.addEventListener) {
  let antes = '';
  const medir = () => {
    const tapa = vista.scale > 1.1 ? 0 : Math.round(innerHeight - vista.height - vista.offsetTop);
    const teclado = tapa > 80 ? tapa : 0, corrida = teclado ? Math.round(vista.offsetTop) : 0;
    if (antes === `${teclado} ${corrida}`) return;
    antes = `${teclado} ${corrida}`;
    document.documentElement.style.setProperty('--teclado', `${teclado}px`);
    document.documentElement.style.setProperty('--corrida', `${corrida}px`);
    const campo = document.activeElement;
    if (teclado && campo?.closest?.('.hoja__cuerpo')) requestAnimationFrame(() => campo.scrollIntoView({ block: 'nearest' }));
  };
  vista.addEventListener('resize', medir);
  vista.addEventListener('scroll', medir);
}

// Las filas que hacen de botón se abren también con Enter y Espacio.
document.addEventListener('keydown', (ev) => {
  if ((ev.key !== 'Enter' && ev.key !== ' ') || ev.defaultPrevented || ev.repeat || !ev.target?.matches?.('[role="button"][tabindex="0"]:not(button, a, input)')) return;
  ev.preventDefault();
  ev.target.click();
});

const FOCO = 'summary, a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function abrirHoja({ titulo = '', contenido, alAbrir, ancho = 'normal' } = {}) {
  const idHoja = ++contadorHoja;
  const previo = document.activeElement;
  const fondo = document.createElement('div');
  fondo.className = 'hoja__fondo';
  const hoja = document.createElement('div');
  hoja.className = 'hoja' + (ancho === 'ancho' ? ' hoja--ancho' : '');
  hoja.setAttribute('role', 'dialog');
  hoja.setAttribute('aria-modal', 'true');
  hoja.setAttribute('aria-label', titulo || 'Ventana');
  hoja.tabIndex = -1;
  const cabeza = document.createElement('div');
  cabeza.className = 'hoja__cabeza';
  const h = document.createElement('h2');
  h.textContent = titulo;
  const x = document.createElement('button');
  x.type = 'button'; x.className = 'btn btn--texto btn--icono'; x.setAttribute('aria-label', 'Cerrar');
  x.innerHTML = String(icono('cerrar'));
  cabeza.append(h, x);
  const cuerpo = document.createElement('div');
  cuerpo.className = 'hoja__cuerpo';
  hoja.append(cabeza, cuerpo);
  fondo.append(hoja);
  if (contenido !== undefined) montar(cuerpo, contenido);
  if (ultimoAviso && Date.now() - ultimoAviso.t > 1000) ultimoAviso.quitar(); // ya está en otra cosa

  // Su puesto en el historial, para que «atrás» la cierre. Si viene un «atrás» en camino, se pone cuando llegue.
  let empujada = false, cerrando = false;
  const hashAlAbrir = globalThis.location?.hash;
  const empujar = () => { try { history.pushState({ hoja: idHoja, pos: history.state?.pos || 0 }, ''); empujada = true; } catch { /* sin historial: se cierra igual */ } };
  enTurno(() => { if (!cerrando) empujar(); });
  hojasAbiertas++;
  document.body.classList.add('hoja-abierta');
  document.body.append(fondo);
  algoCambio();

  let resolver;
  const cerrada = new Promise((r) => { resolver = r; });

  function limpiar() {
    document.removeEventListener('keydown', teclas, true);
    window.removeEventListener('popstate', alAtras);
    document.removeEventListener('otro-dia', alOtroDia);
    cierresPorHash.delete(cerrarSinHistorial);
    fondo.remove();
    algoCambio();
    hojasAbiertas = Math.max(0, hojasAbiertas - 1);
    if (!hojasAbiertas) document.body.classList.remove('hoja-abierta');
    if (previo && previo.isConnected) { try { previo.focus({ preventScroll: true }); } catch { /* nada */ } }
    resolver();
  }
  function cerrar() {
    if (cerrando) return; cerrando = true;
    limpiar();
    if (empujada) retroceder();
  }
  function cerrarSinHistorial() { if (cerrando) return; cerrando = true; empujada = false; limpiar(); }
  // Solo cuenta lo que la persona toca (isTrusted): los valores puestos por el código no.
  let escrito = false, preguntando = false;
  const alEscribir = (ev) => { if (ev.isTrusted && ev.target.type !== 'search') escrito = true; };
  hoja.addEventListener('input', alEscribir);
  hoja.addEventListener('change', alEscribir);
  hoja.addEventListener('hoja:limpia', () => { escrito = false; }); // la lanza quien guarda y deja la hoja abierta
  hoja.addEventListener('hoja:sucia', () => { escrito = true; }); // la lanza quien escoge algo con botones
  async function preguntarCierre() {
    if (preguntando) return; preguntando = true;
    const si = await confirmar({ titulo: '¿Cerrar sin guardar?', aceptar: 'Cerrar sin guardar', cancelar: 'Seguir escribiendo', peligro: true });
    preguntando = false;
    if (si) cerrar();
  }
  function alAtras() {
    if (cerrando || !empujada) return;
    if (idHoja <= (history.state?.hoja ?? 0)) return;
    // Si cambió la dirección no fue «atrás» sino un enlace: no se pregunta ni se vuelve a empujar el paso.
    if (escrito && globalThis.location?.hash === hashAlAbrir) { empujar(); preguntarCierre(); return; }
    cerrando = true; empujada = false; limpiar();
  }
  function teclas(ev) {
    if (!fondo.isConnected) return;
    // solo la hoja más alta reacciona
    const todas = document.querySelectorAll('.hoja__fondo');
    if (todas[todas.length - 1] !== fondo) return;
    if (ev.key === 'Escape') { ev.stopPropagation(); if (escrito) preguntarCierre(); else cerrar(); return; }
    if (ev.key === 'Tab') {
      // Lo de un desplegable cerrado no cuenta: si no, el «último» nunca recibe el foco y el Tab se sale.
      const f = $$(FOCO, hoja).filter((e) => e.offsetParent !== null && !e.closest('details:not([open]) > :not(summary)'));
      if (!f.length) { ev.preventDefault(); return; }
      const primero = f[0], ultimo = f[f.length - 1];
      if (ev.shiftKey && (document.activeElement === primero || document.activeElement === hoja)) { ev.preventDefault(); ultimo.focus(); }
      else if (!ev.shiftKey && document.activeElement === ultimo) { ev.preventDefault(); primero.focus(); }
    }
  }
  document.addEventListener('keydown', teclas, true);
  window.addEventListener('popstate', alAtras);
  const alOtroDia = () => { if (!escrito) cerrar(); }; // quedó abierta de ayer sin escribir nada: guardaría con la fecha de ayer
  document.addEventListener('otro-dia', alOtroDia);
  cierresPorHash.add(cerrarSinHistorial);
  x.addEventListener('click', cerrar);
  let pulsoEnFondo = false;
  fondo.addEventListener('pointerdown', (e) => { pulsoEnFondo = e.target === fondo; });
  fondo.addEventListener('click', (e) => {
    if (e.target !== fondo || !pulsoEnFondo) return;
    if (escrito) toast('Toca la X para cerrar sin guardar'); else cerrar();
  });
  hoja.addEventListener('click', (e) => { if (e.target instanceof Element && e.target.closest('[data-cerrar]')) cerrar(); });
  // Un enlace dentro de la ventana ocupa el paso de la ventana en el historial: así «atrás» no queda muerto.
  hoja.addEventListener('click', async (e) => {
    const a = e.target instanceof Element ? e.target.closest('a[href^="#/"]') : null;
    if (!a || a.target || e.defaultPrevented || !empujada || cerrando) return;
    e.preventDefault();
    const destino = a.getAttribute('href');
    if (escrito && !await confirmar({ titulo: '¿Cerrar sin guardar?', aceptar: 'Cerrar sin guardar', cancelar: 'Seguir escribiendo', peligro: true })) return;
    if (destino === location.hash) cerrar(); else enTurno(() => reemplazar(destino));
  });

  // T15: el primer campo de escribir queda listo en todos los anchos (en el celular abre el teclado).
  const foco = $('[autofocus]', cuerpo) || $$('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]):not([type="date"]), textarea', cuerpo).find((e) => !e.disabled && e.offsetParent !== null);
  if (foco) foco.focus({ preventScroll: true }); else hoja.focus({ preventScroll: true });
  try { alAbrir?.(hoja, cerrar); } catch (e) { console.error('Error al abrir la hoja:', e?.message); toast('Este formulario no abrió bien. Ciérralo e intenta de nuevo', { tipo: 'error' }); }
  return { el: hoja, cerrar, cerrada };
}

export async function confirmar({ titulo = '¿Seguro?', mensaje = '', aceptar = 'Sí', cancelar = 'Cancelar', peligro = false } = {}) {
  let resultado = false;
  const { cerrada } = abrirHoja({
    titulo,
    contenido: html`
      ${mensaje ? html`<p class="texto-2">${mensaje}</p>` : ''}
      <div class="hoja__pie">
        ${boton(cancelar, { variante: 'secundario', attrs: { 'data-cerrar': true } })}
        ${boton(aceptar, { variante: peligro ? 'peligro' : 'primario', attrs: { 'data-ok': true } })}
      </div>`,
    alAbrir: (el, cerrar) => {
      $('[data-ok]', el).addEventListener('click', () => { resultado = true; cerrar(); });
    },
  });
  await cerrada;
  return resultado;
}

// ---------- Celebración ----------
export function celebrar(mensaje = '¡Registrado!', opciones = {}) {
  toast(mensaje, { tipo: 'ok', ...opciones });
  try { navigator.vibrate?.(15); } catch { /* sin vibración */ }
}

// ---------- Formularios ----------
export function leerFormulario(form) {
  const out = {};
  for (const el of Array.from(form.elements)) {
    const n = el.name;
    if (!n || el.disabled || el.type === 'file' || el.type === 'button' || el.type === 'submit') continue;
    if (el.type === 'radio') { if (el.checked) out[n] = el.value; else if (!(n in out)) out[n] = undefined; continue; }
    if (el.type === 'checkbox') { out[n] = el.checked; continue; }
    if (el.hasAttribute('data-dinero')) { out[n] = el.value.trim() === '' ? null : (revisarPesos(el.value).valor ?? NaN); continue; }
    if (el.type === 'number') { out[n] = el.value === '' ? null : Number(el.value); continue; }
    out[n] = String(el.value).trim();
  }
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
}

export function mostrarErrores(form, errores = {}) {
  $$('.campo--error', form).forEach((c) => c.classList.remove('campo--error'));
  $$('.campo__error', form).forEach((e) => e.remove());
  let primero = null;
  let arriba = null; // X39: si ningún campo a la vista tiene el error, se muestra arriba
  const oculto = [];
  for (const [campo, mensaje] of Object.entries(errores)) {
    const el = form.elements[campo];
    const nodo = el instanceof RadioNodeList ? el[0] : el;
    const caja = nodo?.closest?.('.campo') || null;
    const msg = document.createElement('div');
    msg.className = 'campo__error'; msg.setAttribute('role', 'alert'); msg.textContent = mensaje;
    if (caja?.closest('[hidden]')) oculto.push(msg);
    else if (caja) { for (let x = caja.closest('details'); x; x = x.parentElement.closest('details')) x.open = true; caja.classList.add('campo--error'); caja.append(msg); primero = primero || nodo; }
    else { form.prepend(msg); arriba = msg; }
  }
  if (!primero && !arriba && oculto.length) { form.prepend(oculto[0]); arriba = oculto[0]; }
  if (primero) { primero.scrollIntoView?.({ block: 'center' }); primero.focus?.({ preventScroll: true }); }
  else arriba?.scrollIntoView?.({ block: 'center' });
}

function quitarError(el) {
  const caja = el.closest?.('.campo--error');
  if (!caja) return;
  caja.classList.remove('campo--error');
  $$('.campo__error', caja).forEach((e) => e.remove());
}

function ponerError(el, mensaje) {
  quitarError(el);
  const caja = el.closest('.campo');
  if (!caja) return;
  const msg = document.createElement('div');
  msg.className = 'campo__error'; msg.setAttribute('role', 'alert'); msg.textContent = mensaje;
  caja.classList.add('campo--error'); caja.append(msg);
}

// E18: el rojo se quita apenas la persona vuelve a escribir. E37: la rueda no cambia números.
// Ningún formulario se envía al navegador: aunque falle el código de una hoja, los datos nunca van a la dirección.
document.addEventListener('submit', (ev) => ev.preventDefault(), true);
function quitarErroresDe(form) {
  form.querySelectorAll('.campo--error').forEach((c) => c.classList.remove('campo--error'));
  form.querySelectorAll('.campo__error').forEach((e) => e.remove());
}
// Corre en captura, antes que los del form: un formulario puede volver a poner su error en vivo.
const alCambiarCampo = (ev) => {
  if (!(ev.target instanceof Element)) return;
  const form = ev.target.closest('form');
  if (form) quitarErroresDe(form); else quitarError(ev.target);
  // T26: al ser por formulario, corregir el valor ya limpia también el aviso «Elige otra cuenta».
};
document.addEventListener('input', alCambiarCampo, true);
document.addEventListener('change', alCambiarCampo, true);
// Pone (mensaje) o quita (null/'') el error de UN campo. Acepta Element, RadioNodeList o null.
export function errorCampo(el, mensaje) {
  const nodo = el instanceof RadioNodeList ? el[0] : el;
  if (!nodo) return;
  if (mensaje) ponerError(nodo, mensaje); else quitarError(nodo);
}
// Un número que ya viene puesto queda seleccionado: al escribir 3 sobre un 1 queda 3, no 13.
document.addEventListener('focusin', (ev) => {
  const t = ev.target;
  if (t instanceof HTMLInputElement && t.type === 'number' && t.value !== '') setTimeout(() => { if (document.activeElement === t) t.select(); }, 0);
});
document.addEventListener('wheel', (ev) => {
  const t = ev.target;
  if (t instanceof HTMLInputElement && t.type === 'number' && t === document.activeElement) t.blur();
}, { passive: true });

export function activarCamposDinero(raiz) {
  $$('input[data-dinero]', raiz).forEach((inp) => {
    inp.setAttribute('inputmode', 'numeric');
    inp.setAttribute('autocomplete', 'off');
    // Lo que no se entiende NO se borra: se avisa. Al escribir se ponen los puntos si el texto son puros dígitos (formatearEnVivo); lo demás («50k») se lee al salir del campo.
    const formatear = (final) => {
      const { valor, aviso } = revisarPesos(inp.value);
      if (valor !== null) {
        quitarError(inp);
        const nuevo = formatoMiles(valor);
        if (nuevo !== inp.value) inp.value = nuevo;
      } else if (final && aviso) {
        ponerError(inp, aviso);
      }
    };
    if (!inp.dataset.dineroActivo) {
      inp.dataset.dineroActivo = '1';
      inp.addEventListener('input', () => {
        const r = formatearEnVivo(inp.value, inp.selectionStart ?? inp.value.length);
        if (!r || r.texto === inp.value) return;
        inp.value = r.texto;
        try { inp.setSelectionRange(r.cursor, r.cursor); } catch { /* tipo sin selección */ }
      });
      inp.addEventListener('change', () => formatear(true));
      inp.addEventListener('focus', () => { if (inp.value !== '') setTimeout(() => { if (document.activeElement === inp) inp.select(); }, 0); });
    }
    formatear(true);
  });
}

// Marca visual de los chips tipo radio (sin depender de :has). Quien marque un radio por código, la llama.
export function marcarChips(radio) {
  const chips = radio.closest('.chips');
  if (!chips) return;
  $$('input[type="radio"]', chips).forEach((o) => o.closest('.chip')?.classList.toggle('chip--activo', o.checked));
}
document.addEventListener('change', (ev) => {
  const r = ev.target;
  if (r instanceof HTMLInputElement && r.type === 'radio') marcarChips(r);
});

// ---------- Íconos ----------
const ICONOS = {
  inicio: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>',
  prestamos: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.8"/><path d="M6 9.5v.01M18 14.5v.01"/>',
  clientes: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.6a3.5 3.5 0 010 6.8"/><path d="M18 14.4c2.2.7 3.5 2.6 3.5 5.6"/>',
  cuentas: '<path d="M3 7a2 2 0 012-2h12v3"/><path d="M3 7v11a2 2 0 002 2h14a1 1 0 001-1V9a1 1 0 00-1-1H5a2 2 0 01-2-1z"/><circle cx="16.5" cy="14" r="1.2"/>',
  ajustes: '<path d="M4 6h9M19 6h1M4 12h3M13 12h7M4 18h12M20 18h.01"/><circle cx="16" cy="6" r="2.2"/><circle cx="10" cy="12" r="2.2"/><circle cx="18" cy="18" r="2.2"/>',
  mas: '<path d="M12 5v14M5 12h14"/>',
  atras: '<path d="M15 5l-7 7 7 7"/>',
  cerrar: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  editar: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
  borrar: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  whatsapp: '<path d="M3 21l1.6-4.8A8.5 8.5 0 1 1 8 19.6L3 21z"/><path d="M9 9.5c.5 2.5 2.5 4.5 5 5l1.5-1.5-2-1-1 .8c-1-.5-1.8-1.3-2.3-2.3l.8-1-1-2L9 9.5z"/>',
  camara: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  nube: '<path d="M7 18a4 4 0 010-8 5.5 5.5 0 0110.7 1.3A3.4 3.4 0 0117 18H7z"/>',
  'sin-red': '<path d="M2 8.8a15 15 0 0120 0M5 12.5a10 10 0 0114 0M8.5 16a5 5 0 017 0M12 19.5h.01M3 3l18 18"/>',
  flecha: '<path d="M9 5l7 7-7 7"/>',
  inventario: '<path d="M12 3l8.5 4.5v9L12 21l-8.5-4.5v-9z"/><path d="M3.5 7.5L12 12l8.5-4.5M12 12v9"/>',
  engranaje: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/><circle cx="12" cy="12" r="7"/>',
  // v2: módulos
  negocio: '<path d="M4 9l1.5-5h13L20 9"/><path d="M4 9a2.7 2.7 0 005.3 0 2.7 2.7 0 005.4 0A2.7 2.7 0 0020 9"/><path d="M5 12v8h14v-8"/><path d="M10 20v-4h4v4"/>',
  servicios: '<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5a1.5 1.5 0 011.5-1.5h3A1.5 1.5 0 0115 5v2"/><path d="M3 13h18"/>',
  deudas: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  tarjeta: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6 15h4"/>',
  metas: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>',
  reportes: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  calendario: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  menu: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>',
};

export function icono(nombre, { tam = 24 } = {}) {
  const p = ICONOS[nombre] || '';
  return new HtmlSeguro(`<svg xmlns="http://www.w3.org/2000/svg" width="${Number(tam) || 24}" height="${Number(tam) || 24}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${p}</svg>`);
}

// ---------- Componentes ----------
export function boton(texto, { variante = 'primario', tipo = 'button', bloque = false, chico = false, icono: ic, attrs } = {}) {
  const tipoSeguro = ['button', 'submit', 'reset'].includes(tipo) ? tipo : 'button';
  const clases = `btn btn--${esc(variante)}${bloque ? ' btn--bloque' : ''}${chico ? ' btn--chico' : ''}`;
  return html`<button type="${tipoSeguro}" class="${clases}"${A(attrs)}>${ic ? icono(ic, { tam: 20 }) : ''}${texto}</button>`;
}

export function tarjeta({ titulo, contenido, clase = '', attrs } = {}) {
  return html`<section class="tarjeta ${clase}"${A(attrs)}>${titulo ? html`<h3 class="tarjeta__titulo">${titulo}</h3>` : ''}${contenido}</section>`;
}

export function cifra(pesos, { tam = 'm', signo = false } = {}) {
  const n = Math.round(Number(pesos) || 0);
  const tono = signo ? (n < 0 ? ' negativo' : n > 0 ? ' positivo' : '') : '';
  const texto = signo && n > 0 ? `+${formatoPesos(n)}` : formatoPesos(n);
  return html`<span class="cifra cifra--${esc(tam)}${tono}">${texto}</span>`;
}

export function etiqueta(texto, tono = 'neutro') {
  return html`<span class="etiqueta etiqueta--${esc(tono)}">${texto}</span>`;
}

export function avatar(nombre) {
  const partes = String(nombre ?? '').replace(/[^\p{L}\p{N}\s]/gu, '').trim().split(/\s+/).filter(Boolean);
  const ini = ((partes[0]?.[0] || '') + (partes.length > 1 ? partes[1][0] : '')).toUpperCase() || '?';
  return html`<span class="avatar" aria-hidden="true">${ini}</span>`;
}

export function fila({ titulo, subtitulo, derecha, ruta, attrs, avatar: av } = {}) {
  const cuerpo = html`
    ${av !== undefined && av !== null && av !== '' ? html`<span class="fila__avatar" aria-hidden="true">${av}</span>` : ''}
    <div class="fila__cuerpo"><div class="fila__titulo">${titulo}</div>${subtitulo ? html`<div class="fila__sub">${subtitulo}</div>` : ''}</div>
    ${derecha !== undefined && derecha !== null && derecha !== '' ? html`<span class="fila__der">${derecha}</span>` : ''}`;
  if (ruta) return html`<a class="fila" href="#/${ruta}"${A(attrs)}>${cuerpo}</a>`;
  if (attrs && Object.keys(attrs).some((k) => k.startsWith('data-'))) {
    return html`<div class="fila" role="button" tabindex="0"${A(attrs)}>${cuerpo}</div>`;
  }
  return html`<div class="fila"${A(attrs)}>${cuerpo}</div>`;
}

export function listaVacia({ titulo = '', texto = '', accion } = {}) {
  let a = '';
  if (accion?.ruta) a = html`<a class="btn btn--primario" href="#/${accion.ruta}">${accion.texto}</a>`;
  else if (accion) a = boton(accion.texto, { attrs: accion.attrs });
  return html`<div class="vacia"><div class="vacia__sello" aria-hidden="true">$</div><div class="vacia__titulo">${titulo}</div>${texto ? html`<p class="vacia__texto">${texto}</p>` : ''}${a}</div>`;
}

let contadorCampo = 0;
function campoBase({ nombre, etiqueta: et, requerido, ayuda, control }) {
  const id = `c-${String(nombre).replace(/\W/g, '')}-${++contadorCampo}`;
  return html`<div class="campo"><label class="campo__etiqueta" for="${id}">${et}${requerido ? '\u00a0*' : ''}</label>${control(id)}${ayuda ? html`<div class="campo__ayuda">${ayuda}</div>` : ''}</div>`;
}

export function campoTexto({ nombre, etiqueta: et, valor = '', requerido = false, tipo = 'text', placeholder = '', ayuda = '', attrs } = {}) {
  const t = ['text', 'tel', 'email', 'number', 'time', 'search', 'url'].includes(tipo) ? tipo : 'text';
  return campoBase({ nombre, etiqueta: et, requerido, ayuda, control: (id) =>
    html`<input class="campo__control" id="${id}" name="${nombre}" type="${t}" value="${valor ?? ''}" placeholder="${placeholder}"${requerido ? A({ required: true, 'aria-required': 'true' }) : ''}${A(attrs)}>` });
}

export function campoDinero({ nombre, etiqueta: et, valor, requerido = false, ayuda = '', attrs } = {}) {
  const v = valor === null || valor === undefined || valor === '' ? '' : formatoMiles(valor);
  return campoBase({ nombre, etiqueta: et, requerido, ayuda, control: (id) =>
    html`<div class="campo--dinero"><span class="campo__prefijo" aria-hidden="true">$</span><input class="campo__control" id="${id}" name="${nombre}" type="text" inputmode="numeric" autocomplete="off" data-dinero value="${v}" placeholder="0"${requerido ? A({ required: true, 'aria-required': 'true' }) : ''}${A(attrs)}></div>` });
}

export function campoFecha({ nombre, etiqueta: et, valor, requerido = false, min, max } = {}) {
  return campoBase({ nombre, etiqueta: et, requerido, control: (id) =>
    html`<input class="campo__control" id="${id}" name="${nombre}" type="date" value="${valor ?? ''}"${A({ min, max, required: requerido || null })}>` });
}

export function campoArea({ nombre, etiqueta: et, valor = '', filas = 3, placeholder = '' } = {}) {
  return campoBase({ nombre, etiqueta: et, control: (id) =>
    html`<textarea class="campo__control" id="${id}" name="${nombre}" rows="${Number(filas) || 3}" placeholder="${placeholder}">${valor ?? ''}</textarea>` });
}

export function selector({ nombre, etiqueta: et, opciones = [], valor, requerido = false, attrs } = {}) {
  return campoBase({ nombre, etiqueta: et, requerido, control: (id) =>
    html`<select class="campo__control" id="${id}" name="${nombre}"${requerido ? A({ required: true }) : ''}${A(attrs)}>${opciones.map((o) => html`<option value="${o.valor}"${String(o.valor) === String(valor) ? A({ selected: true }) : ''}>${o.texto}</option>`)}</select>` });
}

export function segmentado({ nombre, etiqueta: et, opciones = [], valor } = {}) {
  return html`<div class="campo" role="radiogroup"${A({ 'aria-label': et })}>${et ? html`<span class="campo__etiqueta">${et}</span>` : ''}<div class="chips">${opciones.map((o) => {
    const act = String(o.valor) === String(valor);
    return html`<label class="chip${act ? ' chip--activo' : ''}"><input class="solo-lector" type="radio" name="${nombre}" value="${o.valor}"${act ? A({ checked: true }) : ''}><span>${o.texto}</span></label>`;
  })}</div></div>`;
}
