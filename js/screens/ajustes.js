// Ajustes: la cuenta de Google, la copia de los datos, corregir la plata y empezar de cero.
import * as store from '../data/store.js';
import * as auth from '../data/auth.js';
import * as sync from '../data/sync.js';
import { documentoVacio } from '../data/esquema.js';
import { registrarPantalla, ir } from '../ui/router.js';
import { html, boton, campoDinero, confirmar, toast, $, recargar } from '../ui/ui.js';
import { saldoCuenta } from '../core/capital.js';
import { saldoInicialPara } from '../core/anotar.js';
import { hoy, formatoCorto } from '../core/fechas.js';
import { pintar, hojaForm, alEnviar, pieForm, guardarCopia, CUENTAS } from './comun.js';

const VERSION_APP = '1'; // la misma de sw.js: app.test.js lo revisa
const NO_ES_COPIA = 'Ese archivo no es una copia de Finanzas al Korte';

function ultimaVez() {
  const iso = localStorage.getItem('finanzas-al-korte.ultimaSync');
  if (!iso) return 'Todavía no se ha guardado en Google.';
  const t = new Date(iso);
  const hora = t.toLocaleTimeString('es-CO', { timeZone: 'America/Bogota', hour: 'numeric', minute: '2-digit' });
  return `Última vez que se guardó en Google: ${hoy(t) === hoy() ? 'hoy' : formatoCorto(hoy(t))}, ${hora}`;
}

const hayDatos = () => Object.values(store.documento().colecciones).some((l) => l.some((r) => !r.deleted));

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

async function recuperar(archivo) {
  let copia;
  try { copia = JSON.parse(await archivo.text()); } catch { toast(NO_ES_COPIA, { tipo: 'error', duracion: 6000 }); return; }
  try { store.validarCopia(copia); } catch (e) { toast(e.message, { tipo: 'error', duracion: 8000 }); return; }
  const de = new Date(copia.actualizado);
  const ok = await confirmar({
    titulo: '¿Recuperar esta copia?',
    mensaje: `Todo queda como estaba en esa copia${Number.isNaN(de.getTime()) ? '' : ` del ${formatoCorto(hoy(de))}`}.${hayDatos() ? ' Antes se guarda una copia de cómo está hoy.' : ''}`,
    aceptar: 'Recuperar',
  });
  if (!ok) return;
  if (hayDatos()) guardarCopia();
  await store.volverACopia(copia);
  toast('Listo: todo quedó como en la copia', { tipo: 'ok', duracion: 6000 });
  ir('inicio');
}

// El selector se crea al tocar: así repintar la pantalla mientras está abierto no pierde el archivo elegido.
function elegirArchivo() {
  $('#archivo-copia')?.remove();
  const input = document.createElement('input');
  input.type = 'file'; input.accept = '.json,application/json'; input.id = 'archivo-copia'; input.hidden = true;
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    input.remove();
    if (f) recuperar(f).catch((e) => { console.error('Recuperar:', e?.message); toast('No se pudo recuperar. Todo sigue como estaba.', { tipo: 'error' }); });
  });
  document.body.append(input);
  input.click();
}

async function corregirPlata() {
  const hay = Object.fromEntries(CUENTAS.map((c) => [c.valor, saldoCuenta(store.datos(), c.valor)]));
  const listo = await hojaForm({
    titulo: 'Cuánta plata tengo',
    contenido: html`<form class="pila" novalidate>
      ${CUENTAS.map((c) => campoDinero({ nombre: c.valor, etiqueta: c.valor === 'cta-banco' ? 'En el banco' : 'En efectivo', valor: hay[c.valor] }))}
      ${pieForm()}
    </form>`,
  }, (el, cerrar) => alEnviar($('form', el), async (v) => {
    for (const c of CUENTAS) {
      const tiene = v[c.valor] || 0;
      if (tiene === hay[c.valor]) continue; // no la cambió: pudo moverse sola desde otro aparato
      const saldoInicial = saldoInicialPara(tiene, saldoCuenta(store.datos(), c.valor), store.obtener('cuentas', c.valor)?.saldoInicial);
      await store.fijar('cuentas', c.valor, { nombre: c.texto, tipo: c.valor.slice(4), archivada: false, saldoInicial });
    }
    cerrar(true);
  }));
  if (listo) toast('Listo, quedó corregido', { tipo: 'ok' });
}

async function borrarTodo() {
  const google = localStorage.getItem('finanzas-al-korte.modo') === 'google';
  const ok = await confirmar({
    titulo: '¿Borrar todo y empezar de cero?',
    mensaje: `Se borran tus clientes, préstamos, productos y todo lo anotado${google ? ', también en Google' : ''}. Antes se guarda una copia.`,
    aceptar: 'Borrar todo', peligro: true,
  });
  if (!ok) return;
  if (hayDatos()) guardarCopia();
  await store.volverACopia(documentoVacio());
  ir('guia');
}

registrarPantalla('ajustes', {
  titulo: 'Ajustes',
  pestaña: 'ajustes',
  atras: 'inicio',
  render(cont) {
    const google = localStorage.getItem('finanzas-al-korte.modo') === 'google';
    const fallo = (e) => { console.error('Ajustes:', e?.message); toast('No se pudo guardar. Intenta de nuevo', { tipo: 'error' }); };
    pintar(cont, html`
      <div class="pila pila--grande">
        <section class="pila pila--chica">
          <h2 class="seccion-titulo">Mi cuenta</h2>
          ${google
            ? html`<p class="negrita">${auth.sesionGuardada()?.email || ''}</p>
                <p class="texto-2" data-ultima>${ultimaVez()}</p>
                ${boton('Cerrar sesión', { variante: 'secundario', bloque: true, attrs: { 'data-accion': 'salir' } })}`
            : html`<p class="texto-2">Tus datos están solo en este aparato.</p>
                ${boton('Entrar con Google', { bloque: true, attrs: { 'data-accion': 'entrar', disabled: !auth.disponible() } })}`}
        </section>

        <section class="pila pila--chica">
          <h2 class="seccion-titulo">Mis datos</h2>
          ${boton('Guardar una copia', { variante: 'secundario', bloque: true, attrs: { 'data-accion': 'copia' } })}
          ${boton('Recuperar una copia', { variante: 'secundario', bloque: true, attrs: { 'data-accion': 'recuperar' } })}
        </section>

        ${boton('Corregir cuánta plata tengo', { variante: 'secundario', bloque: true, attrs: { 'data-accion': 'corregir' } })}
        ${boton('Borrar todo y empezar de cero', { variante: 'texto-peligro', bloque: true, attrs: { 'data-accion': 'borrar' } })}

        <p class="texto-3 pequeno centro">Finanzas al Korte · versión ${VERSION_APP}</p>
      </div>`, {
      entrar: (el) => entrarConGoogle(el),
      salir: () => cerrarSesion().catch(fallo),
      copia: () => guardarCopia(),
      recuperar: () => elegirArchivo(),
      corregir: () => corregirPlata().catch(fallo),
      borrar: () => borrarTodo().catch(fallo),
    });
    if (!google) return;
    return sync.suscribir(() => { const p = $('[data-ultima]', cont); if (p) p.textContent = ultimaVez(); });
  },
});
