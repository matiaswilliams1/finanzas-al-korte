import { pedir, enBase64 } from './nativo.js';

// Baja un archivo al celular o computador, sin servidor. Devuelve 'descargas', 'compartir' o '' (no quedó: la persona lo canceló o falló).
export async function descargarArchivo(nombre, contenido, mime) {
  const archivo = new File([contenido], nombre, { type: mime });
  // En el APK y el EXE se abre «Guardar como»: la persona escoge dónde.
  if (pedir) {
    try { return await pedir('guardar', { nombre, tipo: mime, base64: await enBase64(archivo) }) ? 'compartir' : ''; }
    catch { return ''; }
  }
  // La app instalada en iPhone no tiene descargas: ahí se abre el menú de compartir («Guardar en Archivos»).
  if (navigator.standalone && navigator.canShare?.({ files: [archivo] })) {
    try { await navigator.share({ files: [archivo] }); return 'compartir'; }
    catch { return ''; } // la canceló o falló: sin descargas no se puede decir que quedó guardado
  }
  const url = URL.createObjectURL(archivo);
  const a = document.createElement('a');
  a.href = url; a.download = nombre;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'descargas';
}
