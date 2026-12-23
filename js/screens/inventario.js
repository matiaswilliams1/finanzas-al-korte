// Mercancía: la lista, la ficha del producto y las hojas de «Vendí» y «Compré mercancía».
import * as store from '../data/store.js';
import { nuevoId } from '../data/esquema.js';
import { registrarPantalla, ir } from '../ui/router.js';
import { html, $, toast, boton, cifra, fila, campoTexto, campoDinero, campoFecha, selector, segmentado } from '../ui/ui.js';
import { elegirCuenta } from '../ui/saldo.js';
import { formatoPesos, formatoMiles, revisarPesos } from '../core/dinero.js';
import { hoy, sumarDias, esFechaValida, formatoFecha } from '../core/fechas.js';
import { normalizarPrestamo } from '../core/prestamos.js';
import { estadoProducto, validarCompra, validarVenta, notaVenta, crearVentaCarrito } from '../core/inventario.js';
import { normalizarNombre } from '../core/nota.js';
import {
  pintar, hayErrores, campoCuenta, campoPersona, conectarPersona, erroresPersona, guardarPersona,
  campoSugerido, conectarSugerido, enLote, avisoConDeshacer, CUENTAS,
} from './comun.js';
import { hojaAnotar, fijo, campoDia, errorFecha, esPlata, vivo, borrarDeuda, erroresAbonada, corregir } from './registrar.js';
import { buscador, conNombre, conectarBuscador, noEsta } from './inicio.js';

const estado = (p) => estadoProducto(p, store.datos().movInventario);
const quedan = (n) => (n === 1 ? 'Queda 1' : n > 0 ? `Quedan ${n}` : 'No quedan');
const campoCuantos = (valor) => campoTexto({ nombre: 'unidades', etiqueta: '¿Cuántos?', tipo: 'number', valor, attrs: { inputmode: 'numeric', min: '1', step: '1' } });

// ---------- Vendí ----------

