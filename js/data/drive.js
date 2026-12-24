// Llamadas a la API de Google Drive. Errores: Error con .status (401 token vencido, 0 sin red).
const API = 'https://www.googleapis.com/drive/v3/files';
const SUBIDA = 'https://www.googleapis.com/upload/drive/v3/files';
const NOMBRE_CARPETA = 'Finanzas al Korte';
const NOMBRE_DATOS = 'finanzas-al-korte-datos.json';

async function pedir(token, url, opciones = {}) {
  let r;
  try {
    r = await fetch(url, { cache: 'no-store', ...opciones, headers: { Authorization: 'Bearer ' + token, ...(opciones.headers || {}) } });
  } catch {
    throw Object.assign(new Error('Sin conexión'), { status: 0 });
  }
  if (!r.ok) throw Object.assign(new Error('Drive respondió ' + r.status), { status: r.status });
  return r;
}

const comilla = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

async function buscar(token, q, campos = 'id,version') {
  const r = await pedir(token, `${API}?q=${encodeURIComponent(q)}&orderBy=createdTime&pageSize=10&fields=files(${campos})`);
  return (await r.json()).files || [];
}

async function crearCarpeta(token, nombre, padre) {
  const meta = { name: nombre, mimeType: 'application/vnd.google-apps.folder', ...(padre ? { parents: [padre] } : {}) };
  const r = await pedir(token, `${API}?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(meta) });
  return (await r.json()).id;
}

async function existe(token, id) {
  try {
    const r = await pedir(token, `${API}/${id}?fields=id,trashed`);
    return !(await r.json()).trashed;
  } catch (e) {
    if (e.status === 404) return false;
    throw e;
  }
}

function leerCache() {
  try { return JSON.parse(localStorage.getItem('finanzas-al-korte.drive')) || {}; } catch { return {}; }
}
function guardarCache(c) {
  localStorage.setItem('finanzas-al-korte.drive', JSON.stringify({ ...leerCache(), ...c }));
}

export async function asegurarCarpetas(token) {
  const c = leerCache();
  const F = "mimeType='application/vnd.google-apps.folder' and trashed=false";
  const masAntigua = (await buscar(token, `name='${NOMBRE_CARPETA}' and ${F}`))[0]?.id;
  // Si otro celular o computador creó una carpeta antes, todos se pasan a la más antigua: la unión de datos no pierde nada.
  if (c.carpetaId && c.fotosId && (!masAntigua || masAntigua === c.carpetaId) && (await existe(token, c.carpetaId)) && (await existe(token, c.fotosId))) {
    return { carpetaId: c.carpetaId, fotosId: c.fotosId };
  }
  let carpetaId = masAntigua;
  if (!carpetaId) carpetaId = await crearCarpeta(token, NOMBRE_CARPETA);
  let fotosId = (await buscar(token, `name='fotos' and '${carpetaId}' in parents and ${F}`))[0]?.id;
  if (!fotosId) fotosId = await crearCarpeta(token, 'fotos', carpetaId);
  guardarCache({ carpetaId, fotosId });
  return { carpetaId, fotosId };
}

export async function buscarArchivoDatos(token, carpetaId) {
  const f = (await buscar(token, `name='${NOMBRE_DATOS}' and '${comilla(carpetaId)}' in parents and trashed=false`))[0];
  return f ? { id: f.id } : null;
}

// El archivo con el que este aparato ya se juntó.
export const archivoUnido = () => leerCache().archivoId;
export const recordarUnido = (archivoId) => guardarCache({ archivoId });

export async function leerVersion(token, archivoId) {
  const r = await pedir(token, `${API}/${archivoId}?fields=version`);
  return (await r.json()).version;
}

export async function descargarDatos(token, archivoId) {
  const r = await pedir(token, `${API}/${archivoId}?alt=media`);
  return r.json();
}

function multipart(meta, blob, tipo) {
  const f = 'fak' + Math.random().toString(36).slice(2);
  const cuerpo = new Blob([`--${f}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${f}\r\nContent-Type: ${tipo}\r\n\r\n`, blob, `\r\n--${f}--`]);
  return { body: cuerpo, headers: { 'Content-Type': `multipart/related; boundary=${f}` } };
}

export async function crearDatos(token, carpetaId, doc) {
  const m = multipart({ name: NOMBRE_DATOS, parents: [carpetaId], mimeType: 'application/json' }, new Blob([JSON.stringify(doc)]), 'application/json');
  const r = await pedir(token, `${SUBIDA}?uploadType=multipart&fields=id`, { method: 'POST', ...m });
  return { id: (await r.json()).id };
}

/** Devuelve la versión en que quedó el archivo (o nada, si Drive no la dice). */
export async function subirDatos(token, archivoId, doc) {
  const r = await pedir(token, `${SUBIDA}/${archivoId}?uploadType=media&fields=version`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(doc) });
  return (await r.json().catch(() => ({}))).version;
}

export async function subirFoto(token, fotosId, nombre, blob) {
  // Si se cortó el internet justo después de subirla, ya está allá: otra copia quedaría suelta aunque la persona borre la foto.
  const ya = (await buscar(token, `name='${comilla(nombre)}' and '${comilla(fotosId)}' in parents and trashed=false`))[0];
  if (ya) return { id: ya.id };
  const m = multipart({ name: nombre, parents: [fotosId] }, blob, blob.type || 'image/jpeg');
  const r = await pedir(token, `${SUBIDA}?uploadType=multipart&fields=id`, { method: 'POST', ...m });
  return { id: (await r.json()).id };
}

export async function borrarArchivo(token, id) {
  try { await pedir(token, `${API}/${id}`, { method: 'DELETE' }); } catch (e) { if (e.status !== 404) throw e; }
}

export async function renombrarArchivo(token, id, nombre) {
  await pedir(token, `${API}/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nombre }) });
}

export async function descargarFoto(token, driveId) {
  return (await pedir(token, `${API}/${driveId}?alt=media`)).blob();
}
