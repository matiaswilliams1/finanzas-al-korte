// Ayudantes que comparten las pantallas: hojas con formulario, guardar con «Deshacer», persona escrita y copia.
import * as store from '../data/store.js';
import { html, montar, delegar, $, toast, abrirHoja, leerFormulario, mostrarErrores, errorCampo, boton, campoTexto, segmentado } from '../ui/ui.js';
import { descargarArchivo } from '../ui/descargar.js';
import { revisarPesos, formatoPesos } from '../core/dinero.js';
import { hoy, diasEntre } from '../core/fechas.js';
import { normalizarNombre } from '../core/nota.js';
import { loQueDebe, enlaceWhatsApp } from '../core/clientes.js';

/** Espera a que termine de cerrarse una hoja (el cierre usa el historial del navegador) antes de abrir otra o navegar. */
export const pausa = (ms = 120) => new Promise((r) => setTimeout(r, ms));

// Doble toque en «Guardar»: el segundo cae detrás de la ventana que se acaba de cerrar y abría otra.
let enviado = 0;
globalThis.document?.addEventListener('submit', () => { enviado = Date.now(); }, true);
globalThis.document?.addEventListener('click', (ev) => {
  if (ev.detail && Date.now() - enviado < 500 && !ev.target.closest?.('.hoja__fondo, .toast')) { ev.preventDefault(); ev.stopPropagation(); }
}, true);

const escuchas = new WeakMap();

/** Pinta una pantalla y conecta los botones con data-accion (sin acumular escuchas). */
export function pintar(cont, contenido, manejadores = {}) {
  escuchas.get(cont)?.();
  montar(cont, contenido);
  escuchas.set(cont, delegar(cont, 'click', '[data-accion]', (ev, el) => {
    const fn = manejadores[el.dataset.accion];
    if (fn) { ev.preventDefault(); fn(el, ev); }
  }));
  return cont;
}

// ---------- Formularios ----------

/** Abre una hoja y devuelve una promesa con lo que se pase a cerrar(valor) (null si se cancela). */
export function hojaForm({ titulo, contenido, ancho = 'normal' }, alAbrir) {
  return new Promise((resolve, reject) => {
    let resultado = null;
    try {
      const h = abrirHoja({
        titulo, contenido, ancho,
        alAbrir: (el, cerrar) => alAbrir(el, (valor = null) => { resultado = valor; cerrar(); }),
      });
      h.cerrada.then(() => resolve(resultado));
    } catch (e) { reject(e); }
  });
}

// Más de un billón es un dedo de más, y una copia con cifras imposibles no se podría recuperar.
const demasiado = (n) => (Math.abs(n) > 1e12 ? 'Es demasiado grande: revisa los ceros' : '');
const avisoCifra = (i) => (i.type === 'number' ? demasiado(i.value) : revisarPesos(i.value).aviso || demasiado(revisarPesos(i.value).valor));

/** Conecta el envío de un formulario: evita doble envío y no pierde la hoja si algo falla. */
export function alEnviar(form, fn) {
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const b = $('[type="submit"]', form);
    if (b?.disabled) return;
    // Plata mal escrita (centavos, letras) no se guarda como $0: se avisa en su campo.
    const mal = [...form.querySelectorAll('input[data-dinero], input[type="number"]')].find((i) => i.offsetParent !== null && avisoCifra(i));
    if (mal) { errorCampo(mal, avisoCifra(mal)); mal.focus(); return; }
    if (b) b.disabled = true;
    try { await fn(leerFormulario(form)); }
    catch (e) { console.error('Guardar:', e?.message); toast('No se pudo guardar. Intenta de nuevo', { tipo: 'error' }); }
    finally { if (b) b.disabled = false; }
  });
}

/** Muestra los errores bajo su campo (los demás, en un aviso). Devuelve true si había alguno. */
export function hayErrores(form, errores) {
  const conCampo = {}; const sueltos = [];
  for (const [k, msg] of Object.entries(errores)) {
    if (form.elements.namedItem(k)) conCampo[k] = msg; else sueltos.push(msg);
  }
  mostrarErrores(form, conCampo);
  if (sueltos.length) toast(sueltos[0], { tipo: 'error' });
  return Object.keys(errores).length > 0;
}

