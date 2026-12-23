// Ajustes: la cuenta de Google, la pantalla, el recordatorio y la copia de los datos.
import { registrarPantalla, ir } from '../ui/router.js';
import { html, montar, delegar, boton, fila, campoTexto, abrirHoja, confirmar, toast, $, recargar } from '../ui/ui.js';
import * as store from '../data/store.js';
import * as auth from '../data/auth.js';
import * as sync from '../data/sync.js';
import { documentoVacio, modulosEfectivos } from '../data/esquema.js';
import { hoy, formatoCorto } from '../core/fechas.js';
import { generarICS, horasDeAviso } from '../core/ics.js';
import { descargarArchivo } from '../ui/descargar.js';
import { guardarCopia } from './copia.js';

const VERSION_APP = '3.1'; // la misma de sw.js: app.test.js lo revisa
const esGoogle = () => localStorage.getItem('finanzas-al-korte.modo') === 'google';

function ultimaVez() {
  const iso = localStorage.getItem('finanzas-al-korte.ultimaSync');
  if (!iso) return 'Todavía no se ha guardado en Google.';
  const t = new Date(iso);
  const hora = t.toLocaleTimeString('es-CO', { timeZone: 'America/Bogota', hour: 'numeric', minute: '2-digit' });
  return `Última vez que se guardó en Google: ${hoy(t) === hoy() ? 'hoy' : formatoCorto(hoy(t))}, ${hora}`;
}

async function entrarConGoogle(el) {
  el.disabled = true;
  try {
    const sesion = await auth.iniciarSesion();
    await store.pasarA(`g:${sesion.email}`);
    localStorage.setItem('finanzas-al-korte.modo', 'google'); // solo si todo salió bien
    recargar();
  } catch (e) {
    console.error('Entrar con Google:', e?.message);
    el.disabled = false;
    toast('No se pudo entrar con Google. Todo sigue como estaba.', { tipo: 'error', duracion: 6000 });
  }
}

async function cerrarSesion() {
  const ok = await confirmar({
    titulo: '¿Cerrar sesión?',
    mensaje: store.pendientes() ? 'Lo último que anotaste todavía no ha subido a Google. Queda en este aparato y sube cuando vuelvas a entrar con la misma cuenta.' : 'Tus datos quedan en tu Google Drive. Para verlos, entra otra vez con la misma cuenta.',
    aceptar: 'Cerrar sesión',
  });
  if (!ok) return;
  auth.cerrarSesion();
  history.replaceState(null, '', `${location.pathname}${location.search}#/entrada`);
  recargar();
}

// La copia trae algo que aquí se borró o cambió: se pregunta, y «volver» se confirma en la misma ventana.
async function preguntarComoCargar({ cambios, fotos }) {
  let modo = null;
  const { cerrada } = abrirHoja({
    titulo: 'Recuperar una copia',
    contenido: html`<div class="pila" data-paso>
      <p class="texto-2">Esta copia trae cosas que aquí borraste o cambiaste después. ¿Qué hacemos?</p>
      ${boton('Agregar lo que falta', { bloque: true, attrs: { 'data-modo': 'agregar' } })}
      <p class="campo__ayuda">No se borra nada. Lo que borraste o cambiaste se queda como está hoy.</p>
      ${boton('Volver a como estaba en esta copia', { variante: 'secundario', bloque: true, attrs: { 'data-modo': 'volver' } })}
      <p class="campo__ayuda">Lo que hiciste después de la copia se pierde.</p>
    </div>`,
    alAbrir: (el, cerrar) => delegar(el, 'click', '[data-modo]', (ev, b) => {
      if (b.dataset.modo === 'volver') {
        montar($('[data-paso]', el), html`
          <p><strong>${cambios === 1 ? 'Cambia 1 cosa' : `Cambian ${cambios} cosas`}.</strong> Todo queda como en la copia: lo creado después se borra y lo borrado vuelve.</p>
          ${fotos ? html`<p class="texto-2">Ojo: ${fotos === 1 ? 'se pierde 1 foto' : `se pierden ${fotos} fotos`} de clientes o productos creados después.</p>` : ''}
          <p class="texto-2">Antes se guarda sola una copia de cómo está hoy.</p>
          ${boton('Sí, volver a la copia', { variante: 'peligro', bloque: true, attrs: { 'data-modo': 'confirmar-volver' } })}
          ${boton('Cancelar', { variante: 'texto', bloque: true, attrs: { 'data-cerrar': true } })}`);
        return;
      }
      modo = b.dataset.modo === 'agregar' ? 'agregar' : 'volver';
      cerrar();
    }),
  });
  await cerrada;
  return modo;
}

