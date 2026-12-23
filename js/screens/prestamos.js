// Pantallas de préstamos: lista con filtros y detalle (cronograma, historial, acciones).
import * as store from '../data/store.js';
import { html, $, toast, confirmar, boton, cifra, etiqueta, fila, listaVacia } from '../ui/ui.js';
import { registrarPantalla, ir } from '../ui/router.js';
import { formatoPesos } from '../core/dinero.js';
import { formatoCorto, formatoFecha, hoy, sumarDias } from '../core/fechas.js';
import { estadoPrestamo, calcularPorcentaje, puedeMarcarNoPago, tituloCreditoTexto, lineaCuentaAbierta } from '../core/prestamos.js';
import { tasaReal, tasaVisible } from '../core/tasa.js';
import { palabrasCredito } from '../core/perfil.js';
import { porDevolver } from '../core/inventario.js';
import { pintar, pausa } from './cuentas.js';
import { abrirFormPrestamo } from './prestamo-form.js';
import { abrirPagar, noPago, abrirDescuento, abrirPerdida, abrirPromesa } from './prestamo-acciones.js';
import { promesaVigente, textoPromesa } from '../core/promesa.js';

const ESTADOS = {
  'al-dia': ['Al día', 'ok'],
  atrasado: ['Atrasada', 'peligro'],
  'en-mora': ['En mora', 'peligro'],
  pagado: ['Pagado', 'ok'],
  renovado: ['Renovado', 'neutro'],
  perdida: ['Ya no paga', 'alerta'],
};
const NOMBRE_FRECUENCIA = { diaria: 'Diario', semanal: 'Semanal', quincenal: 'Quincenal', mensual: 'Mensual' };
const NOMBRE_FRECUENCIA_PLURAL = { diaria: 'Diarios', semanal: 'Semanales', quincenal: 'Quincenales', mensual: 'Mensuales' };

/** Etiqueta de estado de un préstamo (HtmlSeguro). `corta`: en la lista, donde los días van en el renglón de al lado. */
export function etiquetaEstado(est, p, { corta = false } = {}) {
  if (corta && est.diasAtraso > 0 && (est.estado === 'atrasado' || est.estado === 'en-mora') && !p?.porCompletar) return etiqueta('Atrasada', 'peligro');
  if ((p?.abierto || p?.fiado) && (est.estado === 'atrasado' || est.estado === 'en-mora')) {
    return etiqueta(est.diasAtraso > 0 ? `Vencido hace ${est.diasAtraso} día${est.diasAtraso === 1 ? '' : 's'}` : 'Cuenta abierta', est.diasAtraso > 0 ? 'peligro' : 'neutro');
  }
  if (p?.porCompletar && est.estado !== 'perdida' && est.estado !== 'renovado') return etiqueta('Faltan datos', 'alerta');
  if (est.estado === 'atrasado' && est.diasAtraso === 0) return etiqueta('No abonó hoy', 'alerta');
  if ((est.estado === 'atrasado' || est.estado === 'en-mora') && est.diasAtraso > 0) return etiqueta(`Atrasado ${est.diasAtraso} día${est.diasAtraso === 1 ? '' : 's'}`, 'peligro');
  const [texto, tono] = ESTADOS[est.estado] || ['—', 'neutro'];
  return etiqueta(est.estado === 'pagado' && (p?.origen === 'venta' || p?.fiado) ? 'Cuenta saldada' : texto, tono);
}

const tituloCredito = (p) => tituloCreditoTexto(p || {}, palabrasCredito(store.datos()));
// V13: fiado y «cuando pueda» son cuenta abierta: sin cuotas, próxima fecha ni cierre.
const esAbierta = (p) => !!(p?.abierto || p?.fiado);
registrarPantalla('prestamo', { titulo: ({ id } = {}) => tituloCredito(store.obtener('prestamos', id)), pestaña: 'prestamos', atras: 'inicio', render: renderDetalle });

const textoRenovado = (p) => `Renovado${p.fechaEstado ? ` el ${formatoCorto(p.fechaEstado)}` : ''} · sigue en el préstamo nuevo`;

// ---------- Detalle ----------

const ESTADO_CUOTA = { pagada: ['Pagada', 'ok'], vencida: ['Atrasada', 'peligro'], hoy: ['Hoy', 'verde'], pendiente: ['Pendiente', 'neutro'] };

