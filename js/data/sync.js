// Sincronización con Drive. Los datos viven primero en el aparato; aquí solo se unen y se suben.
import { migrar } from './esquema.js';
import { unirDocumentos, sinCuentasRepetidas, traeAlgo } from './union.js';
import * as store from './store.js';
import * as auth from './auth.js';
import * as drive from './drive.js';
import { SUF, lista, modo, anotarConCuenta } from '../core/perfiles.js';

let est = { tipo: 'local', pendientes: 0, ultima: null, mensaje: 'Solo en este aparato' };
const oyentes = new Set();
let corriendo = null;
let repetir = null;
let temporizador = null;

function mensaje(tipo, faltan) {
  return {
    local: 'Solo en este aparato',
    sincronizado: 'Guardado en Google',
    pendiente: 'Falta subir a Google',
    subiendo: 'Subiendo…',
    'sin-conexion': 'Sin internet',
    reconectar: faltan ? 'Falta subir a Google: toca aquí' : 'Toca para conectar con Google',
    'otra-cuenta': 'Esa es otra cuenta de Google: usa la misma',
    error: 'No se pudo guardar en Google. Toca para intentar de nuevo',
    'actualizar-app': 'Actualiza la app',
  }[tipo];
}

function fijar(tipo, extra = {}) {
  const n = store.listo() ? store.pendientes() : 0;
  est = { ...est, motivo: '', ...extra, tipo, pendientes: n, mensaje: (tipo === 'error' && extra.motivo) || mensaje(tipo, n) };
  for (const fn of [...oyentes]) {
    try { fn({ ...est }); } catch { /* un oyente roto no frena a los demás */ }
  }
}

export const estado = () => ({ ...est });
export function suscribir(fn) {
  oyentes.add(fn);
  return () => oyentes.delete(fn);
}

const esLocal = () => modo() !== 'google';

/** ¿Ya se sabe qué hay guardado? Con Google, antes de la primera respuesta podría haber datos de otro aparato. */
export const yaBusco = () => esLocal() || !!store.vistoEnDrive() || ['sincronizado', 'pendiente'].includes(est.tipo);

/** Negocios guardados en esta cuenta que en el aparato no están (los borrados no cuentan). */
export async function negociosNuevos(token, carpetaId) {
  const conocidos = new Set(lista().map((p) => p.id)), nuevos = [];
  for (const f of await drive.otrosPerfiles(token, carpetaId)) {
    if (conocidos.has(f.id)) continue;
    const aj = (await drive.descargarDatos(token, f.archivoId))?.ajustes;
    if (aj?.negocio && !aj.borrado) nuevos.push({ id: f.id, nombre: aj.negocio });
  }
  return nuevos;
}

