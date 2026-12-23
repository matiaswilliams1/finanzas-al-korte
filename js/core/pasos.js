// Primeros pasos: qué datos faltan para aprovechar la app. Puro: la pantalla es js/screens/pasos.js.
const vivos = (l) => (l || []).filter((x) => x && !x.deleted);

/** Los productos a los que les falta la foto, el costo o el precio, con lo que le falta a cada uno. */
export function productosPorCompletar(datos) {
  const conFoto = new Set(vivos(datos.fotos).map((f) => f.productoId));
  return vivos(datos.productos).filter((p) => !p.archivado).map((p) => ({
    producto: p, sinFoto: !conFoto.has(p.id),
    falta: [!conFoto.has(p.id) && 'la foto', !(p.costo > 0) && 'lo que cuesta', !(p.precio > 0) && 'el precio'].filter(Boolean),
  })).filter((x) => x.falta.length);
}

/** Los clientes sin celular: a ellos no les puede llegar nada por WhatsApp. */
export const clientesSinCelular = (datos) => vivos(datos.clientes).filter((c) => !c.telefono).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

/**
 * [{ clave, titulo, listo, texto }]. `estado` = lo que no está en los datos: { vende, google, copia, instalada, visto, nadieDebe }.
 */
export function pasos(datos, { vende = true, google = false, copia = false, instalada = false, visto = false, nadieDebe = false } = {}) {
  const cuentas = vivos(datos.cuentas).filter((c) => !c.archivada);
  const sinPoner = cuentas.filter((c) => c.saldoPorPoner);
  const productos = vivos(datos.productos).filter((p) => !p.archivado), porCompletar = productosPorCompletar(datos);
  const deudas = vivos(datos.prestamos).length;
  const clientes = vivos(datos.clientes).length, sinCelular = clientesSinCelular(datos).length;
  const paso = (clave, titulo, listo, siListo, siFalta) => ({ clave, titulo, listo: !!listo, texto: listo ? siListo : siFalta });
  return [
    paso('plata', 'Tu plata', cuentas.length && !sinPoner.length, cuantos(cuentas.length, 'cuenta con su saldo', 'cuentas con su saldo'),
      sinPoner.length ? `Falta poner cuánto hay en ${sinPoner.map((c) => c.nombre).join(', ')}` : 'Cuánto tienes en efectivo y en cada banco'),
    vende && paso('productos', 'Tus productos', productos.length && !porCompletar.length, `${cuantos(productos.length, 'producto', 'productos')} con foto y precio`,
      productos.length ? `A ${porCompletar.length} de ${productos.length} ${porCompletar.length === 1 ? 'le' : 'les'} falta algo: foto, costo o precio` : 'Qué vendes, cuántos tienes, qué te cuesta y su foto'),
    paso('deudas', 'Quién te debe hoy', deudas || nadieDebe, deudas ? 'Ya está en tu cartera. Agrega más si te faltan' : 'Nadie te debe por ahora', 'Los préstamos y ventas que ya tienes en la calle'),
    clientes && paso('celulares', 'El celular de tus clientes', !sinCelular, 'Ya puedes mandarles su cuenta por WhatsApp', `A ${cuantos(sinCelular, 'cliente le falta', 'clientes les falta')}. Así ${sinCelular === 1 ? 'le' : 'les'} mandas su cuenta por WhatsApp`),
    paso('guardar', 'Que no se pierda nada', google || copia, google ? 'Se guarda en tu Google' : 'Tienes una copia guardada', 'Entra con Google o guarda una copia'),
    paso('instalar', 'Instala la app', instalada, 'Ya la tienes en este aparato', 'Se abre con un toque, también sin internet'),
    paso('usar', 'Aprende a usarla', visto, 'Míralo otra vez cuando quieras', 'Lo de todos los días, en un minuto'),
  ].filter(Boolean);
}