/** Venta nueva, o la que se corrige: col = movInventario (producto pagado), movimientos (otra cosa pagada) o prestamos (quedó debiendo). */
export function abrirVenta({ productoId, id, col = 'movInventario' } = {}) {
  let mov = null, deuda = null, entrada = null;
  if (id) {
    const r = vivo(col, id);
    if (!r) return null;
    const d = store.datos();
    if (col === 'movimientos') entrada = { ...r };
    else if (col === 'prestamos') { deuda = { ...r }; mov = d.movInventario.find((m) => m.prestamoId === id); }
    else { mov = r; const p = d.prestamos.find((x) => x.id === r.prestamoId); deuda = p ? { ...p } : null; }
    mov = mov ? { ...mov } : null;
  }
  const d = store.datos();
  const producto = mov && d.productos.find((p) => p.id === mov.productoId);
  const hay = d.productos.filter((p) => !p.archivado).map((p) => ({ p, n: estado(p).unidades })).filter((x) => x.n > 0);
  const cliente = deuda && d.clientes.find((c) => c.id === deuda.clienteId);
  const antes = deuda ? { valor: deuda.totalDevolver, fecha: deuda.fechaInicio } : mov || entrada;

  const que = id
    ? (mov ? fijo('Qué vendiste', producto?.nombre || 'producto') : campoTexto({ nombre: 'nota', etiqueta: '¿Qué fue?', valor: entrada?.nota ?? deuda?.nota ?? '', attrs: { maxlength: '60' } }))
    : html`
      <div ${hay.length ? '' : 'hidden'}>${selector({ nombre: 'productoId', etiqueta: '¿Qué vendiste?', valor: hay.length ? (hay.some((x) => x.p.id === productoId) ? productoId : '') : 'otra',
        opciones: [{ valor: '', texto: 'Elige…' }, ...hay.map(({ p, n }) => ({ valor: p.id, texto: `${p.nombre} (${n})` })), { valor: 'otra', texto: 'Otra cosa' }] })}</div>
      <div data-otra hidden>${campoTexto({ nombre: 'nota', etiqueta: '¿Qué fue?', attrs: { maxlength: '60', autocomplete: 'off' } })}</div>`;
  const comoPago = id
    ? fijo('Cómo te pagaron', deuda ? `Quedó debiendo: ${cliente?.nombre || 'Sin nombre'}` : 'Pagado')
    : segmentado({ nombre: 'pago', etiqueta: '¿Cómo te pagaron?', valor: 'cta-efectivo', opciones: [...CUENTAS, { valor: 'debe', texto: 'Quedó debiendo' }] });

  return hojaAnotar({
    titulo: id ? 'Corregir venta' : 'Vendí',
    campos: html`
      ${que}
      ${!id || mov ? html`<div data-cuantos>${campoCuantos(mov?.unidades ?? 1)}</div>` : ''}
      ${campoDinero({ nombre: 'valor', etiqueta: '¿En cuánto?', valor: antes?.valor })}
      ${comoPago}
      ${id && !deuda ? campoCuenta({ etiqueta: '¿A dónde entró?', valor: antes.cuentaId }) : ''}
      ${!id ? html`<div data-debe hidden>${campoPersona('¿Quién?')}</div>` : ''}
      ${!id || deuda ? html`<div data-debe ${deuda ? '' : 'hidden'}>${campoFecha({ nombre: 'fechaCobro', etiqueta: '¿Cuándo te paga? (opcional)', valor: deuda?.fechaCobro || '' })}</div>` : ''}
      ${campoDia(antes?.fecha)}`,
    borrar: id && {
      mensaje: deuda ? 'Se borra esta deuda y sus abonos. La plata de los abonos sale de tu cuenta.' : 'Se borra esta venta y la plata sale de tu cuenta.',
      hacer: () => (deuda ? borrarDeuda(deuda.id) : enLote((l) => (entrada ? l.borrar('movimientos', id) : l.borrar('movInventario', id)))),
    },
  }, {
    conectar: (form) => {
      if (id) return;
      conectarPersona(form);
      const campo = (n) => form.elements.namedItem(n);
      const valor = campo('valor');
      let aMano = false; // mientras no lo escriba, el valor es precio × cuántos
      const llenar = () => {
        if (aMano) return;
        const p = hay.find((x) => x.p.id === campo('productoId').value)?.p;
        const n = Number(campo('unidades').value);
        valor.value = p?.precio > 0 && Number.isInteger(n) && n > 0 ? formatoMiles(p.precio * n) : '';
      };
      const mostrar = () => {
        const otra = campo('productoId').value === 'otra';
        $('[data-otra]', form).hidden = !otra;
        $('[data-cuantos]', form).hidden = otra;
        for (const x of form.querySelectorAll('[data-debe]')) x.hidden = new FormData(form).get('pago') !== 'debe';
      };
      valor.addEventListener('input', (ev) => { if (ev.isTrusted) aMano = valor.value !== ''; });
      campo('unidades').addEventListener('input', llenar);
      form.addEventListener('change', (ev) => { if (ev.target.name === 'productoId') llenar(); mostrar(); });
      llenar(); mostrar();
    },
    guardar: async (v, form) => {
      const debe = id ? !!deuda : v.pago === 'debe';
      const cuentaId = debe ? null : id ? v.cuentaId : v.pago;
      const prod = id ? producto : hay.find((x) => x.p.id === v.productoId)?.p;
      const conProducto = id ? !!mov : v.productoId !== 'otra';
      let e = {};
      if (conProducto) {
        e = validarVenta({ producto: prod, movs: store.datos().movInventario, unidades: v.unidades, valor: v.valor, cuentaId, credito: debe, clienteId: 'x', fecha: v.fecha, editandoId: mov?.id }).errores;
        if (!prod && !id) e = { productoId: 'Elige qué vendiste' };
      } else {
        if (!v.nota) e.nota = 'Escribe qué fue';
        if (!esPlata(v.valor)) e.valor = 'Escribe el valor de la venta';
      }
      if (errorFecha(v.fecha)) e.fecha = errorFecha(v.fecha);
      if (debe) {
        if (!id) Object.assign(e, erroresPersona(v));
        if (v.fechaCobro && !(esFechaValida(v.fechaCobro) && v.fechaCobro >= v.fecha)) e.fechaCobro = 'No puede ser antes de la fecha de la venta';
        if (deuda && !e.valor && !e.fecha) {
          const a = erroresAbonada(deuda.id, v.valor, v.fecha);
          if (a.total) e.valor = a.total;
          if (a.fecha) e.fecha = a.fecha;
        }
      }
      if (hayErrores(form, e)) return null;

      const plata = debe && {
        entregado: v.valor, totalDevolver: v.valor, valorCuota: v.valor, fechaInicio: v.fecha,
        fechaPrimeraCuota: v.fechaCobro || sumarDias(v.fecha, 30), fechaCobro: v.fechaCobro || null,
      };
      let movId = mov?.id;
      const deshacer = await enLote(async (l) => {
        if (id) {
          if (mov) await l.cambiar('movInventario', mov.id, { unidades: v.unidades, valor: v.valor, fecha: v.fecha, cuentaId });
          if (deuda) await l.cambiar('prestamos', deuda.id, { ...plata, nota: mov ? notaVenta([{ producto: prod, unidades: v.unidades }]) : v.nota });
          if (entrada) await l.cambiar('movimientos', id, { nota: v.nota, valor: v.valor, fecha: v.fecha, cuentaId });
          return;
        }
        const clienteId = debe ? await guardarPersona(l, v) : null;
        const fiado = { mora: { porcentaje: 0, base: 'saldo', periodicidad: 'mensual' }, saltar: 'ninguno' };
        if (conProducto) {
          movId = nuevoId();
          const venta = crearVentaCarrito({
            lineas: [{ producto: prod, unidades: v.unidades, valor: v.valor }], ids: { movIds: [movId], prestamoId: nuevoId() },
            modo: debe ? 'fiado' : 'contado', cuentaId, clienteId, fecha: v.fecha, fechaCobro: v.fechaCobro || null, ajustes: {},
          });
          if (venta.prestamo) await l.crear('prestamos', { ...venta.prestamo, ...fiado, ...plata });
          for (const m of venta.movs) await l.crear('movInventario', m);
        } else if (debe) {
          await l.crear('prestamos', normalizarPrestamo({
            clienteId, numCuotas: 1, frecuencia: 'mensual', ...plata, ...fiado, origen: 'venta', fiado: true, cuentaId: null, nota: v.nota,
          }));
        } else await l.crear('movimientos', { tipo: 'ingreso', venta: true, nota: v.nota, valor: v.valor, fecha: v.fecha, cuentaId });
      });
      let texto = id ? 'Guardado' : 'Venta anotada';
      const anotada = !id && conProducto && estado(prod).ventas.find((x) => x.movId === movId);
      if (anotada?.costo > 0) texto += `. ${anotada.ganancia < 0 ? 'Perdiste' : 'Ganaste'} ${formatoPesos(Math.abs(anotada.ganancia))}`;
      return () => avisoConDeshacer(texto, deshacer);
    },
  });
}

