// Entrada: con Google o sin cuenta.
import { registrarPantalla, enTurno } from '../ui/router.js';
import { html, montar, boton, delegar, toast, recargar, confirmar } from '../ui/ui.js';
import * as auth from '../data/auth.js';
import * as store from '../data/store.js';
import * as drive from '../data/drive.js';
import * as db from '../data/db.js';
import { negociosNuevos } from '../data/sync.js';
import { ACTIVO, lista, nombreActivo, deNegocio, ponerModo, elegir, quitar, anotarConCuenta } from '../core/perfiles.js';
import { instalada } from '../ui/nativo.js';

// El «atrás» de una pregunta que se cierra viene en camino: la dirección se cambia después, o la deshace.
const aInicio = () => enTurno(() => { history.replaceState(null, '', `${location.pathname}${location.search}#/inicio`); recargar(); });

function entrarYArrancar(modo) {
  // Arranque limpio: la app lee el modo guardado y abre su base de datos.
  ponerModo(modo);
  if (modo === 'local') sessionStorage.setItem('finanzas-al-korte.sin-cuenta', '1');
  aInicio();
}

/** Un negocio recién creado: si en esa cuenta ya hay algo, se pregunta antes de crear otro al lado. `true`: no se sigue. */
async function revisarLaCuenta(correo) {
  if (await db.existe('local') || await db.existe(`g:${correo}`)) return false; // ya tenía lo suyo
  const { carpetaId } = await drive.asegurarCarpetas(auth.token());
  const nuevos = await negociosNuevos(auth.token(), carpetaId);
  if (nuevos.length) {
    if (!(await confirmar({
      titulo: 'Esa cuenta ya tiene negocios',
      mensaje: `En ${correo} ya está ${nuevos.map((p) => `«${p.nombre}»`).join(', ')}. ¿Abrirlo aquí en vez de crear «${nombreActivo()}»?`,
      aceptar: `Abrir «${nuevos[0].nombre}»`, cancelar: 'Crear aparte',
    }))) return false;
    nuevos.forEach((p) => anotarConCuenta(p.id, p.nombre));
    quitar(ACTIVO);
    elegir(nuevos[0].id);
    aInicio();
    return true;
  }
  if (auth.sesionGuardada('')?.email === correo) return false; // la del principal de este aparato: ya se sabe qué hay
  const archivo = await drive.buscarPrincipal(auth.token(), carpetaId);
  if (!archivo) return false;
  const suyo = (await drive.descargarDatos(auth.token(), archivo))?.ajustes?.negocio || 'Korte';
  if (await confirmar({
    titulo: 'Esa cuenta ya tiene un negocio',
    mensaje: `En ${correo} está «${suyo}». «${nombreActivo()}» quedaría aparte, vacío, y lo verían quienes usan esa cuenta. Para ver «${suyo}», entra con ella en «${lista()[0].nombre}».`,
    aceptar: 'Crear aparte', cancelar: 'Volver',
  })) return false;
  auth.soltarCuenta();
  return true;
}

export const enIphone = 'toca Compartir (si no lo ves, está en los tres puntos) y luego «Agregar a pantalla de inicio»';
export const comoInstalar = () => (navigator.standalone === false ? `En tu iPhone, ${enIphone}.`
  : window.innerWidth >= 1000 ? 'Para instalarla en este computador: en Chrome o Edge, toca el ícono de instalar, al final de la barra de la dirección.'
    : 'Para instalarla: toca los tres puntos ⋮ y «Instalar app».');