async function recuperar(archivo) {
  let copia, comparada;
  try { copia = JSON.parse(await archivo.text()); } catch { toast('Ese archivo no es una copia de Finanzas al Korte', { tipo: 'error', duracion: 6000 }); return; }
  try { comparada = store.compararCopia(copia); } catch (e) { toast(e.message, { tipo: 'error', duracion: 8000 }); return; }
  const modo = comparada.traeViejo ? await preguntarComoCargar(comparada) : 'agregar';
  if (modo === 'volver') {
    guardarCopia();
    await store.volverACopia(copia);
    toast('Listo: todo quedó como en la copia', { tipo: 'ok', duracion: 6000 });
  } else if (modo === 'agregar') {
    const { nuevos } = await store.importarCopia(copia);
    toast(nuevos ? `Listo: ${nuevos === 1 ? 'volvió 1 cosa' : `volvieron ${nuevos} cosas`} de la copia` : 'La copia no traía nada nuevo', { tipo: 'ok', duracion: 6000 });
  } else return;
  ir('inicio');
}

async function borrarTodo() {
  const { colecciones } = store.documento();
  const hay = Object.values(colecciones).some((l) => l.some((r) => !r.deleted));
  const fotos = colecciones.fotos.some((f) => !f.deleted);
  const ok = await confirmar({
    titulo: '¿Borrar todo y empezar de cero?',
    mensaje: `Se borran tus clientes, préstamos, productos y todo lo anotado${esGoogle() ? ', también en Google' : ''}. Antes se guarda una copia${fotos ? ', pero las fotos no van en ella' : ''}.`,
    aceptar: 'Borrar todo', peligro: true,
  });
  if (!ok) return;
  if (hay) guardarCopia();
  const vacio = documentoVacio();
  await store.volverACopia({ ...vacio, ajustes: { ...vacio.ajustes, guia: null } }); // sin esto la guía no volvería a salir
  ir('guia');
}

