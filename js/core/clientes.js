// Todo lo que debe un cliente: préstamos, ventas a crédito y servicios por cobrar. Puro, sin pantalla.
import { estadoPrestamo, pagoSugerido, cuotasQueDebe } from './prestamos.js';
import { formatoPesos } from './dinero.js';
import { formatoCorto, diasEntre } from './fechas.js';
import { normalizarNombre } from './nota.js';
import { promesaVigente } from './promesa.js';

const TITULOS = ['don', 'dona', 'dr', 'dra', 'sr', 'sra', 'senor', 'senora', 'doctor', 'doctora', 'profe', 'vecino', 'vecina', 'tio', 'tia'];
/** Palabra para saludar: «Doña Rosa» si empieza por un tratamiento, «La vecina Rosa» entera, si no la primera palabra. */
const PALABRAS_EMPRESA = ['estudio', 'cafe', 'tienda', 'taller', 'ferreteria', 'drogueria', 'restaurante', 'panaderia', 'almacen', 'distribuidora', 'inversiones', 'grupo', 'constructora', 'consultorio', 'despacho', 'clinica', 'laboratorio', 'fundacion', 'corporacion', 'hotel', 'colegio', 'hospital', 'comercializadora', 'empresa', 'agencia', 'compania', 'supermercado'];
const sinTildes = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** V21: ¿el nombre es de una empresa? (por su primera palabra o por terminar en S.A.S./Ltda). */
const pareceEmpresa = (nombre) => {
  const t = String(nombre || '').trim();
  return PALABRAS_EMPRESA.includes(sinTildes(t.split(/\s+/)[0])) || /\b(s\.?a\.?s?\.?|ltda\.?|e\.?u\.?|cia\.?|cía\.?)$/i.test(t);
};
export function nombreSaludo(nombre, trato = '') {
  if (trato === 'empresa' || (!trato && pareceEmpresa(nombre)) || /^(la|el|los|las|mi)\s/i.test(String(nombre || '').trim())) return String(nombre || '').trim();
  const [a = '', b] = String(nombre || '').trim().split(/\s+/);
  if (trato === 'don' || trato === 'dona') return `${trato === 'don' ? 'Don' : 'Doña'} ${a}`.trim();
  return b && TITULOS.includes(sinTildes(a.replace(/\.$/, ''))) ? `${a} ${b}` : a;
}

const vivos = (l) => (l || []).filter((x) => x && !x.deleted);
/** V11: un ingreso fijo no se cuenta si el mismo cliente ya tiene un servicio mensual activo con el mismo valor (±10 %) o nombre. */
const duplicaServicio = (r, lista) => r.tipo === 'ingreso' && lista.some((x) => x !== r && x.tipo === 'servicio' && x.activo !== false && !x.deleted
  && (r.clienteId ? x.clienteId === r.clienteId && (normalizarNombre(x.nombre) === normalizarNombre(r.nombre) || Math.abs(x.valor - r.valor) <= 0.1 * Math.max(x.valor, r.valor)) // mismo cliente y mismo valor (±10 %) o nombre
    : !x.clienteId && normalizarNombre(x.nombre) === normalizarNombre(r.nombre)));
const suma = (l, k) => l.reduce((s, x) => s + x[k], 0);

/** «Fiado», «Arroz», «Arroz y Gaseosa», «Arroz, Gaseosa y 2 más»... según lo que se llevó. */
function textoVenta(p, movs, productos) {
  if (p.fiado) return p.nota ? `Fiado · ${p.nota}` : 'Fiado';
  const lineas = movs.filter((x) => x.prestamoId === p.id);
  const unico = lineas.length ? lineas : [movs.find((x) => x.id === p.ventaId)].filter(Boolean);
  const nombres = unico.map((m) => productos.find((x) => x.id === m.productoId)?.nombre || m.nota).filter(Boolean);
  if (!nombres.length) return 'Venta a crédito';
  if (nombres.length === 1) return nombres[0];
  if (nombres.length <= 3) return `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`;
  return `${nombres[0]}, ${nombres[1]} y ${nombres.length - 2} más`;
}

