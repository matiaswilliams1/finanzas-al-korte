// Todo lo anotado, por día. Tocar una cosa la corrige.
import * as store from '../data/store.js';
import { registrarPantalla, repintar } from '../ui/router.js';
import { html, boton, cifra, fila } from '../ui/ui.js';
import { hoy, sumarDias, formatoFecha } from '../core/fechas.js';
import { loAnotado } from '../core/anotado.js';
import { pintar } from './comun.js';
import { corregir } from './registrar.js';

let limite = 50;

function render(cont) {
  const lista = loAnotado(store.datos());
  const h = hoy();
  const dia = (f) => (f === h ? 'Hoy' : f === sumarDias(h, -1) ? 'Ayer' : formatoFecha(f, h));
  const dias = new Map();
  for (const x of lista.slice(0, limite)) dias.set(x.fecha, [...(dias.get(x.fecha) || []), x]);
  pintar(cont, html`<div class="pila">
    ${lista.length ? '' : html`<p class="texto-2 centro">Todavía no has anotado nada.</p>`}
    ${[...dias].map(([f, cosas]) => html`<h2 class="dia">${dia(f)}</h2><div class="lista">${cosas.map((x) => fila({
      titulo: x.titulo,
      derecha: x.valor ? cifra(x.valor, { tam: 's', signo: true }) : x.monto === null ? '' : cifra(x.monto, { tam: 's' }),
      attrs: { 'data-accion': 'corregir', 'data-col': x.ref.col, 'data-id': x.ref.id },
    }))}</div>`)}
    ${lista.length > limite ? boton('Ver más', { variante: 'secundario', bloque: true, attrs: { 'data-accion': 'mas' } }) : ''}
  </div>`, {
    corregir: (el) => corregir({ col: el.dataset.col, id: el.dataset.id }),
    mas: () => { limite += 50; repintar(); },
  });
}

registrarPantalla('anotado', { titulo: 'Lo anotado', pestaña: 'inicio', atras: 'inicio', render });
