// Entrada: con Google o sin cuenta.
import { registrarPantalla } from '../ui/router.js';
import { html, montar, boton, delegar, toast, recargar } from '../ui/ui.js';
import * as auth from '../data/auth.js';

function entrarYArrancar(modo) {
  // Arranque limpio: la app lee el modo guardado y abre su base de datos.
  localStorage.setItem('finanzas-al-korte.modo', modo);
  history.replaceState(null, '', `${location.pathname}${location.search}#/inicio`);
  recargar();
}

export const enIphone = 'toca Compartir (si no lo ves, está en los tres puntos) y luego «Agregar a pantalla de inicio»';
export const comoInstalar = () => (navigator.standalone === false ? `En tu iPhone, ${enIphone}.`
  : window.innerWidth >= 1000 ? 'Para instalarla en este computador: en Chrome o Edge, toca el ícono de instalar, al final de la barra de la dirección.'
    : 'En Android, abre el menú del navegador y toca «Instalar app».');

registrarPantalla('entrada', {
  titulo: 'Entrar',
  vivo: false,
  render(cont) {
    const hayGoogle = auth.disponible();
    auth.preparar();
    // En iPhone lo anotado en Safari no pasa a la app instalada, y Safari lo borra si no se abre en días: se instala primero.
    const instalada = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    montar(cont, html`
      <div class="entrada">
        <div class="pila centro">
          <img class="logo-grande" src="./icons/logo.webp" alt="Korte" width="999" height="353">
          <h1>Finanzas al Korte</h1>
          <p class="texto-2">Lo que tienes, lo que te deben y lo que vendes</p>
        </div>

        <div class="pila">
          ${boton('Entrar con Google', { bloque: true, attrs: { 'data-accion': 'google', disabled: !hayGoogle } })}
          <p class="campo__ayuda centro">${hayGoogle ? 'Tus datos se guardan en tu propio Google Drive.' : 'Entrar con Google todavía no está disponible.'}</p>
          ${boton('Usar sin cuenta', { variante: 'secundario', bloque: true, attrs: { 'data-accion': 'local' } })}
          <p class="campo__ayuda centro">Todo queda solo en este aparato. Después puedes pasarlo a Google.</p>
        </div>

        ${instalada ? '' : html`<p class="texto-3 pequeno centro">${window.innerWidth >= 1000 ? '' : 'Instálala antes de empezar. '}${comoInstalar()}</p>`}
      </div>`);

    return delegar(cont, 'click', '[data-accion]', async (ev, el) => {
      if (el.disabled) return;
      if (el.dataset.accion === 'local') { entrarYArrancar('local'); return; }
      el.disabled = true;
      try {
        await auth.iniciarSesion();
        entrarYArrancar('google');
      } catch (e) {
        el.disabled = false;
        toast(e?.tipo || e?.status === 0 ? e.message : 'No se pudo entrar con Google. Puedes usarla sin cuenta y entrar después.', { tipo: 'error', duracion: 6000 });
        console.error('Inicio de sesión:', e?.message);
      }
    });
  },
});
