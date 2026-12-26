// Hoja de perfiles: cambiar de negocio, crear otro y ponerle nombre al que está abierto.
import { html, delegar, boton, campoTexto, abrirHoja, toast, $ } from '../ui/ui.js';
import { enTurno } from '../ui/router.js';
import * as store from '../data/store.js';
import * as sync from '../data/sync.js';
import { ACTIVO, lista, nombreActivo, anotar, elegir, idNuevo } from '../core/perfiles.js';

/** Pasa a otro perfil: la app se vuelve a abrir con lo de ese negocio. */
async function cambiarA(id, pantalla = 'inicio') {
  // Lo pendiente sube antes de salir, si hay señal; si no, queda guardado aquí y sube al volver a este perfil.
  document.body.inert = true; // que nada se anote a medio cambiar
  toast('Cambiando de negocio…', { fijo: true });
  await Promise.race([Promise.resolve(sync.sincronizar()).catch(() => {}), new Promise((ok) => setTimeout(ok, 4000))]);
  elegir(id);
  sessionStorage.setItem('finanzas-al-korte.sin-cuenta', '1'); // que no vuelva a la pantalla de entrada
  // El «atrás» de la ventana que se cierra viene en camino: la dirección se cambia después, o la deshace.
  enTurno(() => { history.replaceState(null, '', `${location.pathname}${location.search}#/${pantalla}`); location.reload(); });
}

function pedirNombre(titulo, valor, accion, alGuardar) {
  abrirHoja({
    titulo,
    contenido: html`<form class="pila">
      ${campoTexto({ nombre: 'nombre', etiqueta: 'Nombre del negocio', valor, requerido: true, attrs: { maxlength: 24, autocomplete: 'off' } })}
      <p class="campo__ayuda" role="alert"></p>
      ${boton(accion, { tipo: 'submit', bloque: true })}
    </form>`,
    alAbrir: (el, cerrar) => {
      $('form', el).addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const nombre = new FormData(ev.target).get('nombre').trim();
        const repetido = lista().some((p) => p.id !== (accion === 'Crear perfil' ? null : ACTIVO) && p.nombre.toLowerCase() === nombre.toLowerCase());
        if (!nombre || repetido) { $('[role="alert"]', el).textContent = nombre ? 'Ya hay un perfil con ese nombre' : 'Escribe el nombre'; return; }
        cerrar();
        await alGuardar(nombre);
      });
    },
  });
}

export function abrirPerfiles(alRenombrar = () => {}) {
  abrirHoja({
    titulo: 'Perfiles',
    contenido: html`<div class="pila">
      <p class="texto-2">Cada negocio con sus cuentas, clientes y préstamos aparte.</p>
      ${lista().map((p) => boton(p.id === ACTIVO ? `✓ ${p.nombre}` : p.nombre, { variante: p.id === ACTIVO ? 'primario' : 'secundario', bloque: true, attrs: { 'data-perfil': p.id } }))}
      ${boton('Nuevo perfil', { variante: 'texto', bloque: true, attrs: { 'data-nuevo': '1' } })}
      ${boton(`Cambiar el nombre de «${nombreActivo()}»`, { variante: 'texto', bloque: true, attrs: { 'data-nombre': '1' } })}
    </div>`,
    alAbrir: (el, cerrar) => {
      delegar(el, 'click', '[data-perfil]', (ev, b) => { cerrar(); if (b.dataset.perfil !== ACTIVO) cambiarA(b.dataset.perfil); });
      delegar(el, 'click', '[data-nuevo]', () => { cerrar(); pedirNombre('Nuevo perfil', '', 'Crear perfil', async (nombre) => {
        const id = idNuevo();
        anotar(id, nombre);
        await cambiarA(id, 'guia');
      }); });
      delegar(el, 'click', '[data-nombre]', () => { cerrar(); pedirNombre('Cambiar el nombre', nombreActivo(), 'Guardar', async (nombre) => {
        await store.guardarAjustes({ negocio: nombre });
        anotar(ACTIVO, nombre);
        alRenombrar();
      }); });
    },
  });
}
