// «¿Qué pasó?» y las hojas de préstamo, abono, gasto y entrada. Aquí se decide qué hoja corrige cada cosa anotada.
import * as store from '../data/store.js';
import { html, $, delegar, toast, confirmar, boton, fila, campoTexto, campoDinero, campoFecha } from '../ui/ui.js';
import { elegirCuenta } from '../ui/saldo.js';
import { formatoPesos, formatoMiles } from '../core/dinero.js';
import { hoy, sumarDias, esFechaValida, formatoFecha } from '../core/fechas.js';
import { normalizarPrestamo, validarPrestamo, validarPago, crearPago, estadoPrestamo } from '../core/prestamos.js';
import { quienMeDebe, loQueDebe, textoAbono, enlaceWhatsAppLibre } from '../core/clientes.js';
import { estadoProducto } from '../core/inventario.js';
import {
  pausa, hojaForm, alEnviar, hayErrores, pieForm, campoCuenta, campoPersona, conectarPersona, erroresPersona, guardarPersona,
  enLote, avisoConDeshacer,
} from './comun.js';
import { buscador, conNombre, conectarBuscador } from './inicio.js';
import { abrirVenta, abrirCompra } from './inventario.js';

// ---------- Piezas comunes ----------

// No va en .datos: ahí el valor no se parte, y un nombre largo sí debe partirse.
export const fijo = (rotulo, valor) => html`<div><p class="texto-2 pequeno">${rotulo}</p><p class="negrita">${valor}</p></div>`;
export const campoDia = (valor) => campoFecha({ nombre: 'fecha', etiqueta: 'Fecha', valor: valor || hoy(), max: hoy() });
export const errorFecha = (f) => (!esFechaValida(f) ? 'Elige una fecha válida' : f > hoy() ? 'La fecha no puede ser futura' : '');
export const esPlata = (n) => Number.isInteger(n) && n > 0;
const nombreDe = (clienteId) => store.datos().clientes.find((c) => c.id === clienteId)?.nombre || 'Sin nombre';
const abonosDe = (prestamoId) => store.datos().pagos.filter((g) => g.prestamoId === prestamoId);

/** Lo anotado que sigue vivo, o null (con aviso) si ya se borró. */
export function vivo(col, id) {
  const r = store.obtener(col, id);
  if (r && !r.deleted) return r;
  toast('Eso ya no está anotado', { tipo: 'error' });
  return null;
}

/**
 * Hoja con formulario. guardar(valores, form) devuelve la función que se corre ya cerrada (el aviso), o nada para dejarla abierta.
 * borrar = { mensaje, hacer } ; hacer devuelve cómo deshacer, o null si no se puede.
 */
export function hojaAnotar({ titulo, campos, borrar }, { conectar, guardar }) {
  return hojaForm({ titulo, contenido: html`<form class="pila" novalidate>${campos}${pieForm(!!borrar)}</form>` }, (el, cerrar) => {
    const form = $('form', el);
    conectar?.(form);
    alEnviar(form, async (v) => {
      const despues = await guardar(v, form);
      if (!despues) return;
      await pausa(); // por si se abrió la pregunta de la cuenta
      cerrar();
      despues();
    });
    $('[data-borrar]', form)?.addEventListener('click', async () => {
      if (!await confirmar({ titulo: '¿Borrar?', mensaje: borrar.mensaje, aceptar: 'Borrar', peligro: true })) return;
      await pausa();
      try {
        const deshacer = await borrar.hacer();
        if (!deshacer) return;
        cerrar();
        avisoConDeshacer('Borrado', deshacer);
      } catch (e) { console.error('Borrar:', e?.message); toast('No se pudo borrar. Intenta de nuevo', { tipo: 'error' }); }
    });
  });
}

/** La deuda se va con sus abonos y con la salida de inventario, si la tenía. */
export const borrarDeuda = (id) => enLote(async (l) => {
  for (const g of abonosDe(id)) await l.borrar('pagos', g.id);
  for (const m of store.datos().movInventario.filter((x) => x.prestamoId === id)) await l.borrar('movInventario', m.id);
  await l.borrar('prestamos', id);
});

/** Lo que no se puede al corregir una deuda que ya tiene abonos. */
export function erroresAbonada(prestamoId, total, fecha) {
  const abonos = abonosDe(prestamoId);
  const abonado = abonos.reduce((s, g) => s + g.valor, 0);
  const primero = abonos.map((g) => g.fecha).sort()[0];
  const e = {};
  if (total < abonado) e.total = `Ya te abonó ${formatoPesos(abonado)}: no puede quedar en menos`;
  if (primero && fecha > primero) e.fecha = `No puede ser después del primer abono (${formatoFecha(primero)})`;
  return e;
}

// ---------- ¿Qué pasó? ----------