// ---------- Compré mercancía ----------

const porNombre = (nombre) => {
  const q = normalizarNombre(nombre);
  const l = store.datos().productos.filter((p) => q && normalizarNombre(p.nombre) === q);
  return l.find((p) => !p.archivado) || l[0] || null;
};

/** ¿Cambiar la historia así deja alguna venta sin unidades? */
const faltan = (p, movs) => estadoProducto(p, movs).minUnidades < Math.min(0, estado(p).minUnidades);

export function abrirCompra({ productoId, id } = {}) {
  const r = id ? vivo('movInventario', id) : null;
  if (id && !r) return null;
  const antes = r && { ...r };
  const elegido = store.datos().productos.find((p) => p.id === (antes?.productoId || productoId));
  return hojaAnotar({
    titulo: id ? 'Corregir compra' : 'Compré mercancía',
    campos: html`
      ${id ? fijo('Qué compraste', elegido?.nombre || 'producto') : campoSugerido({ nombre: 'producto', etiqueta: '¿Qué compraste?', valor: elegido?.nombre || '' })}
      ${campoCuantos(antes?.unidades ?? '')}
      ${campoDinero({ nombre: 'valor', etiqueta: '¿Cuánto te costó todo?', valor: antes?.valor })}
      <p class="campo__ayuda" data-cada aria-live="polite"></p>
      ${campoDinero({ nombre: 'precio', etiqueta: '¿En cuánto vendes cada uno? (opcional)', valor: elegido?.precio || '' })}
      ${campoCuenta({ etiqueta: '¿De dónde salió la plata?', valor: antes ? antes.cuentaId || '' : 'cta-efectivo', otra: 'Ya la tenía' })}
      ${campoDia(antes?.fecha)}`,
    borrar: id && {
      mensaje: antes.cuentaId ? 'Se borra esta compra y la plata vuelve a tu cuenta.' : 'Se borra esta mercancía.',
      hacer: () => {
        if (elegido && faltan(elegido, store.datos().movInventario.filter((m) => m.id !== id))) { toast('Ya vendiste más unidades que esas', { tipo: 'error' }); return null; }
        return enLote((l) => l.borrar('movInventario', id));
      },
    },
  }, {
    conectar: (form) => {
      const campo = (n) => form.elements.namedItem(n);
      const cada = () => {
        const n = Number(campo('unidades').value), { valor } = revisarPesos(campo('valor').value);
        $('[data-cada]', form).textContent = Number.isInteger(n) && n > 0 && valor > 0 ? `Cada uno te sale a ${formatoPesos(Math.round(valor / n))}` : '';
      };
      form.addEventListener('input', cada);
      cada();
      if (id) return;
      let aMano = false;
      campo('precio').addEventListener('input', (ev) => { if (ev.isTrusted) aMano = campo('precio').value !== ''; });
      conectarSugerido(form, 'producto', () => store.datos().productos.filter((p) => !p.archivado).map((p) => ({ texto: p.nombre, detalle: () => quedan(estado(p).unidades) })), (nombre) => {
        const p = porNombre(nombre);
        if (!aMano) campo('precio').value = p?.precio > 0 ? formatoMiles(p.precio) : '';
      });
    },
    guardar: async (v, form) => {
      const p = id ? elegido : porNombre(v.producto);
      const e = validarCompra({ producto: p || (v.producto && { id: 'nuevo' }), unidades: v.unidades, valor: v.valor, cuentaId: v.cuentaId || null, fecha: v.fecha }).errores;
      if (e.productoId) e.producto = 'Escribe qué compraste';
      delete e.productoId;
      if (errorFecha(v.fecha)) e.fecha = errorFecha(v.fecha);
      const campos = { unidades: v.unidades, valor: v.valor, fecha: v.fecha };
      if (id && p && !Object.keys(e).length && faltan(p, store.datos().movInventario.map((m) => (m.id === id ? { ...m, ...campos } : m)))) e.unidades = 'Ya vendiste más unidades que esas';
      if (hayErrores(form, e)) return null;
      let cuentaId = v.cuentaId || null;
      if (cuentaId) {
        cuentaId = await elegirCuenta({ cuentaId, valor: v.valor, anterior: antes?.cuentaId === cuentaId ? antes.valor : 0 });
        if (!cuentaId) return null;
      }
      Object.assign(campos, { cuentaId, nota: cuentaId ? '' : 'Inventario inicial' });
      const precio = v.precio > 0 ? v.precio : null;
      const deshacer = await enLote(async (l) => {
        let pid = p?.id;
        if (!p) pid = (await l.crear('productos', { nombre: v.producto, precio: precio || 0, archivado: false })).id;
        else {
          const cambios = { ...(p.archivado && !id ? { archivado: false } : {}), ...(precio && precio !== p.precio ? { precio } : {}) };
          if (Object.keys(cambios).length) await l.cambiar('productos', pid, cambios);
        }
        if (id) await l.cambiar('movInventario', id, campos);
        else await l.crear('movInventario', { productoId: pid, tipo: 'compra', clienteId: null, prestamoId: null, ...campos });
      });
      return () => avisoConDeshacer(id ? 'Guardado' : 'Mercancía anotada', deshacer);
    },
  });
}