async function flujo(token) {
  let { carpetaId, fotosId } = await drive.asegurarCarpetas(token, store.volverASubirFotos);
  let archivo = await drive.buscarArchivoDatos(token, carpetaId);
  let local = await store.guardado();
  let mio = null, version;
  const visto = store.vistoEnDrive();
  const crear = (carpeta) => drive.crearDatos(token, carpeta, local.texto);
  if (!archivo) {
    mio = await crear(carpetaId);
    // Otro celular pudo estar entrando por primera vez en este mismo momento: manda lo más antiguo y ahí se junta todo.
    ({ carpetaId, fotosId } = await drive.asegurarCarpetas(token));
    archivo = await drive.buscarArchivoDatos(token, carpetaId) || mio;
  }
  if (archivo.id === mio?.id) version = mio.version;
  else if (visto?.version && archivo.id === visto.id && (await drive.leerVersion(token, archivo.id)) === visto.version) {
    // Nadie más ha guardado desde la última vez: no hay nada que bajar. Si aquí falta algo por subir, se sube.
    version = local.pendientes.size ? await drive.subirDatos(token, archivo.id, local.texto) : visto.version;
  } else {
    let unido = null;
    for (let i = 0; i < 3 && !unido; i++) {
      local = await store.guardado();
      const v1 = await drive.leerVersion(token, archivo.id);
      let candidato, remoto;
      try {
        remoto = migrar(await drive.descargarDatos(token, archivo.id));
        // Primera unión de este aparato con ese archivo: la «Efectivo» recién creada aquí no se suma a la que ya estaba.
        const primera = !localStorage.getItem('finanzas-al-korte.ultimaSync' + SUF) || drive.archivoUnido() !== archivo.id;
        const aqui = migrar(JSON.parse(local.texto));
        candidato = unirDocumentos(primera ? sinCuentasRepetidas(aqui, remoto) : aqui, remoto);
      } catch (e) {
        if (!(e instanceof SyntaxError) && e.message !== 'Documento inválido') throw e;
        // El archivo de Drive está roto: se aparta (no se borra) y se crea uno nuevo con lo del celular o computador.
        await drive.renombrarArchivo(token, archivo.id, `finanzas-al-korte-datos-danado-${new Date().toISOString().slice(0, 10)}.json`);
        archivo = await crear(carpetaId);
        version = archivo.version;
        unido = 'recreado';
        break;
      }
      if (!traeAlgo(candidato, remoto)) { unido = candidato; version = v1; } // aquí no hay nada nuevo: no se sube
      else if ((await drive.leerVersion(token, archivo.id)) === v1) {
        version = await drive.subirDatos(token, archivo.id, JSON.stringify({ ...candidato, actualizado: new Date().toISOString() }));
        unido = candidato;
      }
    }
    if (!unido) throw Object.assign(new Error('El archivo de Drive sigue cambiando'), { status: 409 });
    if (unido !== 'recreado') await store.aplicarRemoto(unido);
    if (mio) await drive.borrarArchivo(token, mio.id); // ya va junto en el otro
  }
  drive.recordarUnido(archivo.id);
  // Los creados en otro aparato se anotan para poder abrirlos. Si falla, se vuelve a mirar la próxima vez.
  await negociosNuevos(token, carpetaId).then((n) => n.forEach((p) => anotarConCuenta(p.id, p.nombre))).catch(() => {});
  await store.limpiarPendientes(local.pendientes, { id: archivo.id, version });
  for (const f of await store.fotosPorSubir()) {
    const blob = await store.blobFoto(f.id);
    if (!blob) continue;
    const { id } = await drive.subirFoto(token, fotosId, f.id + '.jpg', blob);
    await store.actualizar('fotos', f.id, { driveId: id, driveBorrado: false }); // si la borraron mientras subía, abajo se quita
  }
  // Fotos borradas: se quitan también de Drive y del celular o computador (son cédulas y pagarés de terceros).
  for (const f of store.fotosPorQuitar()) {
    if (store.obtener('fotos', f.id)) continue; // la devolvieron («Deshacer») mientras se quitaba otra
    if (f.driveId && !f.driveBorrado) await drive.borrarArchivo(token, f.driveId);
    await store.quitarFoto(f.id);
  }
  // Alguien siguió anotando en un negocio que se había borrado: deja de estar borrado, o nadie más lo volvería a encontrar.
  if (store.ajustes().borrado && store.hayAnotado()) await store.guardarAjustes({ borrado: '' });
}

