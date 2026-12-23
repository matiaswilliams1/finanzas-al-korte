// Inicio: cuánto tienes, quién te debe. También el buscador que usan las listas largas.
import * as store from '../data/store.js';
import * as sync from '../data/sync.js';
import { registrarPantalla, ir, repintar } from '../ui/router.js';
import { html, $, $$, boton, cifra, fila, campoTexto } from '../ui/ui.js';
import { formatoPesos } from '../core/dinero.js';
import { hoy, formatoFecha } from '../core/fechas.js';
import { capitalTotal } from '../core/capital.js';
import { quienMeDebe } from '../core/clientes.js';
import { normalizarNombre } from '../core/nota.js';
import { pintar, guardarCopia, diasSinGuardar } from './comun.js';

// ---------- Buscador (aparece con más de 8; lo escrito se conserva al repintar) ----------

const escrito = {};
export const buscador = (clave, n) => (n > 8 ? campoTexto({ nombre: 'buscar', etiqueta: 'Buscar', tipo: 'search', valor: escrito[clave] || '', attrs: { 'data-buscar': clave, autocomplete: 'off' } }) : '');
export const conNombre = (nombre, contenido) => html`<div data-nombre="${normalizarNombre(nombre)}">${contenido}</div>`;

export function conectarBuscador(raiz, clave) {
  const campo = $(`[data-buscar="${clave}"]`, raiz);
  if (!campo) return;
  const teniaFoco = document.activeElement?.dataset?.buscar === clave;
  const filtrar = () => {
    escrito[clave] = campo.value;
    const q = normalizarNombre(campo.value);
    for (const f of $$('[data-nombre]', raiz)) f.hidden = !f.dataset.nombre.includes(q);
  };
  campo.addEventListener('input', filtrar);
  filtrar();
  // Al repintar, la pantalla nueva todavía está oculta: el foco se devuelve un instante después.
  if (teniaFoco) setTimeout(() => { campo.focus(); campo.setSelectionRange(campo.value.length, campo.value.length); });
}

export const noEsta = (texto) => html`<div class="vacia"><div class="vacia__titulo">${texto}</div><a class="btn btn--primario" href="#/inicio">Volver al inicio</a></div>`;

// ---------- Pantalla ----------

function esperarGoogle(cont) {
  if (sync.yaBusco()) { ir('guia'); return undefined; }
  const { tipo, mensaje } = sync.estado();
  const fallo = ['sin-conexion', 'reconectar', 'otra-cuenta', 'error', 'actualizar-app'].includes(tipo);
  pintar(cont, html`<div class="vacia">
    <div class="vacia__titulo">${fallo ? mensaje || 'No se pudo entrar a tu Google' : 'Buscando lo que tienes guardado en Google…'}</div>
    ${fallo ? boton('Intentar de nuevo', { attrs: { 'data-accion': 'reintentar' } }) : ''}
  </div>`, { reintentar: () => sync.sincronizar({ interactivo: true }) });
  return sync.suscribir((est) => { if (est.tipo !== tipo) repintar(); });
}

function aviso() {
  const n = diasSinGuardar();
  if (n < 7) return '';
  const google = localStorage.getItem('finanzas-al-korte.modo') === 'google';
  return html`<div class="banner banner--alerta"><div class="pila pila--chica">
    <span>${google ? `Llevas ${n} días sin guardar en Google.` : `Llevas ${n} días sin guardar una copia. Si se daña este aparato, se pierde todo.`}</span>
    ${boton(google ? 'Guardar en Google' : 'Guardar una copia', { variante: 'secundario', attrs: { 'data-accion': google ? 'google' : 'copia' } })}
  </div></div>`;
}

function lineaPago(persona, h) {
  const fechas = (l) => l.map((i) => i.fecha).filter(Boolean).sort();
  const atrasadas = fechas(persona.items.filter((i) => i.diasAtraso > 0));
  if (atrasadas.length) return html`<span class="atrasado">Debía pagar el ${formatoFecha(atrasadas[0], h)}</span>`;
  const proxima = fechas(persona.items)[0];
  return proxima ? `Quedó de pagar el ${formatoFecha(proxima, h)}` : '';
}

function render(cont) {
  const d = store.datos(), h = hoy();
  if (!d.cuentas.length) return esperarGoogle(cont);
  const t = capitalTotal(d, h);
  const ROTULOS = { 'cta-efectivo': 'En efectivo', 'cta-banco': 'En el banco' };
  const filas = [...t.cuentas.detalle.map((c) => [ROTULOS[c.id] || c.nombre, c.saldo]), ['Te deben', t.cartera.total]];
  const { personas } = quienMeDebe(d, h);
  const conDeuda = new Set(personas.map((p) => p.clienteId));
  const sinDeuda = d.clientes.filter((c) => !conDeuda.has(c.id)).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const total = personas.length + sinDeuda.length;
  pintar(cont, html`<div class="pila">
    ${aviso()}
    <section class="total">
      <p class="total__rotulo">Tienes en total</p>
      <p class="total__valor">${formatoPesos(t.total)}</p>
      <dl class="total__filas">${filas.map(([r, v]) => html`<div><dt>${r}</dt><dd>${formatoPesos(v)}</dd></div>`)}</dl>
    </section>
    <h2 class="seccion-titulo">Quién te debe</h2>
    ${buscador('clientes', total)}
    ${total ? html`<div class="lista">
      ${personas.map((p) => conNombre(p.nombre, fila({ titulo: p.nombre, subtitulo: lineaPago(p, h), derecha: cifra(p.total, { tam: 's' }), ruta: `cliente?id=${encodeURIComponent(p.clienteId)}` })))}
      ${sinDeuda.map((c) => conNombre(c.nombre, fila({ titulo: c.nombre, derecha: html`<span class="texto-3">No debe</span>`, ruta: `cliente?id=${encodeURIComponent(c.id)}` })))}
    </div>` : html`<p class="texto-2 centro">Toca «+ Anotar» para anotar lo primero que prestes o vendas.</p>`}
    <a class="btn btn--texto btn--bloque" href="#/anotado">Ver todo lo anotado</a>
  </div>`, {
    copia: () => { guardarCopia(); repintar(); },
    google: () => sync.sincronizar({ interactivo: true }),
  });
  conectarBuscador(cont, 'clientes');
  return undefined;
}

registrarPantalla('inicio', { titulo: 'Inicio', pestaña: 'inicio', render });