registrarPantalla('entrada', {
  titulo: 'Entrar',
  vivo: false,
  render(cont) {
    const hayGoogle = auth.disponible();
    auth.preparar();
    // En iPhone lo anotado en Safari no pasa a la app instalada, y Safari lo borra si no se abre en días: se instala primero.
    montar(cont, html`
      <div class="entrada">
        <div class="pila centro">
          <img class="logo-grande" src="./icons/logo.webp" alt="Korte" width="999" height="353">
          <h1>Finanzas al Korte</h1>
          <p class="texto-2">${ACTIVO ? html`<strong>${nombreActivo()}</strong>: entra con la cuenta de Google de este negocio. Puede ser distinta a la de los otros.` : 'Lo que tienes, lo que te deben y lo que vendes'}</p>
        </div>

        <div class="pila">
          ${boton('Entrar con Google', { bloque: true, attrs: { 'data-accion': 'google', disabled: !hayGoogle } })}
          <p class="campo__ayuda centro">${hayGoogle ? 'Tus datos se guardan en tu propio Google Drive.' : 'Entrar con Google todavía no está disponible.'}</p>
          ${boton('Usar sin cuenta', { variante: 'secundario', bloque: true, attrs: { 'data-accion': 'local' } })}
          <p class="campo__ayuda centro">Todo queda solo en este aparato. Después puedes pasarlo a Google.</p>
          ${lista().filter((p) => p.id !== ACTIVO).map((p) => boton(`Ir a «${p.nombre}»`, { variante: 'texto', bloque: true, attrs: { 'data-accion': 'ir', 'data-id': p.id } }))}
          ${ACTIVO ? boton('Quitar este negocio', { variante: 'texto', bloque: true, attrs: { 'data-accion': 'quitar' } }) : ''}
        </div>

        ${instalada() ? '' : html`<p class="texto-3 pequeno centro">${window.innerWidth >= 1000 ? '' : 'Instálala antes de empezar. '}${comoInstalar()}</p>`}
      </div>`);

    return delegar(cont, 'click', '[data-accion]', async (ev, el) => {
      if (el.disabled) return;
      if (el.dataset.accion === 'local') { entrarYArrancar('local'); return; }
      if (el.dataset.accion === 'ir') { elegir(el.dataset.id); aInicio(); return; }
      if (el.dataset.accion === 'quitar') {
        if (store.listo() && store.hayAnotado()) { toast('Ya tiene cosas anotadas: toca «Usar sin cuenta» y bórralo desde Perfiles', { tipo: 'error', duracion: 6000 }); return; }
        if (!(await confirmar({ titulo: `¿Quitar «${nombreActivo()}»?`, mensaje: 'Sale de la lista de este aparato. Lo que esté en Google no se borra.', aceptar: 'Quitar', peligro: true }))) return;
        auth.soltarCuenta();
        quitar(ACTIVO);
        elegir('');
        aInicio();
        return;
      }
      el.disabled = true;
      try {
        const sesion = await auth.iniciarSesion();
        // Quien cambia de cuenta tiene que saber que lo de antes se queda en la otra.
        const antes = localStorage.getItem(deNegocio('finanzas-al-korte.antes'));
        if (antes && antes !== sesion.email && !(store.listo() && store.hayAnotado()) && !(await confirmar({
          titulo: 'Es otra cuenta',
          mensaje: `Lo de «${nombreActivo()}» está en ${antes} y no pasa solo. Con ${sesion.email} empieza vacío.`,
          aceptar: 'Seguir con esta', cancelar: 'Volver',
        }))) { auth.soltarCuenta(); el.disabled = false; return; }
        if (ACTIVO && !antes && await revisarLaCuenta(sesion.email).catch(() => false)) { el.disabled = false; return; } // `antes`: no es nuevo
        // Lo que se alcanzó a anotar sin llenar la guía se va con la cuenta. Si no hay nada no se pasa: después de «Borrar todo» llevaría lo borrado a Google.
        if (store.listo() && ['clientes', 'productos'].some((c) => store.datos()[c].length)) {
          await store.pasarA(`g:${sesion.email}`, () => ponerModo('google'));
        }
        entrarYArrancar('google');
      } catch (e) {
        el.disabled = false;
        toast(e?.tipo || e?.status === 0 ? e.message : 'No se pudo entrar con Google. Puedes usarla sin cuenta y entrar después.', { tipo: 'error', duracion: 6000 });
        console.error('Inicio de sesión:', e?.message);
      }
    });
  },
});