/** { prestamos, ventas, servicios, totalPrestamos, totalVentas, totalServicios, total } */
export function loQueDebe(datos, clienteId, hoy) {
  const prestamos = []; const ventas = [];
  const movs = vivos(datos.movInventario); const productos = vivos(datos.productos);
  for (const p of vivos(datos.prestamos)) {
    if (p.clienteId !== clienteId || (p.estado && p.estado !== 'activo')) continue;
    const est = estadoPrestamo(p, datos.pagos || [], hoy);
    if (est.cerrado || !(est.saldo > 0)) continue;
    if (p.origen === 'venta' || p.fiado) {
      ventas.push({ id: p.id, saldo: est.saldo, texto: textoVenta(p, movs, productos) });
    } else prestamos.push({ id: p.id, saldo: est.saldo, aCobrarHoy: est.aCobrarHoy });
  }
  const servicios = vivos(datos.serviciosPrestados)
    .filter((s) => s.clienteId === clienteId && s.estado === 'por-cobrar' && s.valor > 0)
    .map((s) => ({ id: s.id, valor: s.valor, descripcion: s.descripcion || 'Servicio', fechaVence: s.fechaVence || null }));
  // Cobros fijos de ingreso ya vencidos o de hoy: los mismos que cuenta quienMeDebe, para que ambas cifras cuadren.
  const fijos = vivos(datos.recurrentes)
    .filter((r) => r.clienteId === clienteId && !duplicaServicio(r, vivos(datos.recurrentes)) && (r.tipo === 'ingreso' || r.tipo === 'servicio') && r.activo !== false && r.valor > 0 && r.proximaFecha && r.proximaFecha <= hoy)
    .map((r) => ({ id: r.id, valor: r.valor, nombre: r.nombre || 'Cobro fijo' }));
  const totalPrestamos = suma(prestamos, 'saldo'); const totalVentas = suma(ventas, 'saldo'); const totalServicios = suma(servicios, 'valor'); const totalFijos = suma(fijos, 'valor');
  return { prestamos, ventas, servicios, fijos, totalPrestamos, totalVentas, totalServicios, totalFijos, total: totalPrestamos + totalVentas + totalServicios + totalFijos };
}

/** '3005550142' -> '300 555 0142'; '+573005550142' -> '+57 300 555 0142'; otros formatos, sin cambio. */
export function formatoTelefono(tel) {
  const t = String(tel ?? '').trim();
  if (!t) return '';
  const d = t.replace(/\D/g, '');
  if (/^\+?[\d\s]+$/.test(t)) {
    if (d.length === 10 && d.startsWith('3') && !t.startsWith('+')) return `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`;
    if (d.length === 12 && d.startsWith('57') && t.startsWith('+')) return `+57 ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}`;
  }
  return t;
}

/** 'https://wa.me/57XXXXXXXXXX?text=...' o null si el número no sirve. */
export function enlaceWhatsApp(telefono, texto) {
  const d = String(telefono || '').replace(/\D/g, '');
  let n = null;
  if (d.length === 10 && d.startsWith('3')) n = '57' + d;
  else if (d.length === 12 && d.startsWith('57')) n = d;
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(texto || '')}` : null;
}

/** El número como se guarda (sin +57 ni 0057) y, si a un celular le faltan o le sobran números, qué decir. Un fijo pasa. */
export function leerCelular(texto) {
  const t = String(texto ?? '').trim();
  const numero = t.replace(/\D/g, '').replace(/^(?:\+|00)\s*57/.test(t) ? /^(?:00)?57/ : /^57(?=3\d{9}$)/, '');
  const mal = numero && (numero.startsWith('3') ? numero.length !== 10 : numero.length < 7);
  return { numero, error: mal ? `Un celular tiene 10 números y este tiene ${numero.length}` : '' };
}

/** Igual, pero sin número válido abre wa.me para elegir el contacto. */
export function enlaceWhatsAppLibre(telefono, texto) {
  return enlaceWhatsApp(telefono, texto) || `https://wa.me/?text=${encodeURIComponent(texto || '')}`;
}