/** Los botones de abajo de todo formulario. `borrar`: se está corrigiendo algo ya anotado. */
export const pieForm = (borrar = false) => html`<div class="hoja__pie">
  ${borrar ? boton('Borrar', { variante: 'peligro', attrs: { 'data-borrar': '1' } }) : ''}
  ${boton('Guardar', { tipo: 'submit', bloque: true })}
</div>`;

// ---------- Las dos cuentas ----------

// Ids fijos: la misma cuenta puesta en dos celulares es una sola al unirlos.
export const CUENTAS = [{ valor: 'cta-efectivo', texto: 'Efectivo' }, { valor: 'cta-banco', texto: 'Banco' }];

/** `otra`: tercera opción que no mueve ninguna cuenta («Ya se la había prestado»); llega como cuentaId ''. */
export const campoCuenta = ({ etiqueta, valor = 'cta-efectivo', otra = '' }) => segmentado({
  nombre: 'cuentaId', etiqueta, valor: valor || '', opciones: otra ? [...CUENTAS, { valor: '', texto: otra }] : CUENTAS,
});

// ---------- Guardar varias cosas de una vez ----------

/**
 * fn recibe { crear, cambiar, borrar } (los mismos del store). Si algo falla se devuelve todo y no queda nada a medias.
 * Devuelve la función que deshace lo hecho.
 */
export async function enLote(fn) {
  const volver = [];
  const deshacer = async () => { for (const f of volver.splice(0).reverse()) await f(); };
  const lote = {
    async crear(col, campos) {
      const r = await store.crear(col, campos);
      volver.push(() => store.borrar(col, r.id));
      return r;
    },
    async cambiar(col, id, cambios) {
      const r = store.obtener(col, id); // «actualizar» cambia el mismo objeto: se copia antes
      const antes = Object.fromEntries(Object.keys(cambios).map((k) => [k, r[k]]));
      await store.actualizar(col, id, cambios);
      volver.push(() => store.actualizar(col, id, antes));
    },
    async borrar(col, id) {
      await store.borrar(col, id);
      volver.push(() => store.actualizar(col, id, { deleted: false }));
    },
  };
  try { await fn(lote); } catch (e) { await deshacer().catch(() => {}); throw e; }
  return deshacer;
}

/** Aviso con «Deshacer» después de guardar o borrar. `enlace` = { texto, url } para WhatsApp. */
export const avisoConDeshacer = (texto, deshacer, { enlace } = {}) => toast(texto, { tipo: 'ok', duracion: enlace ? 10000 : 6000, enlace, accion: { texto: 'Deshacer', alTocar: async () => {
  try { await deshacer(); toast('Listo, se deshizo', { tipo: 'ok' }); }
  catch (e) { console.error('Deshacer:', e?.message); toast('No se pudo deshacer', { tipo: 'error' }); }
} } });

// ---------- Nombres escritos, con sugerencias ----------

/** Campo de texto con sugerencias grandes debajo (la lista propia del navegador casi no se ve en el celular). */
export const campoSugerido = ({ nombre, etiqueta, valor = '', placeholder = '' }) => html`<div>
  ${campoTexto({ nombre, etiqueta, valor, placeholder, attrs: { autocomplete: 'off', autocapitalize: 'words', maxlength: '60' } })}
  <div class="sugerencias" data-sugerencias="${nombre}"></div>
</div>`;