const OPCIONES = [
  ['Presté', () => abrirPrestamo()],
  ['Me abonaron', () => abrirAbono()],
  ['Vendí', () => abrirVenta()],
  ['Compré mercancía', () => abrirCompra()],
  ['Gasté', () => abrirMovimiento({ tipo: 'gasto' })],
  ['Me entró plata', () => abrirMovimiento({ tipo: 'ingreso' })],
];

export async function abrirRegistrar() {
  const i = await hojaForm({
    titulo: '¿Qué pasó?',
    contenido: html`<div class="opciones">${OPCIONES.map(([t], n) => boton(t, { variante: 'secundario', attrs: { 'data-que': n } }))}</div>`,
  }, (el, cerrar) => delegar(el, 'click', '[data-que]', (ev, b) => cerrar(b.dataset.que)));
  if (i === null) return;
  await pausa(60);
  OPCIONES[i][1]();
}

export function corregir({ col, id }) {
  const r = vivo(col, id);
  if (!r) return;
  if (col === 'pagos') abrirAbono({ pagoId: id });
  else if (col === 'prestamos') { if (r.origen === 'venta') abrirVenta({ col, id }); else abrirPrestamo({ id }); }
  else if (col === 'movimientos') { if (r.venta) abrirVenta({ col, id }); else abrirMovimiento({ tipo: r.tipo, id }); }
  else if (r.tipo === 'venta') abrirVenta({ col, id });
  else if (r.tipo === 'compra') abrirCompra({ id });
  else borrarCorreccion(r);
}

async function borrarCorreccion({ id, productoId, unidades }) {
  if (!await confirmar({ titulo: '¿Borrar esta corrección?', mensaje: `Con ella ${unidades > 0 ? 'sumaste' : 'quitaste'} ${Math.abs(unidades)}.`, aceptar: 'Borrar', peligro: true })) return;
  const d = store.datos();
  const p = d.productos.find((x) => x.id === productoId);
  if (p && estadoProducto(p, d.movInventario.filter((m) => m.id !== id)).minUnidades < Math.min(0, estadoProducto(p, d.movInventario).minUnidades)) {
    toast('Ya vendiste más unidades que esas', { tipo: 'error' });
    return;
  }
  try { avisoConDeshacer('Borrado', await enLote((l) => l.borrar('movInventario', id))); }
  catch (e) { console.error('Borrar:', e?.message); toast('No se pudo borrar. Intenta de nuevo', { tipo: 'error' }); }
}

// ---------- Presté ----------

export function abrirPrestamo({ id } = {}) {
  const p = id ? vivo('prestamos', id) : null;
  if (id && !p) return null;
  const antes = p && { ...p };
  return hojaAnotar({
    titulo: p ? 'Corregir préstamo' : 'Presté',
    campos: html`
      ${p ? fijo('Persona', nombreDe(p.clienteId)) : campoPersona('¿A quién?')}
      ${campoDinero({ nombre: 'entregado', etiqueta: '¿Cuánto le prestaste?', valor: antes?.entregado })}
      ${campoDinero({ nombre: 'total', etiqueta: '¿Cuánto te va a pagar en total?', valor: antes && antes.totalDevolver !== antes.entregado ? antes.totalDevolver : '', ayuda: 'Con tu ganancia. Vacío: lo mismo que le prestaste.' })}
      ${campoCuenta({ etiqueta: '¿De dónde salió la plata?', valor: antes ? (antes.importado ? '' : antes.cuentaId) : 'cta-efectivo', otra: 'Ya se la había prestado' })}
      ${campoFecha({ nombre: 'fechaCobro', etiqueta: '¿Cuándo te paga? (opcional)', valor: antes?.fechaCobro || '' })}
      ${campoDia(antes?.fechaInicio)}`,
    borrar: p && {
      mensaje: `Se borra esta deuda y sus abonos. La plata de los abonos sale de tu cuenta${antes.importado ? '' : ' y lo que prestaste vuelve a ella'}.`,
      hacer: () => borrarDeuda(id),
    },
  }, {
    conectar: (form) => { if (!p) conectarPersona(form); },
    guardar: async (v, form) => {
      const total = v.total ?? v.entregado;
      const e = p ? {} : erroresPersona(v);
      if (!esPlata(v.entregado)) e.entregado = 'Escribe cuánto le prestaste';
      else if (!esPlata(total)) e.total = 'Escribe cuánto te va a pagar';
      else if (total < v.entregado) e.total = 'No puede ser menos de lo que le prestaste';
      if (errorFecha(v.fecha)) e.fecha = errorFecha(v.fecha);
      else if (v.fechaCobro && !(esFechaValida(v.fechaCobro) && v.fechaCobro >= v.fecha)) e.fechaCobro = 'No puede ser antes de la fecha del préstamo';
      if (p && !e.total && !e.fecha) Object.assign(e, erroresAbonada(id, total, v.fecha));
      if (hayErrores(form, e)) return null;

      let cuentaId = v.cuentaId || null;
      if (cuentaId) {
        cuentaId = await elegirCuenta({ cuentaId, valor: v.entregado, anterior: antes && !antes.importado && antes.cuentaId === cuentaId ? antes.entregado : 0 });
        if (!cuentaId) return null;
      }
      const campos = normalizarPrestamo({
        clienteId: antes?.clienteId || 'nuevo', entregado: v.entregado, totalDevolver: total, numCuotas: 1, valorCuota: total, frecuencia: 'mensual',
        fechaInicio: v.fecha, fechaPrimeraCuota: v.fechaCobro || sumarDias(v.fecha, 30), fechaCobro: v.fechaCobro || null, abierto: true,
        saltar: 'ninguno', mora: { porcentaje: 0, base: 'saldo', periodicidad: 'mensual' }, parcial: 'pendiente', exceso: 'adelanta',
        cuentaId, importado: cuentaId ? null : true,
      });
      if (hayErrores(form, validarPrestamo(campos).errores)) return null;
      const deshacer = await enLote(async (l) => {
        if (!p) { await l.crear('prestamos', { ...campos, clienteId: await guardarPersona(l, v) }); return; }
        const { entregado, totalDevolver, valorCuota, fechaInicio, fechaPrimeraCuota, fechaCobro, importado } = campos;
        await l.cambiar('prestamos', id, { entregado, totalDevolver, valorCuota, fechaInicio, fechaPrimeraCuota, fechaCobro, cuentaId, importado });
      });
      return () => avisoConDeshacer(p ? 'Guardado' : 'Préstamo anotado', deshacer);
    },
  });
}