/** Abre la dirección en el mapa del celular. */
export const enlaceMapa = (direccion) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(direccion)}`;

/** Datos de contacto de una fila de cobro: siempre trae WhatsApp (libre si no hay número válido); tel solo si lo hay. */
export function contactoCobro(telefono, texto, clienteId = null) {
  const tel = String(telefono || '').trim();
  const wa = enlaceWhatsApp(tel, texto);
  return { ...(tel ? { tel } : {}), wa: wa || enlaceWhatsAppLibre('', texto), ...(wa ? {} : { waLibre: true }), ...(clienteId ? { clienteId } : {}) };
}

/** Inicio muestra el botón «Vender» solo a quien vende productos (módulo compraventa activo). */
export const mostrarVender = (modulos, productos) => !!modulos?.has?.('compraventa') && (productos || []).some((p) => p && !p.deleted && !p.archivado);

const conRecargo = (recargo) => (recargo > 0 ? `, incluido el recargo de ${formatoPesos(recargo)}` : '');

// Con trato (Don/Doña) se habla de usted; sin trato, de tú. `cuota` = todo lo que toca pagar ahora, con recargo.
export function textoRecordatorio({ nombre, trato = '', cuota, saldo, fecha, hoy: hoyF, cuotas = 1, recargo = 0 }) {
  const u = !!trato, atrasado = !!fecha && !!hoyF && fecha < hoyF;
  const cuando = !fecha || !hoyF || fecha === hoyF ? ' de hoy' : atrasado ? `, atrasado desde el ${formatoCorto(fecha)}` : ` que vence el ${formatoCorto(fecha)}`;
  const que = recargo > 0 && recargo >= cuota ? `${u ? 'su' : 'tu'} recargo pendiente de ${formatoPesos(recargo)}`
    : cuotas > 1 ? `que ${u ? 'debe' : 'debes'} ${cuotas} cuotas por ${formatoPesos(cuota)}${conRecargo(recargo)}${atrasado ? `. La más atrasada es del ${formatoCorto(fecha)}` : ''}`
      : `${u ? 'su' : 'tu'} pago de ${formatoPesos(cuota)}${cuando}${conRecargo(recargo)}`;
  return `Hola ${nombreSaludo(nombre, trato)}, ${u ? 'le' : 'te'} recuerdo ${que}. Saldo pendiente: ${formatoPesos(saldo)}. ¡Gracias!`;
}

/** Cobro de un préstamo, una venta o un fiado. Sin cuotas no se inventa fecha: se cobra el saldo y se nombra la acordada, si la hay. */
function textoCobroPrestamo(p, est, { nombre, trato = '', hoy }) {
  const u = !!trato;
  if (p.fiado || p.abierto) {
    const acordado = p.fechaCobro ? ` ${u ? 'Quedó' : 'Quedaste'} de pagar el ${formatoCorto(p.fechaCobro)}.` : '';
    return `Hola ${nombreSaludo(nombre, trato)}, ${u ? 'le recuerdo su' : 'te recuerdo tu'} ${p.fiado ? 'fiado' : 'saldo'} pendiente: ${formatoPesos(est.saldo)}.${acordado} ¡Gracias!`;
  }
  return textoRecordatorio({ nombre, trato, cuota: pagoSugerido(p, est), saldo: est.saldo, fecha: fechaDeCobro(est, hoy), hoy, cuotas: cuotasQueDebe(est), recargo: est.moraPendiente || 0 });
}

/** Recibo de un abono. `resta` = lo que falta de esa deuda; `total` = todo lo que debe la persona; `est` = estado del préstamo ya con ese abono. */
export function textoAbono({ nombre, trato = '', valor, resta, total = resta, est = null }) {
  const u = !!trato;
  const L = [`Hola ${nombreSaludo(nombre, trato)}, ${u ? 'su' : 'tu'} abono de ${formatoPesos(valor)} fue recibido.`];
  if (resta > 0) L.push(`${u ? 'Le' : 'Te'} resta${resta === 1 ? '' : 'n'} ${formatoPesos(resta)}${cuotasTexto(est)}.`, ...proximoTexto(est, u));
  else L.push(total > 0 ? 'Esa deuda quedó pagada.' : `Con esto ya no ${u ? 'debe' : 'debes'} nada.`);
  if (total > resta) L.push(`En total ${u ? 'debe' : 'debes'} ${formatoPesos(total)}.`);
  return `${L.join(' ')} ¡Gracias!`;
}

/** Aviso del día que no abonó. `debe` = lo de toda la persona (resumenDebe); sin él, lo de ese préstamo. */
export function textoNoAbono({ nombre, trato = '', est, total = est.saldo, debe = { cuotas: cuotasQueDebe(est), valor: est.aCobrarHoy, recargo: est.moraPendiente || 0 } }) {
  const u = !!trato;
  const n = debe.cuotas;
  const cuotas = n > 0 ? ` ${u ? 'Debe' : 'Debes'} ${n} cuota${n === 1 ? '' : 's'} por ${formatoPesos(debe.valor)}${conRecargo(debe.recargo)}.` : '';
  return `Hola ${nombreSaludo(nombre, trato)}, hoy no recibimos ${u ? 'su' : 'tu'} abono.${cuotas} Saldo total: ${formatoPesos(total)}. ¡Gracias!`;
}

const conCuotas = (est) => (est?.cuotas?.length > 1 ? est : null);
const cuotasTexto = (est) => (conCuotas(est) ? ` (${est.cuotasPendientes} cuota${est.cuotasPendientes === 1 ? '' : 's'})` : '');
function proximoTexto(est, u) {
  if (!est) return [];
  if (est.cuotasVencidas > 0) return conCuotas(est) ? [`${u ? 'Tiene' : 'Tienes'} ${est.cuotasVencidas} cuota${est.cuotasVencidas === 1 ? '' : 's'} atrasada${est.cuotasVencidas === 1 ? '' : 's'}.`] : [];
  if (est.cuotaHoy?.faltante > 0) return [`Hoy ${u ? 'le' : 'te'} faltan ${formatoPesos(est.cuotaHoy.faltante)} de la cuota.`];
  return est.proximaCuota?.fecha ? [`${u ? 'Su' : 'Tu'} próximo pago es el ${formatoCorto(est.proximaCuota.fecha)}, de ${formatoPesos(est.proximaCuota.faltante)}.`] : [];
}

/** Fecha de la cuota que se cobra: la más vieja sin pagar, o la próxima. */
export function fechaDeCobro(est, hoyF) {
  return est.cuotas.find((q) => q.estado === 'vencida' || q.estado === 'hoy')?.fecha || est.proximaCuota?.fecha || hoyF;
}

/** W25: ids de fotos vivas cuyo cliente ya no existe (borrado). `esperando` = clientes recién borrados que aún se pueden deshacer. */
export function fotosHuerfanas(datos, esperando = []) {
  const vivos = new Set([...(datos.clientes || []), ...(datos.productos || [])].map((c) => c.id));
  return (datos.fotos || []).filter((f) => { const de = f.clienteId || f.productoId; return de && !vivos.has(de) && !esperando.includes(de); }).map((f) => f.id);
}

// ---------- Mi ruta: orden propio de los clientes (ajustes.rutaOrden) ----------

/** Ordena por la ruta; quien no está en ella queda al final, por nombre. */
export function ordenarPorRuta(lista, rutaOrden, idDe = (x) => x.id, nombreDe = (x) => x.nombre) {
  const pos = new Map((rutaOrden || []).map((id, i) => [id, i]));
  const de = (x) => pos.get(idDe(x)) ?? Infinity;
  return [...lista].sort((a, b) => (de(a) === de(b) ? String(nombreDe(a) || '').localeCompare(String(nombreDe(b) || ''), 'es') : de(a) - de(b)));
}

/** Clientes que hoy deben algún préstamo o venta, en el orden de la ruta. */
export function clientesEnRuta(datos, hoy) {
  const deben = new Set(vivos(datos.prestamos).filter((p) => (p.estado || 'activo') === 'activo' && estadoPrestamo(p, datos.pagos || [], hoy).saldo > 0).map((p) => p.clienteId));
  return ordenarPorRuta(vivos(datos.clientes).filter((c) => deben.has(c.id)).map((c) => ({ id: c.id, nombre: c.nombre, barrio: String(c.direccion || '').trim() })), datos.ajustes?.rutaOrden);
}

export function moverEnRuta(lista, desde, hasta) {
  const out = [...lista];
  const [x] = out.splice(desde, 1);
  out.splice(Math.max(0, Math.min(out.length, hasta)), 0, x);
  return out;
}

/** «Cra 45 #12-30, Boston» → «boston»: lo que va después del último número o, si no hay nada, antes de la calle. */
export function barrioDe(direccion) {
  const t = normalizarNombre(direccion || '').replace(/[.,;]/g, ' ').replace(/\bbarrio\b/g, ' ')
    // El apartamento y las señas no son el barrio: «Laureles apto 5», «Boston, al lado de la tienda».
    .replace(/\b(?:(?:apto|apt|apartamento|piso|casa|interior|int|torre|bloque|local|oficina|etapa)\s*#?\s*\d+[a-z]?|(?:\d+\w*|primer|segundo|tercer|cuarto|quinto)\s+piso)\b/g, ' ')
    .replace(/(\S)\s+(?:al lado|al frente|frente a|diagonal al?|cerca|detras|junto a|encima|esquina)\b.*$/, '$1').replace(/\s+/g, ' ').trim();
  return t.replace(/^.*\d\S*/, '').trim()
    || t.replace(/\b(calle|cll?|carrera|cra|kra?|cr|diagonal|diag|dg|transversal|transv|tv|avenida|av|manzana|mz)\b.*$/, '').trim() || t;
}

/** Junta los del mismo barrio sin cambiar el orden entre ellos; los sin barrio van al final. */
export function agruparPorBarrio(lista) {
  const k = (x) => barrioDe(x.barrio);
  return [...lista].sort((a, b) => !k(a) - !k(b) || k(a).localeCompare(k(b), 'es'));
}

/** Guarda el orden nuevo sin perder el puesto de quien hoy no debe (puede volver a deber). */
export function unirRuta(anterior, visibles) {
  const nuevos = new Set(visibles);
  const cola = [...visibles];
  const out = (anterior || []).map((id) => (nuevos.has(id) ? cola.shift() : id));
  return [...new Set([...out, ...cola].filter(Boolean))];
}

/** Cobros pendientes de un cliente que no son préstamos: servicios por cobrar y servicios mensuales. */
export function cobrosDelCliente(datos, clienteId) {
  const servicios = vivos(datos.serviciosPrestados)
    .filter((s) => s.clienteId === clienteId && s.estado === 'por-cobrar' && s.valor > 0)
    .map((s) => ({ id: s.id, valor: s.valor, descripcion: s.descripcion || 'Servicio' }));
  const recurrentes = vivos(datos.recurrentes)
    .filter((r) => (r.tipo === 'servicio' || r.tipo === 'ingreso') && r.clienteId === clienteId && r.valor > 0 && r.activo !== false)
    .map((r) => ({ id: r.id, nombre: r.nombre || 'Servicio mensual', valor: r.valor }));
  return { servicios, recurrentes, total: suma(servicios, 'valor') + suma(recurrentes, 'valor') };
}

// ---------- Cobranza: quién me debe, historial y estado de cuenta ----------

const plural = (n) => (n === 1 ? '' : 's');
const hace = (n) => `hace ${n} día${plural(n)}`;

/** Quién me debe: una fila por persona con todo lo suyo, la más atrasada primero. */
export function quienMeDebe(datos, hoy) {
  const clientes = vivos(datos.clientes);
  const personas = new Map();
  const persona = (clave, clienteId, nombre, tel) => {
    if (!personas.has(clave)) personas.set(clave, { clave, clienteId, nombre, tel, total: 0, vencido: 0, diasAtraso: 0, fechaMasAntigua: null, items: [] });
    return personas.get(clave);
  };
  const doCliente = (id) => {
    const c = clientes.find((x) => x.id === id);
    const p = persona(id || 'sin-cliente', id || null, c?.nombre || 'Sin nombre', c?.telefono ? String(c.telefono) : null); p.trato = c?.trato || ''; return p;
  };
  const movs = vivos(datos.movInventario); const productos = vivos(datos.productos);
  for (const p of vivos(datos.prestamos)) {
    if (p.estado && p.estado !== 'activo') continue;
    const est = estadoPrestamo(p, datos.pagos || [], hoy);
    if (est.cerrado || !(est.saldo > 0)) continue;
    const tipo = p.fiado ? 'fiado' : p.origen === 'venta' ? 'venta' : 'prestamo';
    const abierto = p.fiado === true || p.abierto === true; // cuenta abierta: solo se atrasa si tiene fecha de pago
    const fcobro = abierto ? (p.fechaCobro || null) : null;
    const atrasoAbierto = fcobro && fcobro < hoy ? Math.max(0, diasEntre(fcobro, hoy)) : 0;
    const quien = doCliente(p.clienteId);
    quien.items.push({
      tipo, id: p.id, aviso: textoCobroPrestamo(p, est, { nombre: quien.nombre, trato: quien.trato, hoy }), recargo: est.moraPendiente || 0, texto: tipo === 'prestamo' ? 'Préstamo' : textoVenta(p, movs, productos), saldo: est.saldo,
      fecha: abierto ? fcobro : fechaDeCobro(est, hoy), diasAtraso: abierto ? atrasoAbierto : est.diasAtraso || 0,
      vencido: abierto ? (atrasoAbierto > 0 ? est.saldo : 0) : est.vencido > 0 ? est.vencido + (est.moraPendiente || 0) : 0, ruta: `prestamo?id=${p.id}`,
      noPagoHoy: !abierto && est.marcaHoy?.tipo === 'nopago' && est.vencido > 0,
      // Cuántos pagos faltan y cuánto vence en la próxima fecha (para no parecer que ese día vence todo).
      pagos: abierto ? 1 : est.cuotas.filter((c) => c.faltante > 0).length,
      proximo: abierto ? est.saldo : est.proximaCuota?.faltante,
      promesa: promesaVigente(p, datos.pagos, hoy),
    });
  }
  // Cobros fijos de ingreso (honorarios, arriendos) que ya tocaba recibir y no se han marcado.
  const todosFijos = vivos(datos.recurrentes);
  for (const r of todosFijos) {
    if ((r.tipo !== 'ingreso' && r.tipo !== 'servicio') || r.activo === false || !(r.valor > 0) || !r.proximaFecha || r.proximaFecha > hoy || duplicaServicio(r, todosFijos)) continue;
    const nombre = r.nombre || 'Cobro fijo';
    const dias = Math.max(0, diasEntre(r.proximaFecha, hoy));
    (r.clienteId ? doCliente(r.clienteId) : persona(`fijo:${normalizarNombre(nombre)}`, null, nombre, null)).items.push({
      tipo: 'fijo', id: r.id, texto: nombre, saldo: r.valor, fecha: r.proximaFecha, diasAtraso: dias,
      vencido: r.proximaFecha < hoy ? r.valor : 0, ruta: r.clienteId ? `cliente?id=${r.clienteId}` : 'agenda',
    });
  }
  for (const s of vivos(datos.serviciosPrestados)) {
    if (s.estado !== 'por-cobrar' || !(s.valor > 0)) continue;
    const fecha = s.fechaVence || s.fecha;
    // Sin fecha de cobro no hay atraso: el servicio solo está «por cobrar».
    const dias = s.fechaVence ? Math.max(0, diasEntre(s.fechaVence, hoy)) : 0;
    doCliente(s.clienteId).items.push({
      tipo: 'servicio', id: s.id, descripcion: s.descripcion || '', texto: `Servicio ${s.descripcion || ''}`.trim(), saldo: s.valor, fecha,
      diasAtraso: dias, vencido: dias > 0 ? s.valor : 0, ruta: s.clienteId ? `cliente?id=${s.clienteId}` : 'servicios',
    });
  }
  for (const c of vivos(datos.comisiones)) {
    if (c.estado !== 'por-cobrar' || !(c.valor > 0)) continue;
    const nombre = String(c.deQuien || '').trim() || 'Comisión';
    const dias = c.fechaVence ? Math.max(0, diasEntre(c.fechaVence, hoy)) : 0;
    persona(`com:${normalizarNombre(nombre)}`, null, nombre, null).items.push({
      tipo: 'comision', id: c.id, texto: `Comisión ${c.descripcion || ''}`.trim(), saldo: c.valor, fecha: c.fechaVence || c.fecha,
      diasAtraso: dias, vencido: dias > 0 ? c.valor : 0, ruta: 'comisiones',
    });
  }
  const lista = [...personas.values()].filter((x) => x.items.length);
  for (const x of lista) {
    x.items.sort((a, b) => b.diasAtraso - a.diasAtraso || b.saldo - a.saldo);
    x.total = suma(x.items, 'saldo'); x.vencido = suma(x.items, 'vencido');
    x.diasAtraso = Math.max(...x.items.map((i) => i.diasAtraso));
    x.fechaMasAntigua = x.items.map((i) => i.fecha).filter(Boolean).sort()[0] || null;
  }
  lista.sort((a, b) => b.diasAtraso - a.diasAtraso || b.total - a.total);
  return {
    total: suma(lista, 'total'), vencido: suma(lista, 'vencido'), personas: lista,
    // Cobros fijos (iguala, arriendo) que tocan hoy o ya vencieron: Servicios los muestra aparte.
    fijosPorCobrar: lista.reduce((n, x) => n + suma(x.items.filter((i) => i.tipo === 'fijo'), 'saldo'), 0),
    fijosHoy: lista.reduce((n, x) => n + suma(x.items.filter((i) => i.tipo === 'fijo' && i.fecha === hoy), 'saldo'), 0),
    nVencidos: lista.reduce((n, x) => n + x.items.filter((i) => i.vencido > 0).length, 0),
  };
}

/** Cuotas que debe a hoy y cuánto suman (con recargo), y el próximo pago que viene. Las cuentas sin cuotas no cuentan como cuota. */
export function resumenDebe(datos, clienteId, hoyF) {
  let cuotas = 0; let valor = 0; let recargo = 0; let proximo = null;
  for (const p of vivos(datos.prestamos)) {
    if (p.clienteId !== clienteId || p.estado !== 'activo') continue;
    const est = estadoPrestamo(p, datos.pagos || [], hoyF);
    if (est.cerrado || !(est.saldo > 0)) continue;
    const abierta = p.abierto === true || p.fiado === true;
    if (!abierta) { cuotas += cuotasQueDebe(est); valor += est.aCobrarHoy; recargo += est.moraPendiente || 0; }
    const q = abierta ? (p.fechaCobro >= hoyF ? { fecha: p.fechaCobro, faltante: est.saldo } : null) : est.cuotas.find((c) => c.faltante > 0 && c.fecha >= hoyF && c.estado !== 'vencida');
    if (q && (!proximo || q.fecha < proximo.fecha)) proximo = { fecha: q.fecha, valor: q.faltante };
    else if (q && q.fecha === proximo.fecha) proximo.valor += q.faltante;
  }
  return { cuotas, valor, recargo, proximo };
}

/** Línea de «al día» de una persona sin atraso. Nunca «próximo cobro» con la fecha en que se fió. */
export function lineaAlDia(persona, hoyF) {
  if (persona.items.some((i) => i.noPagoHoy)) return 'No pagó hoy';
  const prox = persona.items.map((i) => i.fecha).filter((f) => f && f >= hoyF).sort()[0] || null;
  if (prox === hoyF) return 'Al día · vence hoy';
  if (prox) {
    const monto = suma(persona.items.filter((i) => i.fecha === prox).map((i) => ({ v: i.proximo ?? i.saldo })), 'v');
    const pagos = persona.items.filter((i) => i.fecha && i.fecha >= prox).reduce((n, i) => n + (i.pagos || 1), 0);
    if (pagos > 1 && monto < persona.total) return `Próximo: ${formatoPesos(monto)} el ${formatoCorto(prox)} · ${pagos} pagos`;
    return `Al día · próximo cobro ${formatoCorto(prox)}`;
  }
  return persona.items.some((i) => i.tipo === 'fiado' && !i.fecha) ? 'Fiado · sin fecha de pago' : 'Al día';
}

/** Texto de WhatsApp para cobrar lo más urgente de una persona de quienMeDebe. */
export function textoCobroPersona(persona, hoyF) {
  const it = persona.items[0];
  const tr = persona.trato || ''; const u = !!tr; const saludo = nombreSaludo(persona.nombre, tr);
  if (!it) return `Hola ${saludo}`;
  if (persona.items.length > 1) {
    const total = persona.total ?? suma(persona.items, 'saldo');
    const prox = persona.items.map((i) => i.fecha).filter((f) => f && f >= hoyF).sort()[0];
    const masAtrasado = it.diasAtraso > 0 && it.texto ? ` (lo más atrasado: ${it.texto} por ${formatoPesos(it.vencido || it.saldo)}${conRecargo(it.recargo)})`
      : prox && !persona.items.some((i) => i.diasAtraso > 0) ? ` (próximo pago ${prox === hoyF ? 'hoy' : `el ${formatoCorto(prox)}`})` : '';
    return `Hola ${saludo}, ${u ? 'le recuerdo que su' : 'te recuerdo que tu'} saldo total es ${formatoPesos(total)}${masAtrasado}. ¡Gracias!`;
  }
  if (it.tipo === 'servicio' || it.tipo === 'comision' || it.tipo === 'fijo') {
    return textoCobroServicio({ nombre: persona.nombre, trato: tr, descripcion: it.texto.replace(/^Servicio\s*/, '') || 'el servicio', valor: it.saldo, fecha: it.fecha, hoy: hoyF });
  }
  return it.aviso;
}

export function textoCobroServicio({ nombre, trato = '', descripcion, valor, fecha, hoy: hoyF }) {
  const cuando = !fecha || !hoyF ? '' : fecha < hoyF ? `, que venció el ${formatoCorto(fecha)}` : `, que vence el ${formatoCorto(fecha)}`;
  return `Hola ${nombreSaludo(nombre, trato)}, ${trato ? 'le recuerdo' : 'te recuerdo'} el pago de ${descripcion} por ${formatoPesos(valor)}${cuando}. ¡Gracias!`;
}

/** Todo lo que pasó con un cliente, de lo más nuevo a lo más viejo. `palabra` = cómo se llama aquí vender a crédito. */
export function historialCliente(datos, clienteId, { palabra = 'venta a crédito' } = {}) {
  const out = [];
  const movs = vivos(datos.movInventario); const productos = vivos(datos.productos);
  const propios = vivos(datos.prestamos).filter((p) => p.clienteId === clienteId);
  const porId = new Map(propios.map((p) => [p.id, p]));
  for (const p of propios) {
    const venta = p.fiado || p.origen === 'venta';
    out.push({
      fecha: p.fechaInicio, tipo: venta ? 'venta' : 'prestamo', valor: venta || p.importado ? p.totalDevolver : p.entregado ?? p.totalDevolver,
      texto: p.fiado ? (p.nota ? `Fiado · ${p.nota}` : 'Fiado') : venta ? `Venta a crédito: ${textoVenta(p, movs, productos)}` : p.importado ? 'Ya te debía' : 'Préstamo entregado',
    });
  }
  for (const g of vivos(datos.pagos)) {
    const p = porId.get(g.prestamoId);
    if (!p || g.tipo !== 'pago') continue;
    out.push({ fecha: g.fecha, tipo: 'abono', valor: g.valor, texto: p.fiado ? 'Abono a la cuenta' : p.origen === 'venta' ? `Abono a ${palabra}` : 'Abono a préstamo' });
  }
  for (const s of vivos(datos.serviciosPrestados)) {
    if (s.clienteId !== clienteId) continue;
    if (!s.abonoDe) out.push({ fecha: s.fecha, tipo: 'servicio', valor: s.valorOriginal ?? s.valor, texto: `Servicio: ${s.descripcion || 'Servicio'}` });
    // V37: lo que entra de un servicio se llama siempre «Abono».
    if (s.estado === 'cobrado' && s.fechaCobro) out.push({ fecha: s.fechaCobro, tipo: 'cobro', valor: s.valor, texto: `Abono: ${s.descripcion || 'Servicio'}` });
  }
  return out.filter((x) => x.fecha).sort((a, b) => b.fecha.localeCompare(a.fecha));
}

/** Lo facturado y lo cobrado a un cliente en el año de hoy. */
export function resumenAnualCliente(datos, clienteId, hoyF) {
  const anio = String(hoyF).slice(0, 4);
  const h = historialCliente(datos, clienteId).filter((x) => x.fecha.startsWith(anio));
  const dePrestamos = vivos(datos.prestamos).filter((p) => p.clienteId === clienteId && String(p.fechaInicio || '').startsWith(anio));
  const facturado = suma(h.filter((x) => x.tipo === 'servicio'), 'valor') + suma(dePrestamos, 'totalDevolver') - suma(dePrestamos, 'arrastre'); // el arrastre ya se contó en el préstamo viejo
  const soloPrestamos = dePrestamos.length > 0 && dePrestamos.every((p) => !p.fiado && p.origen !== 'venta') && !h.some((x) => x.tipo === 'servicio' || x.tipo === 'venta');
  return { facturado, soloPrestamos, prestado: suma(dePrestamos, 'entregado'), cobrado: suma(h.filter((x) => x.tipo === 'abono' || x.tipo === 'cobro'), 'valor') };
}

/** Texto para mandar por WhatsApp: lo que debe y lo que ha pagado este año (máx. 5 pagos). Con trato se habla de usted. */
export function textoEstadoCuenta(datos, clienteId, hoyF, { palabra } = {}) {
  const c = vivos(datos.clientes).find((x) => x.id === clienteId);
  const p = quienMeDebe(datos, hoyF).personas.find((x) => x.clienteId === clienteId);
  const anio = String(hoyF).slice(0, 4);
  const pagos = historialCliente(datos, clienteId, { palabra }).filter((x) => (x.tipo === 'abono' || x.tipo === 'cobro') && x.fecha.startsWith(anio));
  const u = !!c?.trato;
  const L = [`Hola, ${nombreSaludo(c?.nombre, c?.trato)}, este es ${u ? 'su' : 'tu'} estado de cuenta al ${formatoCorto(hoyF)}:`];
  if (p) {
    L.push(u ? 'Debe:' : 'Debes:');
    for (const i of p.items) L.push(lineaEstado(datos, i, hoyF, u));
    L.push(`Total que ${u ? 'debe' : 'debes'}: ${formatoPesos(p.total)}`);
  } else L.push(`No ${u ? 'tiene' : 'tienes'} saldos pendientes.`);
  if (pagos.length) {
    L.push(`Pagos recibidos este año: ${formatoPesos(suma(pagos, 'valor'))}`);
    for (const g of pagos.slice(0, 5)) L.push(`• ${formatoCorto(g.fecha)}: ${formatoPesos(g.valor)}`);
  }
  L.push('¡Gracias!');
  return L.join('\n');
}

// Una línea por deuda. Los préstamos (y ventas a crédito) dicen además lo abonado, lo que resta y las cuotas que debe.
function lineaEstado(datos, i, hoyF, u) {
  const venció = i.diasAtraso > 0 ? ` (atrasado ${i.diasAtraso} día${plural(i.diasAtraso)})` : '';
  const pr = ['prestamo', 'venta', 'fiado'].includes(i.tipo) && vivos(datos.prestamos).find((x) => x.id === i.id);
  if (!pr) return `• ${i.tipo === 'servicio' && i.descripcion ? i.descripcion : i.texto}: ${formatoPesos(i.saldo)}${venció}`;
  const abonado = suma(vivos(datos.pagos).filter((g) => g.prestamoId === pr.id && g.tipo === 'pago'), 'valor');
  const est = estadoPrestamo(pr, datos.pagos || [], hoyF);
  const n = pr.abierto === true || pr.fiado === true ? 0 : cuotasQueDebe(est);
  const cuotas = n > 0 ? ` ${u ? 'Debe' : 'Debes'} ${n} cuota${plural(n)} (${formatoPesos(est.aCobrarHoy)}${conRecargo(est.moraPendiente)}).` : '';
  const que = pr.importado ? 'Deuda anterior' : `${i.texto} del ${formatoCorto(pr.fechaInicio)}`; // venía de antes: ni esa fecha ni «abonaste $0» son ciertos
  const cambios = `${est.moraCausada > 0 ? `recargo por atraso ${formatoPesos(est.moraCausada)}, ` : ''}${est.descontado > 0 ? `descuento ${formatoPesos(est.descontado)}, ` : ''}`; // sin esto, lo que resta no se entendería
  return `• ${que}: ${pr.importado && !abonado ? '' : `${u ? 'abonó' : 'abonaste'} ${formatoPesos(abonado)}, `}${cambios}restan ${formatoPesos(i.saldo)}${venció}.${cuotas}`;
}
