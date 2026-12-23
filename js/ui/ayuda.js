// Finanzas al Korte — botón «?» y hoja de explicación (pieza E).
import { html, abrirHoja } from './ui.js';
import { EXPLICACIONES } from '../core/explicaciones.js';

export function ayuda(clave) {
  if (!EXPLICACIONES[clave]) { console.warn('ayuda: clave desconocida', clave); return ''; }
  return html`<button type="button" class="di-ayuda" data-ayuda="${clave}" aria-label="¿Qué es esto?">?</button>`;
}

let instalada = false;
export function instalarAyuda() {
  if (instalada || typeof document === 'undefined') return;
  instalada = true;
  // En captura: el «?» puede estar dentro de una fila o enlace que navega; así su clic no llega a ellos.
  document.addEventListener('click', (ev) => {
    const el = ev.target?.closest?.('[data-ayuda]');
    if (!el) return;
    const e = EXPLICACIONES[el.dataset.ayuda];
    if (!e) return;
    ev.preventDefault();
    ev.stopPropagation();
    abrirHoja({ titulo: e.titulo, contenido: html`<p class="di-explicacion">${e.texto}</p>` });
  }, true);
}