// ---------- Me abonaron ----------

// Elegir de una lista: devuelve el valor de la fila tocada, o null.
async function elegir(titulo, filas, clave) {
  const r = await hojaForm({
    titulo,
    contenido: html`<div class="pila">${buscador(clave, filas.length)}<div class="lista">${filas.map((f) => conNombre(f.titulo, fila({ titulo: f.titulo, derecha: f.derecha, attrs: { 'data-valor': f.valor } })))}</div></div>`,
  }, (el, cerrar) => {
    conectarBuscador(el, clave);
    delegar(el, 'click', '[data-valor]', (ev, b) => cerrar(b.dataset.valor));
  });
  if (r !== null) await pausa(60);
  return r;
}

/** Lo que dice el mensaje de WhatsApp de un abono ya anotado. */
function recibo(prestamoId, valor) {
  const d = store.datos(), h = hoy();
  const p = d.prestamos.find((x) => x.id === prestamoId);
  const c = d.clientes.find((x) => x.id === p?.clienteId);
  const total = loQueDebe(d, p?.clienteId, h).total;
  const resta = p ? estadoPrestamo(p, d.pagos, h).saldo : 0;
  return { total, url: enlaceWhatsAppLibre(c?.telefono, textoAbono({ nombre: c?.nombre || '', valor, resta, total, est: null })) };
}