async function una({ interactivo = false } = {}) {
  // En otra pestaña se cambió de cuenta: los datos de esta no son de la que se conectaría.
  if (esLocal() || !store.listo() || store.perfil() !== `g:${auth.sesionGuardada()?.email}`) return fijar('local');
  if (navigator.onLine === false) return fijar('sin-conexion');
  // Sin toque del usuario no se pide token: el navegador bloquearía la ventana de Google.
  // Lo que se le dijo tras el último toque se conserva: al cerrarse esa ventana, la app vuelve a mirar sola.
  if (!interactivo && !auth.token()) {
    let solo;
    try { solo = await auth.renovarCallado(); } catch { return fijar('sin-conexion'); }
    if (!solo) return fijar(est.tipo === 'otra-cuenta' ? 'otra-cuenta' : 'reconectar', { motivo: est.motivo });
  }
  const elegir = est.tipo === 'otra-cuenta';
  fijar('subiendo');
  try {
    try {
      await flujo(auth.token() || await auth.renovar({ elegir }));
    } catch (e) {
      if (e.status !== 401) throw e;
      auth.olvidarToken();
      if (!(await auth.renovarCallado())) { if (!interactivo) return fijar('reconectar'); await auth.renovar(); }
      await flujo(auth.token());
    }
    const iso = new Date().toISOString();
    try { localStorage.setItem('finanzas-al-korte.ultimaSync' + SUF, iso); } catch { /* sin almacenamiento */ }
    fijar(store.pendientes() > 0 ? 'pendiente' : 'sincronizado', { ultima: iso });
  } catch (e) {
    // migrar() lanza «versión más nueva» si Drive trae datos de una versión mayor
    if (/versión más nueva/.test(e.message)) fijar('actualizar-app');
    else if (e.status === 0 || navigator.onLine === false) fijar('sin-conexion');
    else if (e.tipo === 'otra_cuenta') fijar('otra-cuenta');
    else if (e.tipo) fijar('reconectar', { motivo: e.message }); // error de Google al pedir permiso
    else fijar('error', { motivo: e.lleno ? 'Tu Google está lleno. Libera espacio en Drive y toca otra vez' : '' });
  }
}

export function sincronizar(op = {}) {
  if (corriendo) {
    repetir = { interactivo: !!(op.interactivo || repetir?.interactivo) }; // solo se encadena una más
    return corriendo;
  }
  corriendo = (async () => {
    try {
      await una(op);
      while (repetir) {
        const o = repetir;
        repetir = null;
        await una(o);
      }
    } finally {
      corriendo = null;
    }
    return estado();
  })();
  return corriendo;
}

function programar() {
  clearTimeout(temporizador);
  temporizador = setTimeout(() => { temporizador = null; sincronizar(); }, 10000); // varias anotaciones seguidas suben en un solo viaje
}

// Con la app a la vista: trae lo que anotó el otro celular y confirma que lo de este sigue en Google
// (Drive no sabe guardar «solo si nadie más cambió»: dos subidas cruzadas se pisan). Si falló, vuelve a intentar.
// shortcut: si se cierra la app antes de esta revisión, lo pisado sube al volver a abrirla; para más haría falta un servidor propio.
const REVISAR_CADA = 30000;
async function revisar() {
  if (corriendo || document.visibilityState !== 'visible' || navigator.onLine === false || est.tipo === 'actualizar-app') return;
  if (!auth.token() && !(auth.seRenuevaSolo && !['reconectar', 'otra-cuenta'].includes(est.tipo))) return; // si ya hace falta un toque, no se insiste
  const visto = store.vistoEnDrive();
  if (visto && auth.token() && est.tipo === 'sincronizado' && !store.pendientes()) {
    try { if (await drive.leerVersion(auth.token(), visto.id) === visto.version) return; } catch { /* se ve al sincronizar */ }
  }
  sincronizar();
}

export function iniciar() {
  if (esLocal()) return fijar('local');
  setInterval(revisar, REVISAR_CADA);
  store.suscribir((ev) => {
    if (['remoto', 'carga', 'no-guardo'].includes(ev.tipo)) return;
    if (['sincronizado', 'pendiente', 'sin-conexion'].includes(est.tipo)) {
      fijar(est.tipo === 'sin-conexion' ? 'sin-conexion' : 'pendiente');
    }
    programar();
  });
  window.addEventListener('online', () => sincronizar());
  window.addEventListener('offline', () => fijar('sin-conexion'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') sincronizar();
    else if (temporizador) { clearTimeout(temporizador); temporizador = null; sincronizar(); } // al salir de la app, lo que esperaba sube de una vez
  });
  fijar(navigator.onLine === false ? 'sin-conexion' : 'subiendo');
  sincronizar();
  if (!auth.token()) auth.preparar();
}
