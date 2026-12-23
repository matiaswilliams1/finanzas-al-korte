// Sincronización con Drive. Los datos viven primero en el aparato; aquí solo se unen y se suben.
import { migrar } from './esquema.js';
import { unirDocumentos, sinCuentasRepetidas } from './union.js';
import * as store from './store.js';
import * as auth from './auth.js';
import * as drive from './drive.js';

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
  est = { ...est, motivo: '', ...extra, tipo, pendientes: n, mensaje: mensaje(tipo, n) };
  for (const fn of [...oyentes]) {
    try { fn({ ...est }); } catch { /* un oyente roto no frena a los demás */ }
  }
}

export const estado = () => ({ ...est });
export function suscribir(fn) {
  oyentes.add(fn);
  return () => oyentes.delete(fn);
}

const esLocal = () => localStorage.getItem('finanzas-al-korte.modo') !== 'google';

/** ¿Ya se sabe qué hay guardado? Con Google, antes de la primera respuesta podría haber datos de otro aparato. */
export const yaBusco = () => esLocal() || ['sincronizado', 'pendiente'].includes(est.tipo);

async function flujo(token) {
  const { carpetaId, fotosId } = await drive.asegurarCarpetas(token);
  let archivo = await drive.buscarArchivoDatos(token, carpetaId);
  let snap = store.instantaneaPendientes();
  if (!archivo) {
    const { id } = await drive.crearDatos(token, carpetaId, { ...store.documento(), actualizado: new Date().toISOString() });
    await store.limpiarPendientes(snap);
    archivo = { id };
  } else {
    let unido = null;
    for (let i = 0; i < 3 && !unido; i++) {
      snap = store.instantaneaPendientes(); // antes de leer lo local: lo pendiente ya va dentro del documento
      const v1 = await drive.leerVersion(token, archivo.id);
      let candidato;
      try {
        const remoto = migrar(await drive.descargarDatos(token, archivo.id));
        // Primera unión de este aparato con Drive: la «Efectivo» recién creada aquí no se suma a la que ya estaba.
        const primera = !localStorage.getItem('finanzas-al-korte.ultimaSync');
        candidato = unirDocumentos(primera ? sinCuentasRepetidas(store.documento(), remoto) : store.documento(), remoto);
      } catch (e) {
        if (!(e instanceof SyntaxError) && e.message !== 'Documento inválido') throw e;
        // El archivo de Drive está roto: se aparta (no se borra) y se crea uno nuevo con lo del celular o computador.
        await drive.renombrarArchivo(token, archivo.id, `finanzas-al-korte-datos-danado-${new Date().toISOString().slice(0, 10)}.json`);
        archivo = await drive.crearDatos(token, carpetaId, { ...store.documento(), actualizado: new Date().toISOString() });
        await store.limpiarPendientes(snap);
        unido = 'recreado';
        break;
      }
      if ((await drive.leerVersion(token, archivo.id)) === v1) unido = candidato;
    }
    if (!unido) throw Object.assign(new Error('El archivo de Drive sigue cambiando'), { status: 409 });
    if (unido !== 'recreado') {
      unido.actualizado = new Date().toISOString();
      await drive.subirDatos(token, archivo.id, unido);
      await store.aplicarRemoto(unido);
      await store.limpiarPendientes(snap);
    }
  }
  for (const f of await store.fotosPorSubir()) {
    const blob = await store.blobFoto(f.id);
    if (!blob) continue;
    const { id } = await drive.subirFoto(token, fotosId, f.id + '.jpg', blob);
    await store.actualizar('fotos', f.id, { driveId: id });
  }
  // Fotos borradas: se quitan también de Drive y del celular o computador (son cédulas y pagarés de terceros).
  for (const f of store.fotosPorQuitar()) {
    if (f.driveId && !f.driveBorrado) await drive.borrarArchivo(token, f.driveId);
    await store.quitarFoto(f.id);
  }
}

async function una({ interactivo = false } = {}) {
  if (esLocal() || !store.listo()) return fijar('local');
  if (navigator.onLine === false) return fijar('sin-conexion');
  // Sin toque del usuario no se pide token: el navegador bloquearía la ventana de Google.
  // Lo que se le dijo tras el último toque se conserva: al cerrarse esa ventana, la app vuelve a mirar sola.
  if (!interactivo && !auth.token()) return fijar(est.tipo === 'otra-cuenta' ? 'otra-cuenta' : 'reconectar', { motivo: est.motivo });
  const elegir = est.tipo === 'otra-cuenta';
  fijar('subiendo');
  try {
    try {
      await flujo(auth.token() || await auth.renovar({ elegir }));
    } catch (e) {
      if (e.status !== 401) throw e;
      auth.olvidarToken();
      if (!interactivo) return fijar('reconectar');
      await flujo(await auth.renovar());
    }
    const iso = new Date().toISOString();
    try { localStorage.setItem('finanzas-al-korte.ultimaSync', iso); } catch { /* sin almacenamiento */ }
    fijar(store.pendientes() > 0 ? 'pendiente' : 'sincronizado', { ultima: iso });
  } catch (e) {
    // migrar() lanza «versión más nueva» si Drive trae datos de una versión mayor
    if (/versión más nueva/.test(e.message)) fijar('actualizar-app');
    else if (e.status === 0 || navigator.onLine === false) fijar('sin-conexion');
    else if (e.tipo === 'otra_cuenta') fijar('otra-cuenta');
    else if (e.tipo) fijar('reconectar', { motivo: e.message }); // error de Google al pedir permiso
    else fijar('error');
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
  temporizador = setTimeout(() => sincronizar(), 3000);
}

export function iniciar() {
  if (esLocal()) return fijar('local');
  store.suscribir((ev) => {
    if (ev.tipo === 'remoto' || ev.tipo === 'carga') return;
    if (['sincronizado', 'pendiente', 'sin-conexion'].includes(est.tipo)) {
      fijar(est.tipo === 'sin-conexion' ? 'sin-conexion' : 'pendiente');
    }
    programar();
  });
  window.addEventListener('online', () => sincronizar());
  window.addEventListener('offline', () => fijar('sin-conexion'));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sincronizar(); });
  fijar(navigator.onLine === false ? 'sin-conexion' : 'subiendo');
  sincronizar();
  if (!auth.token()) auth.preparar();
}
