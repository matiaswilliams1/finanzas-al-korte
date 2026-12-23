// «Cuadrar caja»: contar la plata y que la app quede igual, en menos de un minuto.
import * as store from '../data/store.js';
import { html, montar, abrirHoja, boton, campoDinero, segmentado, leerFormulario, errorCampo, toast } from '../ui/ui.js';
import { hoy } from '../core/fechas.js';
import { formatoPesos as $p, revisarPesos } from '../core/dinero.js';
import { capitalTotal } from '../core/capital.js';
import { saldoInicialPara } from '../core/anotar.js';
import { cuentasDeCierre, movidoHoy, diaDeCuenta, planCierre, juntarCierre, cierreDe, anotadoAlCerrar, sinLoAnotado } from '../core/cierre.js';

export async function abrirCierre() {
  const d = store.datos();
  const h = hoy();
  const { principal, otras } = cuentasDeCierre(d);
  if (!principal) { toast('Primero crea una cuenta, por ejemplo Efectivo', { tipo: 'error' }); return null; }
  const dia = movidoHoy(d, h);
  const cuentas = [principal, ...otras];
  const unEfectivo = cuentas.filter((c) => c.tipo === 'efectivo').length === 1; // con dos hay que decir cuál se cuenta
  const anotado = anotadoAlCerrar(d, cierreDe(d, h));
  const base = sinLoAnotado(d, anotado, cuentas.map((c) => c.id));
  const dias = new Map(cuentas.map((c) => [c.id, diaDeCuenta(base, c.id, h)]));

  const opciones = (sobra) => [
    sobra ? { valor: 'ingreso', texto: 'Anotarlo como entrada' } : { valor: 'gasto', texto: 'Anotarlo como gasto' },
    { valor: 'dejar', texto: 'Dejarlo así' },
  ];

  const bloqueCuenta = (c, i) => {
    const x = dias.get(c.id);
    const efectivo = c.tipo === 'efectivo';
    return html`<div class="ci-cuenta pila pila--chica" data-cuenta="${c.id}">
      <h3>${i === 0 ? (efectivo ? (unEfectivo ? 'Cuenta tu efectivo' : `Cuenta lo que hay en ${c.nombre}`) : `Revisa ${c.nombre}`) : c.nombre}</h3>
      ${c.saldoPorPoner ? html`<p class="texto-2">Se anota como lo que tienes hoy.</p>` : html`<p class="texto-2">Empezaste con ${$p(x.antes)} + entró ${$p(x.entro)} − salió ${$p(x.salio)} = <strong>debes tener ${$p(x.esperado)}</strong>${anotado.has(c.id) ? ` (sin los ${$p(anotado.get(c.id).mov.valor)} que anotaste al cuadrar)` : ''}</p>`}
      ${campoDinero({ nombre: `c_${c.id}`, etiqueta: i === 0 && efectivo && unEfectivo ? '¿Cuánto hay?' : `¿Cuánto hay en ${c.nombre}?` })}
      <p class="ci-estado" role="status" aria-live="polite"></p>
      <div class="ci-que" data-que></div>
    </div>`;
  };

  abrirHoja({
    titulo: 'Cuadrar caja',
    contenido: html`<form class="pila ci-form" novalidate>
      ${cierreDe(d, h) ? html`<p class="texto-2">Ya cuadraste hoy. Si cuentas otra vez, lo nuevo reemplaza lo que anotaste.</p>` : ''}
      <p class="ci-resumen">Hoy, en todas las cuentas: entró <strong>${$p(dia.entro)}</strong> · salió <strong>${$p(dia.salio)}</strong></p>
      ${bloqueCuenta(principal, 0)}
      ${otras.length ? html`<details class="ci-otras"><summary>También revisar ${otras.length === 1 ? otras[0].nombre : 'los bancos'}</summary><div class="pila">${otras.map((c) => bloqueCuenta(c, 1))}</div></details>` : ''}
      ${boton('Guardar', { tipo: 'submit', bloque: true })}
    </form>`,
    alAbrir: (hoja, cerrar) => {
      const form = hoja.querySelector('form');
      const signo = new Map(); // para no repintar las opciones mientras se sigue escribiendo
      const pintar = (c) => {
        if (c.saldoPorPoner) return; // no hay con qué comparar
        const caja = form.querySelector(`[data-cuenta="${c.id}"]`);
        const contado = leerFormulario(form)[`c_${c.id}`];
        const est = caja.querySelector('.ci-estado'), que = caja.querySelector('[data-que]');
        const hay = Number.isInteger(contado);
        const dif = hay ? contado - dias.get(c.id).esperado : 0;
        est.textContent = !hay ? '' : dif === 0 ? '¡Cuadra! ✓' : dif > 0 ? `Sobran ${$p(dif)}` : `Faltan ${$p(-dif)}`;
        est.className = `ci-estado${!hay ? '' : dif === 0 ? ' ci-estado--ok' : ' ci-estado--ojo'}`;
        const s = Math.sign(dif);
        if (signo.get(c.id) === s) return;
        signo.set(c.id, s);
        const op = opciones(s > 0);
        const previa = anotado.get(c.id)?.que;
        montar(que, s ? segmentado({ nombre: `q_${c.id}`, etiqueta: s > 0 ? '¿Qué hago con lo que sobra?' : '¿Qué hago con lo que falta?', opciones: op, valor: op.some((o) => o.valor === previa) ? previa : op[0].valor }) : html``);
      };
      form.addEventListener('input', (ev) => {
        const id = ev.target?.name?.startsWith('c_') && ev.target.name.slice(2);
        const c = cuentas.find((x) => x.id === id);
        if (c) pintar(c);
      });
      let guardando = false;
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (guardando) return;
        // Plata mal escrita no se salta en silencio aunque otra cuenta sí esté bien.
        const mal = cuentas.map((c) => form.elements.namedItem(`c_${c.id}`)).find((i) => revisarPesos(i.value).aviso);
        if (mal) { if (mal.closest('details')) mal.closest('details').open = true; errorCampo(mal, revisarPesos(mal.value).aviso); mal.focus(); return; }
        const v = leerFormulario(form);
        const conteos = cuentas.filter((c) => Number.isInteger(v[`c_${c.id}`]) && v[`c_${c.id}`] >= 0)
          .map((c) => ({ cuentaId: c.id, contado: v[`c_${c.id}`], que: v[`q_${c.id}`] || 'dejar' }));
        if (!conteos.length) {
          const campo = form.elements.namedItem(`c_${principal.id}`);
          errorCampo(campo, 'Escribe cuánto hay. Si no hay nada, pon 0');
          campo.focus();
          return;
        }
        guardando = true;
        const b = form.querySelector('[type="submit"]');
        b.disabled = true;
        try { await guardar(conteos); cerrar(); }
        catch (e) { console.error('Cierre:', e?.message); toast('No se pudo guardar. Intenta de nuevo', { tipo: 'error' }); guardando = false; b.disabled = false; }
      });
    },
  });
  return null;
}