// ---------- Corregir el producto ----------

function corregirCuantos(p) {
  const hay = estado(p).unidades;
  hojaAnotar({
    titulo: 'Corregir cuántos hay',
    campos: campoTexto({ nombre: 'hay', etiqueta: '¿Cuántos hay de verdad?', tipo: 'number', valor: Math.max(0, hay), attrs: { inputmode: 'numeric', min: '0', step: '1' } }),
  }, {
    guardar: async (v, form) => {
      if (hayErrores(form, Number.isInteger(v.hay) && v.hay >= 0 ? {} : { hay: 'Escribe cuántos hay' })) return null;
      if (v.hay === hay) return () => {};
      const deshacer = await enLote((l) => l.crear('movInventario', { productoId: p.id, tipo: 'ajuste', unidades: v.hay - hay, valor: 0, fecha: hoy(), cuentaId: null, clienteId: null, prestamoId: null, nota: '' }));
      return () => avisoConDeshacer('Guardado', deshacer);
    },
  });
}

function cambiarProducto(p) {
  const { id, nombre } = p;
  hojaAnotar({
    titulo: 'Cambiar nombre o precio',
    campos: html`
      ${campoTexto({ nombre: 'nombre', etiqueta: 'Nombre', valor: nombre, attrs: { maxlength: '60', autocomplete: 'off' } })}
      ${campoDinero({ nombre: 'precio', etiqueta: '¿En cuánto vendes cada uno? (opcional)', valor: p.precio || '' })}`,
    borrar: {
      mensaje: `«${nombre}» sale de tu mercancía. Lo que ya vendiste queda anotado.`,
      hacer: async () => {
        const conHistoria = store.datos().movInventario.some((m) => m.productoId === id);
        const deshacer = await enLote((l) => (conHistoria ? l.cambiar('productos', id, { archivado: true }) : l.borrar('productos', id)));
        // Se sale de la ficha cuando ya terminó de cerrarse la ventana.
        setTimeout(() => ir('inventario'), 150);
        return deshacer;
      },
    },
  }, {
    guardar: async (v, form) => {
      const otro = porNombre(v.nombre);
      const e = !v.nombre ? { nombre: 'Escribe el nombre' } : otro && otro.id !== id && !otro.archivado ? { nombre: 'Ya tienes otro con ese nombre' } : {};
      if (hayErrores(form, e)) return null;
      const deshacer = await enLote((l) => l.cambiar('productos', id, { nombre: v.nombre, precio: v.precio > 0 ? v.precio : 0 }));
      return () => avisoConDeshacer('Guardado', deshacer);
    },
  });
}