/** opciones() → [{ texto, detalle? }], detalle es una función. alCambiar(textoEscrito) corre con cada letra y al elegir. */
export function conectarSugerido(form, nombre, opciones, alCambiar = () => {}) {
  const input = form.elements.namedItem(nombre);
  const caja = $(`[data-sugerencias="${nombre}"]`, form);
  const actualizar = () => {
    const q = normalizarNombre(input.value);
    const todas = opciones();
    const lista = !q || todas.some((o) => normalizarNombre(o.texto) === q) ? [] : todas.filter((o) => normalizarNombre(o.texto).includes(q)).slice(0, 4);
    montar(caja, html`${lista.map((o) => html`<button type="button" class="sugerencia" data-elegir="${o.texto}"><span>${o.texto}</span><span class="texto-2">${o.detalle?.() || ''}</span></button>`)}`);
    alCambiar(input.value.trim());
  };
  input.addEventListener('input', actualizar);
  delegar(caja, 'click', '[data-elegir]', (ev, b) => { input.value = b.dataset.elegir; actualizar(); });
  actualizar();
}

export const buscarPersona = (nombre) => {
  const q = normalizarNombre(nombre);
  return (q && store.datos().clientes.find((c) => normalizarNombre(c.nombre) === q)) || null;
};
const debeHoy = (c) => loQueDebe(store.datos(), c.id, hoy()).total;

/** Se escribe el nombre: si ya está en la lista es esa persona; si no, se crea al guardar. */
export const campoPersona = (etiqueta) => html`
  ${campoSugerido({ nombre: 'persona', etiqueta, placeholder: 'Nombre' })}
  <p class="campo__ayuda" data-persona-dice aria-live="polite"></p>
  <div data-persona-tel hidden>${campoTexto({ nombre: 'telefono', etiqueta: 'Su WhatsApp (opcional)', tipo: 'tel', placeholder: '300 555 0142', attrs: { autocomplete: 'off', maxlength: '20' } })}</div>`;

export function conectarPersona(form) {
  conectarSugerido(form, 'persona', () => store.datos().clientes.map((c) => ({ texto: c.nombre, detalle: () => (debeHoy(c) > 0 ? `Te debe ${formatoPesos(debeHoy(c))}` : '') })), (nombre) => {
    const c = buscarPersona(nombre);
    $('[data-persona-dice]', form).textContent = !nombre ? '' : !c ? 'Cliente nuevo' : debeHoy(c) > 0 ? `Ya te debe ${formatoPesos(debeHoy(c))}` : 'Ya está en tu lista';
    $('[data-persona-tel]', form).hidden = !nombre || !!c?.telefono;
  });
}

export function erroresPersona(v) {
  const e = {};
  if (!v.persona) e.persona = 'Escribe el nombre';
  if (v.telefono && !buscarPersona(v.persona)?.telefono && !enlaceWhatsApp(v.telefono, '')) e.telefono = 'Escribe los 10 números del celular';
  return e;
}

/** Id de la persona escrita. Si es nueva la crea; si no tenía WhatsApp, se lo pone. */
export async function guardarPersona(lote, v) {
  const c = buscarPersona(v.persona);
  if (!c) return (await lote.crear('clientes', { nombre: v.persona, telefono: v.telefono || '' })).id;
  if (v.telefono && !c.telefono) await lote.cambiar('clientes', c.id, { telefono: v.telefono });
  return c.id;
}

// ---------- Copia ----------

export function guardarCopia() {
  descargarArchivo(`finanzas-al-korte-copia-${hoy()}.json`, JSON.stringify(store.exportarCopia()), 'application/json');
  localStorage.setItem('finanzas-al-korte.copia', new Date().toISOString());
  toast('Copia guardada en tus descargas', { tipo: 'ok' });
}

/** Días que lleva lo más viejo sin guardarse fuera del aparato: en una copia o, con cuenta de Google, en Drive. */
export function diasSinGuardar() {
  const google = localStorage.getItem('finanzas-al-korte.modo') === 'google';
  const ultima = localStorage.getItem(google ? 'finanzas-al-korte.ultimaSync' : 'finanzas-al-korte.copia') || '';
  const primero = Object.values(store.documento().colecciones).flat().map((r) => r.updatedAt || '').filter((t) => t > ultima).sort()[0];
  return primero ? diasEntre(hoy(new Date(primero)), hoy()) : 0;
}