async function guardar(conteos) {
  const h = hoy();
  const d = store.datos();
  const habiaActividad = (d.actividad || []).some((a) => a.id === h && !a.deleted);
  const antes = cierreDe(d, h)?.cuentas || null;
  const anotado = anotadoAlCerrar(d, cierreDe(d, h));
  const creados = [];
  const quitados = [];
  const nuevas = [];
  const puestas = []; // cuentas que no tenían saldo puesto: lo contado es su saldo, sin anotar nada
  for (const { movimiento, ...linea } of planCierre(sinLoAnotado(d, anotado, conteos.map((c) => c.cuentaId)), h, conteos)) {
    const viejo = anotado.get(linea.cuentaId);
    const cuenta = store.obtener('cuentas', linea.cuentaId);
    if (cuenta?.saldoPorPoner) {
      puestas.push({ id: cuenta.id, saldoInicial: cuenta.saldoInicial });
      await store.actualizar('cuentas', cuenta.id, { saldoInicial: saldoInicialPara(linea.contado, linea.esperado, cuenta.saldoInicial), saldoPorPoner: false });
      linea.esperado = linea.contado;
    }
    if (viejo && movimiento && viejo.que === linea.que && viejo.mov.valor === movimiento.valor) { nuevas.push({ ...linea, movimientoId: viejo.mov.id }); continue; }
    const m = movimiento ? await store.crear('movimientos', movimiento) : null;
    if (m) creados.push(m.id);
    if (viejo) { await store.borrar('movimientos', viejo.mov.id); quitados.push(viejo.mov.id); }
    nuevas.push({ ...linea, movimientoId: m?.id || null });
  }
  await store.fijar('cierres', h, { fecha: h, cuentas: juntarCierre(antes, nuevas) });
  await store.registrarActividad(h);
  const c = capitalTotal(store.datos(), h).cuentas.detalle.find((x) => x.id === conteos[0].cuentaId);
  toast(conteos.length > 1 ? `Caja cuadrada: ${conteos.length} cuentas` : c ? `Caja cuadrada: ${c.nombre} quedó en ${$p(c.saldo)}` : 'Caja cuadrada', { tipo: 'ok', accion: { texto: 'Deshacer', alTocar: async () => {
    try {
      for (const id of creados) await store.borrar('movimientos', id);
      for (const id of quitados) await store.actualizar('movimientos', id, { deleted: false });
      for (const { id, saldoInicial } of puestas) await store.actualizar('cuentas', id, { saldoInicial, saldoPorPoner: true });
      if (antes) await store.fijar('cierres', h, { fecha: h, cuentas: antes });
      else await store.borrar('cierres', h);
      if (!habiaActividad) await store.borrar('actividad', h);
      toast('Listo, se deshizo');
    } catch (e) { console.error('Deshacer cuadre:', e?.message); toast('No se pudo deshacer', { tipo: 'error' }); }
  } } });
}
