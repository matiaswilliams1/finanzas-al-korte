// Baja un archivo al celular o computador, sin servidor. Devuelve 'descargas', 'compartir' o '' (la persona lo canceló).
export async function descargarArchivo(nombre, contenido, mime) {
  const archivo = new File([contenido], nombre, { type: mime });
  // La app instalada en iPhone no tiene descargas: ahí se abre el menú de compartir («Guardar en Archivos»).
  if (navigator.standalone && navigator.canShare?.({ files: [archivo] })) {
    try { await navigator.share({ files: [archivo] }); return 'compartir'; }
    catch (e) { if (e?.name === 'AbortError') return ''; } // si falló por otra cosa, se intenta la descarga normal
  }
  const url = URL.createObjectURL(archivo);
  const a = document.createElement('a');
  a.href = url; a.download = nombre;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'descargas';
}