function renderDetalle(cont, { id } = {}) {
  const p = store.obtener('prestamos', id);
  if (!p) {
    pintar(cont, listaVacia({ titulo: 'No encontramos este préstamo', accion: { texto: 'Ir a Mi negocio', ruta: 'inicio' } }));
    return;
  }
  const d = store.datos();
  const hoyF = hoy();
  const cli = store.obtener('clientes', p.clienteId);
  const pagos = d.pagos.filter((x) => x.prestamoId === id);
  const est = estadoPrestamo(p, pagos, hoyF);
  const tasa = tasaReal(p);
  const cuentas = new Map(d.cuentas.map((c) => [c.id, c.nombre]));
  const historial = pagos.slice().sort((a, b) => (b.fecha.localeCompare(a.fecha)) || String(b.createdAt).localeCompare(String(a.createdAt)));
  const cerrado = est.cerrado;
  const viejo = p.renovadoDe ? store.obtener('prestamos', p.renovadoDe) : null;
  const movsVenta = (d.movInventario || []).filter((m) => !m.deleted && (m.prestamoId === p.id || (p.ventaId && m.id === p.ventaId)));
  const venta = movsVenta.find((m) => m.id === p.ventaId) || movsVenta[0] || null;
  const producto = venta ? (d.productos || []).find((x) => x.id === venta.productoId) : null;
  const conPerdon = { ...p, totalDevolver: p.totalDevolver - est.descontadoCuotas }; // X43: lo perdonado baja la ganancia
  const tv = tasaVisible(conPerdon, est.descontadoCuotas ? tasaReal(conPerdon) : tasa);
  const palabras = palabrasCredito(d);
  const tituloVenta = p.fiado ? 'Fiado' : palabras.singular;
  const abierta = esAbierta(p);
  const lineasVenta = new Set(movsVenta.map((m) => m.productoId)).size;
  const avisoVenta = p.fiado ? `Fiado${p.nota ? html` de ${p.nota}` : ''}.`
    : html`${tituloVenta}${producto ? html` de ${producto.nombre}${lineasVenta > 1 ? ` y ${lineasVenta - 1} más` : ''}` : ''}. ${producto ? html`<a href="#/producto?id=${producto.id}">Ver el producto</a>` : ''}`;
  const nuevo = p.renovadoEn ? store.obtener('prestamos', p.renovadoEn) : null;
  const CADA = { unica: 'una sola vez', semanal: 'semanal', mensual: 'mensual' };
  const moraPactada = !abierta && !cerrado && p.mora?.porcentaje > 0 && est.fechaCierre
    ? `${String(p.mora.porcentaje).replace('.', ',')} % ${CADA[p.mora.periodicidad] || 'mensual'}, desde el ${formatoFecha(sumarDias(est.fechaCierre, 1))}` : '';
  const dato = (rotulo, valor) => html`<div class="p-dato"><div class="texto-3">${rotulo}</div><div class="negrita">${valor}</div></div>`;
  const esVenta = p.origen === 'venta' || !!p.fiado;
  const gananciaTexto = est.ganancia == null
    ? 'Sin dato'
    : est.ganancia <= 0 ? (esVenta ? 'Sin recargo' : 'Sin intereses') : `${formatoPesos(est.ganancia)}${calcularPorcentaje({ entregado: p.entregado, arrastre: p.arrastre, totalDevolver: conPerdon.totalDevolver }) != null ? ' (' + String(calcularPorcentaje({ entregado: p.entregado, arrastre: p.arrastre, totalDevolver: conPerdon.totalDevolver })).replace('.', ',') + ' %)' : ''}`;

  const soloDebia = p.importado === true && p.entregado === p.totalDevolver; // «Ya me debía»: no se sabe cuánto se le prestó ni cuánto se gana

  pintar(cont, html`
    <div class="pila pila--grande">
      <div class="tarjeta pila">
        <div class="hilera hilera--entre">
          <div><div class="texto-3">Cliente</div><a href="#/cliente?id=${p.clienteId}" class="negrita toque">${cli?.nombre || 'Cliente'}</a></div>
          ${etiquetaEstado(est, p)}
        </div>
        ${p.estado === 'renovado' ? html`<div class="negrita">${textoRenovado(p)}</div>` : html`<div>
          <div class="texto-2">Saldo por cobrar</div>
          ${cifra(est.saldo, { tam: 'xl' })}
        </div>`}
        <div class="texto-2">
          ${esAbierta(p) ? lineaCuentaAbierta(p) : html`${NOMBRE_FRECUENCIA[p.frecuencia]} · ${est.cuotasPagadas} de ${est.cuotas.length} cuota${est.cuotas.length === 1 ? '' : 's'} pagada${est.cuotas.length === 1 ? '' : 's'}`}
          ${moraPactada ? html` · Mora: ${moraPactada}` : ''}
          ${est.moraCausada > 0 ? html` · Mora causada ${formatoPesos(est.moraCausada)}` : ''}
          ${est.descontado > 0 ? html` · Perdonado ${formatoPesos(est.descontado)}` : ''}
        </div>
      </div>

      ${porDevolver(store.datos(), id, hoyF) > 0 ? html`<div class="banner banner--alerta pila pila--chica"><div>Te falta devolverle ${formatoPesos(porDevolver(store.datos(), id, hoyF))}</div>${boton('Ya se los devolví', { attrs: { 'data-accion': 'ya-devolvi' } })}</div>` : ''}
      ${esVenta ? html`<div class="banner banner--info">${avisoVenta}</div>` : ''}

      ${p.porCompletar ? html`
        <div class="banner banner--alerta pila pila--chica">
          <div>Préstamo por completar: faltan datos como lo entregado y el historial.${p.importado?.textoOriginal ? html` En tu nota decía: «${p.importado.textoOriginal}»` : ''}</div>
          ${boton('Completar datos', { chico: true, attrs: { 'data-accion': 'editar' } })}
        </div>` : ''}

      ${!cerrado && promesaVigente(p, pagos, hoyF) ? html`<div class="banner banner--info" role="status">${textoPromesa(promesaVigente(p, pagos, hoyF), hoyF)}.</div>` : ''}

      ${!cerrado ? boton('Abonó', { bloque: true, attrs: { 'data-accion': 'pagar' } }) : ''}

      ${p.estado === 'perdida' ? html`<div>${boton('Volvió a pagar', { attrs: { 'data-accion': 'reactivar' } })}</div>` : ''}

      ${p.estado === 'perdida' ? html`<div class="banner banner--info">Anotado como «ya no me va a pagar» el ${formatoFecha(p.fechaEstado)}${p.motivoPerdida ? html`. Motivo: ${p.motivoPerdida}` : ''}.</div>` : ''}
      ${nuevo ? html`<div class="banner banner--info">Renovado el ${formatoFecha(p.fechaEstado)}. <a href="#/prestamo?id=${nuevo.id}">Ver el préstamo nuevo</a></div>` : ''}
      ${viejo ? html`<div class="banner banner--info">Viene de una renovación. <a href="#/prestamo?id=${viejo.id}">Ver el préstamo anterior</a></div>` : ''}

      <div class="pila pila--chica">
        <div class="seccion-titulo">Historial</div>
        ${historial.length ? html`<div class="lista">${historial.map((x) => fila({
          titulo: x.tipo === 'pago' ? 'Abono' : x.tipo === 'nopago' ? 'No abonó' : 'Perdonado',
          subtitulo: [formatoFecha(x.fecha), x.cuentaId ? cuentas.get(x.cuentaId) : '', x.motivo, x.nota].filter(Boolean).join(' · '),
          derecha: x.tipo === 'nopago' ? '' : cifra(x.valor, { tam: 's' }),
          attrs: { 'data-accion': 'hist', 'data-pid': x.id, 'data-tipo': x.tipo },
        }))}</div>${p.estado === 'renovado' ? html`<p class="texto-3">Ya se renovó: para cambiar un pago, borra primero el préstamo nuevo.</p>` : html`<p class="texto-3">Toca un abono para editarlo o borrarlo.</p>`}` : html`<p class="texto-2">Todavía no hay abonos.</p>`}
      </div>

      <details class="detalles"><summary>Más opciones</summary><div class="detalles__cuerpo pila">
      <div class="hilera hilera--envolver">
        ${!cerrado && puedeMarcarNoPago(p, hoyF) ? boton('No abonó', { variante: 'secundario', chico: true, attrs: { 'data-accion': 'nopago' } }) : ''}
        ${!cerrado && p.estado === 'activo' ? boton('Quedó de pagar', { variante: 'secundario', chico: true, attrs: { 'data-accion': 'promesa' } }) : ''}
        ${boton('Editar', { variante: 'secundario', icono: 'editar', chico: true, attrs: { 'data-accion': 'editar' } })}
        ${!cerrado && !esVenta ? boton('Prestarle de nuevo', { variante: 'secundario', chico: true, attrs: { 'data-accion': 'renovar' } }) : ''}
        ${!cerrado ? boton('Perdonar una parte', { variante: 'secundario', chico: true, attrs: { 'data-accion': 'descuento' } }) : ''}
        ${!cerrado ? boton('Ya no me va a pagar', { variante: 'secundario', chico: true, attrs: { 'data-accion': 'perdida' } }) : ''}
        ${boton('Borrar', { variante: 'texto', chico: true, icono: 'borrar', attrs: { 'data-borra': '1', 'data-accion': 'borrar' } })}
      </div>
      <div class="tarjeta p-resumen">
        ${soloDebia ? dato('Ya te debía', formatoPesos(p.totalDevolver)) : html`
        ${dato(esVenta ? 'Precio de contado' : 'Entregado', p.porCompletar && !p.entregado ? 'Sin dato' : formatoPesos(p.entregado || 0))}
        ${dato(esVenta ? 'Total que pagará' : 'Total a devolver', formatoPesos(p.totalDevolver))}`}
        ${soloDebia ? '' : tv.corto
          ? dato(esVenta ? 'Recargo' : 'Ganas', tv.ganancia === null ? 'Sin dato' : tv.ganancia <= 0 ? (esVenta ? 'Sin recargo' : 'Sin intereses') : (tv.plazoDias === null || abierta ? formatoPesos(tv.ganancia) : `${formatoPesos(tv.ganancia)} en ${tv.plazoDias} ${tv.plazoDias === 1 ? 'día' : 'días'}`))
          : dato(esVenta ? 'Recargo por vender a crédito' : 'Ganancia', gananciaTexto)}
        ${abierta ? '' : dato('Valor de la cuota', formatoPesos(p.valorCuota))}
        ${dato('Inicio', formatoFecha(p.fechaInicio))}
        ${abierta ? '' : dato('Cierre estimado', est.fechaCierre ? formatoFecha(est.fechaCierre) : '—')}
        ${!tv.corto && est.ganancia > 0 ? dato('Interés real al mes', tv.mensualTexto || 'No disponible') : ''}
        ${p.arrastre > 0 ? dato('Saldo traído', formatoPesos(p.arrastre)) : ''}
        ${est.vencido > 0 && p.estado !== 'renovado' ? dato('Vencido', formatoPesos(est.vencido)) : ''}
      </div>

      ${!tv.corto && est.ganancia > 0 ? html`<details class="n-detalles"><summary>Más detalles</summary><div class="p-resumen">${dato('Interés real al año', tv.anualTexto || 'No disponible')}</div></details>` : ''}

      ${abierta ? '' : html`<details class="detalles">
        <summary>Cronograma (${est.cuotas.length} cuota${est.cuotas.length === 1 ? '' : 's'})</summary>
        <div class="p-cronograma">
          ${est.cuotas.map((q) => html`
            <div class="p-cuota">
              <span class="texto-3">#${q.n}</span>
              <span>${formatoCorto(q.fecha)}</span>
              <span class="derecha">${formatoPesos(q.monto)}</span>
              <span class="derecha">${q.estado === 'pagada' ? etiqueta('Pagada', 'ok') : p.estado === 'renovado' ? etiqueta('Pasó al nuevo', 'neutro') : etiqueta(ESTADO_CUOTA[q.estado][0] + (q.faltante < q.monto && q.faltante > 0 ? ' · falta ' + formatoPesos(q.faltante) : ''), ESTADO_CUOTA[q.estado][1])}</span>
            </div>`)}
        </div>
      </details>`}

      </div></details>
    </div>`, {
    pagar: () => abrirPagar(id),
    'ya-devolvi': async () => (await import('./inventario.js')).devolverSobrante(id),
    nopago: () => noPago(id),
    promesa: () => abrirPromesa([id]),
    editar: () => (store.obtener('prestamos', id)?.estado === 'renovado' ? toast('Este préstamo ya se renovó: para cambiarlo, borra primero el préstamo nuevo.', { tipo: 'info', duracion: 5000 }) : abrirFormPrestamo({ id })),
    renovar: () => abrirFormPrestamo({ renovarDe: id }),
    descuento: () => abrirDescuento(id),
    perdida: () => abrirPerdida(id),
    reactivar: async () => {
      const { saldo } = estadoPrestamo({ ...p, estado: 'activo', fechaEstado: null }, pagos, hoyF);
      if (!(await confirmar({ titulo: 'Volvió a pagar', mensaje: `Vuelve a lo que tienes por cobrar, con ${formatoPesos(saldo)} pendientes.`, aceptar: 'Reactivar' }))) return;
      await store.actualizar('prestamos', id, { estado: 'activo', fechaEstado: null, motivoPerdida: '' });
      toast('Listo, el préstamo está activo otra vez', { tipo: 'ok' });
    },
    hist: async (el) => {
      const { pid, tipo } = el.dataset;
      if (tipo === 'pago') { abrirPagar(id, { pagoId: pid }); return; }
      if (tipo === 'descuento') { abrirDescuento(id, { pagoId: pid }); return; }
      if (await confirmar({ titulo: 'Quitar marca', mensaje: '¿Quitar esta marca de «No abonó»?', aceptar: 'Quitar', peligro: true })) {
        await store.borrar('pagos', pid);
      }
    },
    borrar: async () => {
      const mensajeBorrar = () => {
        const n = pagos.filter((x) => x.tipo === 'pago').length;
        const cobrado = n ? ' El dinero cobrado sale de las cuentas donde entró.' : '';
        const pagosTxt = n ? (n === 1 ? ' y su pago' : ` y sus ${n} pagos`) : '';
        if (esVenta) { const u = movsVenta.reduce((t, m) => t + (m.unidades || 0), 0); const vuelven = u ? ` Las ${u} unidades vuelven al inventario.` : ''; return n ? `Se borran ${p.fiado ? 'el fiado' : 'la venta a crédito'}${pagosTxt}.${vuelven}${cobrado} ¿Continuar?` : `¿Borrar ${p.fiado ? 'este fiado' : 'esta venta a crédito'}?${vuelven}`; }
        const devuelve = p.cuentaId && p.entregado > 0 && !p.importado ? ` Los ${formatoPesos(p.entregado)} prestados vuelven a ${cuentas.get(p.cuentaId) || 'la cuenta'}.` : '';
        return n ? `Se borran el préstamo${pagosTxt}.${devuelve}${cobrado} ¿Continuar?` : `¿Borrar este préstamo?${devuelve}`;
      };
      if (p.renovadoEn && store.obtener('prestamos', p.renovadoEn)) {
        toast('Este préstamo fue renovado. Borra primero el préstamo nuevo.', { tipo: 'error' });
        return;
      }
      if (!(await confirmar({ titulo: esVenta ? `Borrar ${p.fiado ? 'fiado' : tituloVenta.toLowerCase()}` : 'Borrar préstamo', mensaje: mensajeBorrar(), aceptar: 'Borrar', peligro: true }))) return;
      const antes = viejo ? { estado: viejo.estado, fechaEstado: viejo.fechaEstado, renovadoEn: viejo.renovadoEn } : null;
      // Todo o nada: se piden juntos (sin await entre uno y otro) para que la primera escritura ya los lleve todos.
      await Promise.all([
        store.borrar('prestamos', id),
        ...pagos.map((x) => store.borrar('pagos', x.id)),
        ...movsVenta.map((m) => store.borrar('movInventario', m.id)),
        viejo && store.actualizar('prestamos', viejo.id, { estado: 'activo', fechaEstado: null, renovadoEn: null }),
      ]);
      // X57: «Deshacer» devuelve el préstamo, sus pagos, la mercancía y deja el anterior como renovado.
      const viejoId = viejo?.id;
      toast(esVenta ? 'Borrado' : 'Préstamo borrado', { tipo: 'info', duracion: 8000, accion: { texto: 'Deshacer', alTocar: async () => {
        try {
          await Promise.all([
            store.actualizar('prestamos', id, { deleted: false }),
            ...pagos.map((x) => store.actualizar('pagos', x.id, { deleted: false })),
            ...movsVenta.map((m) => store.actualizar('movInventario', m.id, { deleted: false })),
            antes && store.actualizar('prestamos', viejoId, antes),
          ]);
          toast('Listo, se deshizo', { tipo: 'ok' });
        } catch (e) { toast('No se pudo deshacer', { tipo: 'error' }); }
      } } });
      await pausa();
      ir('cliente', { id: p.clienteId });
    },
  });
}