registrarPantalla('ajustes', {
  titulo: 'Ajustes',
  pestaña: 'ajustes',
  atras: 'inicio',
  vivo: false, // tiene campos: no se repinta sola
  render(cont) {
    const d = store.datos(), aj = store.ajustes();
    const interruptor = (clave, titulo, ayuda, activo) => html`<label class="rc-letra"><span><span class="negrita">${titulo}</span><span class="campo__ayuda">${ayuda}</span></span><input type="checkbox" role="switch" data-ajuste="${clave}" aria-label="${titulo}"${activo ? ' checked' : ''}></label>`;
    montar(cont, html`<div class="pila pila--grande">
      <div class="lista">${fila({ titulo: 'Primeros pasos', subtitulo: 'Lo que falta por llenar y cómo se usa', ruta: 'pasos' })}</div>
      <section class="pila pila--chica">
        <h2 class="seccion-titulo">Mi cuenta</h2>
        <div class="tarjeta pila">
          ${esGoogle()
            ? html`<div><p class="negrita">${auth.sesionGuardada()?.email || ''}</p><p class="texto-2" data-ultima>${ultimaVez()}</p></div>
                ${boton('Cerrar sesión', { variante: 'secundario', bloque: true, attrs: { 'data-accion': 'salir' } })}`
            : html`<p class="texto-2">Tus datos están solo en este aparato. Con Google quedan en tu propio Drive y los ves también en otro celular o computador.</p>
                ${boton('Entrar con Google', { bloque: true, attrs: { 'data-accion': 'entrar', disabled: !auth.disponible() } })}`}
        </div>
      </section>

      <section class="pila pila--chica">
        <h2 class="seccion-titulo">Pantalla</h2>
        <div class="tarjeta pila">
          ${interruptor('letraGrande', 'Letra grande', 'Agranda los textos de toda la app.', aj.letraGrande)}
          ${interruptor('inventario', 'Usar inventario', 'Para los productos que vendes.', modulosEfectivos(aj, d).has('compraventa'))}
        </div>
      </section>

      <section class="pila pila--chica">
        <h2 class="seccion-titulo">Recordatorio diario</h2>
        <div class="tarjeta pila">
          ${campoTexto({ nombre: 'hora', etiqueta: 'Hora del recordatorio', tipo: 'time', valor: aj.horaRecordatorio || '', attrs: { 'data-ajuste': 'hora' } })}
          ${boton('Agregar a mi calendario', { variante: 'secundario', bloque: true, attrs: { 'data-accion': 'calendario' } })}
        </div>
      </section>

      <section class="pila pila--chica">
        <h2 class="seccion-titulo">Mis datos</h2>
        <div class="lista">
          ${fila({ titulo: 'Ver movimientos', ruta: 'movimientos' })}
          ${fila({ titulo: 'Pegar mi lista', ruta: 'importar' })}
        </div>
        ${boton('Guardar una copia', { variante: 'secundario', bloque: true, attrs: { 'data-accion': 'copia' } })}
        ${boton('Recuperar una copia', { variante: 'secundario', bloque: true, attrs: { 'data-accion': 'recuperar' } })}
        <p class="texto-3 pequeno">La copia no incluye las fotos.</p>
        <input type="file" accept=".json,application/json" data-ajuste="archivo" aria-label="Archivo de la copia" hidden>
        ${boton('Borrar todo y empezar de cero', { variante: 'texto', bloque: true, attrs: { 'data-borra': '1', 'data-accion': 'borrar' } })}
      </section>

      <p class="texto-3 pequeno centro">Finanzas al Korte · versión ${VERSION_APP}</p>
    </div>`);

    const fallo = (que) => (e) => { console.error('Ajustes:', e?.message); toast(que, { tipo: 'error' }); };
    const acciones = {
      entrar: (el) => entrarConGoogle(el),
      salir: () => cerrarSesion(),
      copia: () => guardarCopia(),
      recuperar: () => $('[data-ajuste="archivo"]', cont).click(),
      borrar: () => borrarTodo(),
      calendario: () => {
        const { horaRecordatorio: principal } = store.ajustes();
        if (!principal) { toast('Primero elige la hora del recordatorio', { tipo: 'error' }); return; }
        // La principal va primero: conserva el mismo evento si ya lo habías agregado.
        descargarArchivo('finanzas-al-korte-recordatorio.ics', generarICS([principal, ...horasDeAviso(store.ajustes()).filter((x) => x !== principal)], hoy()), 'text/calendar;charset=utf-8');
        toast('Abre el archivo para agregarlo a tu calendario', { tipo: 'ok' });
      },
    };
    const cambios = {
      archivo: async (el) => { const f = el.files?.[0]; el.value = ''; if (f) await recuperar(f); },
      letraGrande: (el) => store.guardarAjustes({ letraGrande: el.checked }), // app.js la aplica al guardarse
      inventario: (el) => store.guardarAjustes({ modulos: { prestamos: true, compraventa: el.checked } }),
      hora: async (el) => { await store.guardarAjustes({ horaRecordatorio: el.value || null }); toast(el.value ? 'Hora guardada' : 'Recordatorio apagado', { tipo: 'ok' }); },
    };
    const quitar = [
      delegar(cont, 'click', '[data-accion]', (ev, el) => { Promise.resolve().then(() => acciones[el.dataset.accion]?.(el)).catch(fallo('Algo salió mal. Intenta de nuevo')); }),
      delegar(cont, 'change', '[data-ajuste]', (ev, el) => { cambios[el.dataset.ajuste]?.(el).catch(fallo('No se pudo guardar. Intenta de nuevo')); }),
      sync.suscribir(() => { const p = $('[data-ultima]', cont); if (p) p.textContent = ultimaVez(); }),
    ];
    return () => quitar.forEach((f) => f());
  },
});
