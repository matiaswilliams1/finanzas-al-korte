// Ficha del cliente: cuánto debe, qué debe y lo que ha abonado.
import * as store from '../data/store.js';
import { registrarPantalla, ir } from '../ui/router.js';
import { html, boton, cifra, fila, toast, confirmar, campoTexto } from '../ui/ui.js';
import { formatoPesos } from '../core/dinero.js';
import { hoy, formatoFecha } from '../core/fechas.js';
import { estadoPrestamo } from '../core/prestamos.js';
import { quienMeDebe, textoCobroPersona, enlaceWhatsApp, enlaceWhatsAppLibre } from '../core/clientes.js';
import { pintar, pausa, buscarPersona, enLote, avisoConDeshacer, hojaForm, alEnviar, hayErrores, pieForm, CUENTAS } from './comun.js';
import { abrirAbono, corregir } from './registrar.js';
import { noEsta } from './inicio.js';

function cambiar(c) {
  const { id, nombre, telefono } = c;
  return hojaForm({
    titulo: 'Cambiar nombre o WhatsApp',
    contenido: html`<form class="pila" novalidate>
      ${campoTexto({ nombre: 'nombre', etiqueta: 'Nombre', valor: nombre, attrs: { autocomplete: 'off', maxlength: '60' } })}
      ${campoTexto({ nombre: 'telefono', etiqueta: 'Su WhatsApp (opcional)', tipo: 'tel', valor: telefono || '', attrs: { autocomplete: 'off', maxlength: '20' } })}
      ${pieForm(true)}
    </form>`,
  }, (el, cerrar) => {
    const form = el.querySelector('form');
    alEnviar(form, async (v) => {
      const otro = buscarPersona(v.nombre);
      const e = {};
      if (!v.nombre) e.nombre = 'Escribe el nombre';
      else if (otro && otro.id !== id) e.nombre = 'Ya tienes a alguien con ese nombre';
      if (v.telefono && v.telefono !== telefono && !enlaceWhatsApp(v.telefono, '')) e.telefono = 'Escribe los 10 números del celular';
      if (hayErrores(form, e)) return;
      const deshacer = await enLote((l) => l.cambiar('clientes', id, { nombre: v.nombre, telefono: v.telefono }));
      cerrar();
      avisoConDeshacer('Guardado', deshacer);
    });
    form.querySelector('[data-borrar]').addEventListener('click', async () => {
      if (store.datos().prestamos.some((p) => p.clienteId === id)) { toast('Primero borra sus deudas', { tipo: 'error' }); return; }
      if (!await confirmar({ titulo: `¿Borrar a ${nombre}?`, aceptar: 'Borrar', peligro: true })) return;
      await pausa();
      cerrar();
      await pausa();
      ir('inicio');
      try { avisoConDeshacer('Borrado', await enLote((l) => l.borrar('clientes', id))); }
      catch (e) { console.error('Borrar:', e?.message); toast('No se pudo borrar. Intenta de nuevo', { tipo: 'error' }); }
    });
  });
}

function render(cont, { id }) {
  const d = store.datos(), h = hoy();
  const c = d.clientes.find((x) => x.id === id);
  if (!c) { pintar(cont, noEsta('Esa persona ya no está en tu lista')); return; }
  const persona = quienMeDebe(d, h).personas.find((p) => p.clienteId === id);
  const deudas = d.prestamos.filter((p) => p.clienteId === id).map((p) => ({ p, est: estadoPrestamo(p, d.pagos, h) })).reverse();
  const ids = new Set(deudas.map((x) => x.p.id));
  const abonos = d.pagos.filter((g) => g.tipo === 'pago' && ids.has(g.prestamoId)).sort((a, b) => b.fecha.localeCompare(a.fecha) || String(b.createdAt).localeCompare(String(a.createdAt)));
  const deuda = ({ p, est }) => fila({
    titulo: p.origen === 'venta' ? p.nota || 'Lo que se llevó' : 'Préstamo',
    subtitulo: `${formatoFecha(p.fechaInicio, h)} · Total ${formatoPesos(p.totalDevolver)}${est.pagado > 0 ? ` · Abonó ${formatoPesos(est.pagado)}` : ''}`,
    derecha: est.saldo > 0 ? html`<span class="texto-2 pequeno">Falta</span> ${cifra(est.saldo, { tam: 's' })}` : 'Pagada',
    attrs: { 'data-accion': 'deuda', 'data-id': p.id },
  });
  const debe = deudas.filter((x) => x.est.saldo > 0), pagadas = deudas.filter((x) => !(x.est.saldo > 0));
  pintar(cont, html`<div class="pila">
    <h2 class="centro">${c.nombre}</h2>
    <p class="dato-grande centro">${persona ? formatoPesos(persona.total) : 'No debe'}</p>
    ${persona ? html`
      ${boton('Me abonó', { bloque: true, attrs: { 'data-accion': 'abono' } })}
      <a class="btn btn--secundario btn--bloque" target="_blank" rel="noopener" href="${enlaceWhatsAppLibre(c.telefono, textoCobroPersona(persona, h))}">Cobrar por WhatsApp</a>` : ''}
    ${debe.length ? html`<h3 class="seccion-titulo">Lo que debe</h3><div class="lista">${debe.map(deuda)}</div>` : ''}
    ${abonos.length ? html`<h3 class="seccion-titulo">Abonos</h3><div class="lista">${abonos.map((g) => fila({
      titulo: formatoFecha(g.fecha, h), subtitulo: CUENTAS.find((x) => x.valor === g.cuentaId)?.texto || '',
      derecha: cifra(g.valor, { tam: 's' }), attrs: { 'data-accion': 'pago', 'data-id': g.id },
    }))}</div>` : ''}
    ${pagadas.length ? html`<details class="detalles"><summary>Ya pagadas (${pagadas.length})</summary><div class="detalles__cuerpo"><div class="lista">${pagadas.map(deuda)}</div></div></details>` : ''}
    ${boton('Cambiar nombre o WhatsApp', { variante: 'texto', bloque: true, attrs: { 'data-accion': 'cambiar' } })}
  </div>`, {
    abono: () => abrirAbono({ clienteId: id }),
    deuda: (el) => corregir({ col: 'prestamos', id: el.dataset.id }),
    pago: (el) => abrirAbono({ pagoId: el.dataset.id }),
    cambiar: () => cambiar(c),
  });
}

registrarPantalla('cliente', { titulo: 'Cliente', pestaña: 'inicio', atras: 'inicio', render });