// ---------- Pantallas ----------

function renderInventario(cont) {
  const productos = store.datos().productos.filter((p) => !p.archivado).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
    .map((p) => ({ p, est: estado(p) }));
  pintar(cont, html`<div class="pila">
    ${productos.length ? html`<p class="centro">Tu mercancía vale</p><p class="dato-grande centro">${formatoPesos(productos.reduce((s, x) => s + x.est.valorInventario, 0))}</p>`
      : html`<p class="texto-2 centro">Todavía no has anotado mercancía.</p>`}
    ${boton('Compré mercancía', { bloque: true, attrs: { 'data-accion': 'compra' } })}
    ${buscador('productos', productos.length)}
    ${productos.length ? html`<div class="lista">${productos.map(({ p, est }) => conNombre(p.nombre, fila({
      titulo: p.nombre, subtitulo: quedan(est.unidades), derecha: p.precio > 0 ? cifra(p.precio, { tam: 's' }) : '', ruta: `producto?id=${encodeURIComponent(p.id)}`,
    })))}</div>` : ''}
  </div>`, { compra: () => abrirCompra() });
  conectarBuscador(cont, 'productos');
}

function renderProducto(cont, { id }) {
  const d = store.datos();
  const p = d.productos.find((x) => x.id === id && !x.archivado);
  if (!p) { pintar(cont, noEsta('Ese producto ya no está')); return; }
  const est = estado(p);
  const movs = d.movInventario.filter((m) => m.productoId === id).sort((a, b) => b.fecha.localeCompare(a.fecha) || String(b.createdAt).localeCompare(String(a.createdAt)));
  const dice = (m) => (m.tipo === 'compra' ? `Compraste ${m.unidades}` : m.tipo === 'ajuste' ? `Corregiste: ${m.unidades > 0 ? '+' : ''}${m.unidades}`
    : m.prestamoId ? `Fiaste ${m.unidades}` : `Vendiste ${m.unidades}`);
  const dato = (r, v) => html`<div><dt>${r}</dt><dd>${v}</dd></div>`;
  pintar(cont, html`<div class="pila">
    <h2 class="centro">${p.nombre}</h2>
    <p class="dato-grande centro">${quedan(est.unidades)}</p>
    <dl class="datos">
      ${dato('Te cuesta', est.costoPromedio > 0 ? formatoPesos(Math.round(est.costoPromedio)) : 'Sin dato')}
      ${dato('Lo vendes a', p.precio > 0 ? formatoPesos(p.precio) : 'Sin precio')}
      ${dato('Has ganado', formatoPesos(est.gananciaTotal))}
    </dl>
    ${boton('Vendí', { bloque: true, attrs: { 'data-accion': 'venta' } })}
    ${boton('Compré más', { variante: 'secundario', bloque: true, attrs: { 'data-accion': 'compra' } })}
    ${movs.length ? html`<h3 class="seccion-titulo">Lo anotado</h3><div class="lista">${movs.map((m) => fila({
      titulo: dice(m), subtitulo: formatoFecha(m.fecha), derecha: m.tipo === 'ajuste' ? '' : cifra(m.valor, { tam: 's' }), attrs: { 'data-accion': 'corregir', 'data-id': m.id },
    }))}</div>` : ''}
    ${boton('Corregir cuántos hay', { variante: 'texto', bloque: true, attrs: { 'data-accion': 'cuantos' } })}
    ${boton('Cambiar nombre o precio', { variante: 'texto', bloque: true, attrs: { 'data-accion': 'cambiar' } })}
  </div>`, {
    venta: () => abrirVenta({ productoId: id }),
    compra: () => abrirCompra({ productoId: id }),
    corregir: (el) => corregir({ col: 'movInventario', id: el.dataset.id }),
    cuantos: () => corregirCuantos(p),
    cambiar: () => cambiarProducto(p),
  });
}

registrarPantalla('inventario', { titulo: 'Inventario', pestaña: 'inventario', render: renderInventario });
registrarPantalla('producto', { titulo: 'Producto', pestaña: 'inventario', atras: 'inventario', render: renderProducto });