export async function abrirAbono({ clienteId, pagoId } = {}) {
  let pago = null, prestamoId;
  if (pagoId) {
    const g = vivo('pagos', pagoId);
    if (!g) return;
    pago = { ...g };
    prestamoId = pago.prestamoId;
  } else {
    let quien = clienteId;
    if (!quien) {
      const { personas } = quienMeDebe(store.datos(), hoy());
      if (!personas.length) { toast('Nadie te debe todavía'); return; }
      quien = await elegir('¿Quién te abonó?', personas.map((p) => ({ valor: p.clienteId, titulo: p.nombre, derecha: formatoPesos(p.total) })), 'abonan');
      if (quien === null) return;
    }
    const d = store.datos(), h = hoy();
    const deudas = d.prestamos.filter((p) => p.clienteId === quien).map((p) => ({ p, saldo: estadoPrestamo(p, d.pagos, h).saldo })).filter((x) => x.saldo > 0);
    if (!deudas.length) { toast('Ya no debe nada'); return; }
    prestamoId = deudas.length === 1 ? deudas[0].p.id : await elegir('¿De cuál abonó?', deudas.map(({ p, saldo }) => ({
      valor: p.id, titulo: `${p.origen === 'venta' ? p.nota || 'Lo que se llevó' : 'Préstamo'} · ${formatoFecha(p.fechaInicio)}`, derecha: `Faltan ${formatoPesos(saldo)}`,
    })), 'deudas');
    if (prestamoId === null) return;
  }
  const p = vivo('prestamos', prestamoId);
  if (!p) return;
  const d = store.datos();
  // «Todo» = lo que falta sin contar el abono que se está corrigiendo.
  const falta = estadoPrestamo(p, d.pagos.filter((g) => g.id !== pagoId), hoy()).saldo;
  hojaAnotar({
    titulo: pago ? 'Corregir abono' : 'Me abonaron',
    campos: html`
      ${fijo('Persona', nombreDe(p.clienteId))}
      ${fijo('Falta', formatoPesos(estadoPrestamo(p, d.pagos, hoy()).saldo))}
      ${campoDinero({ nombre: 'valor', etiqueta: '¿Cuánto?', valor: pago?.valor })}
      ${boton(`Todo (${formatoPesos(falta)})`, { variante: 'secundario', attrs: { 'data-todo': '1' } })}
      ${campoCuenta({ etiqueta: '¿A dónde entró?', valor: pago?.cuentaId })}
      ${campoDia(pago?.fecha)}
      ${pago ? html`<a class="btn btn--secundario btn--bloque" target="_blank" rel="noopener" href="${recibo(prestamoId, pago.valor).url}">Enviar recibo por WhatsApp</a>` : ''}`,
    borrar: pago && { mensaje: 'Se borra este abono: la plata sale de tu cuenta y la deuda vuelve a subir.', hacer: () => enLote((l) => l.borrar('pagos', pagoId)) },
  }, {
    conectar: (form) => $('[data-todo]', form).addEventListener('click', () => {
      const campo = form.elements.namedItem('valor');
      campo.value = formatoMiles(falta);
      campo.dispatchEvent(new Event('input', { bubbles: true }));
    }),
    guardar: async (v, form) => {
      const nuevo = crearPago({ prestamoId, valor: v.valor, fecha: v.fecha, cuentaId: v.cuentaId });
      if (hayErrores(form, validarPago({ prestamo: p, pagos: store.datos().pagos, pago: { ...nuevo, id: pagoId }, hoy: hoy() }).errores)) return null;
      const deshacer = await enLote((l) => (pago ? l.cambiar('pagos', pagoId, { valor: v.valor, fecha: v.fecha, cuentaId: v.cuentaId }) : l.crear('pagos', nuevo)));
      const { total, url } = recibo(prestamoId, v.valor);
      return () => (pago ? avisoConDeshacer('Guardado', deshacer)
        : avisoConDeshacer(`Abono anotado. ${total > 0 ? `Le faltan ${formatoPesos(total)}` : 'Ya no debe nada'}`, deshacer, { enlace: { texto: 'Avisarle por WhatsApp', url } }));
    },
  });
}

// ---------- Gasté / Me entró plata ----------

export function abrirMovimiento({ tipo, id }) {
  const m = id ? vivo('movimientos', id) : null;
  if (id && !m) return null;
  const antes = m && { ...m };
  const gasto = tipo === 'gasto';
  return hojaAnotar({
    titulo: m ? (gasto ? 'Corregir gasto' : 'Corregir entrada') : gasto ? 'Gasté' : 'Me entró plata',
    campos: html`
      ${campoTexto({ nombre: 'nota', etiqueta: gasto ? '¿En qué?' : '¿De qué?', valor: antes?.nota || '', attrs: { maxlength: '60', autocomplete: 'off' } })}
      ${campoDinero({ nombre: 'valor', etiqueta: '¿Cuánto?', valor: antes?.valor })}
      ${campoCuenta({ etiqueta: gasto ? '¿De dónde salió la plata?' : '¿A dónde entró?', valor: antes?.cuentaId })}
      ${campoDia(antes?.fecha)}`,
    borrar: m && { mensaje: gasto ? 'La plata vuelve a tu cuenta.' : 'La plata sale de tu cuenta.', hacer: () => enLote((l) => l.borrar('movimientos', id)) },
  }, {
    guardar: async (v, form) => {
      const e = {};
      if (!v.nota) e.nota = gasto ? 'Escribe en qué' : 'Escribe de qué';
      if (!esPlata(v.valor)) e.valor = 'Escribe cuánto';
      if (errorFecha(v.fecha)) e.fecha = errorFecha(v.fecha);
      if (hayErrores(form, e)) return null;
      let { cuentaId } = v;
      if (gasto) {
        cuentaId = await elegirCuenta({ cuentaId, valor: v.valor, anterior: antes?.cuentaId === cuentaId ? antes.valor : 0 });
        if (!cuentaId) return null;
      }
      const campos = { nota: v.nota, valor: v.valor, fecha: v.fecha, cuentaId };
      const deshacer = await enLote((l) => (m ? l.cambiar('movimientos', id, campos) : l.crear('movimientos', { tipo, ...campos })));
      return () => avisoConDeshacer(m ? 'Guardado' : gasto ? 'Gasto anotado' : 'Entrada anotada', deshacer);
    },
  });
}
