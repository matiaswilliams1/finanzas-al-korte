// Todos los movimientos de plata en una sola lista: cuentas, tarjetas y deudas. Módulo puro.
import { entradas, saldosCuentas } from './capital.js';
import { estadoTarjeta, transaccionesTarjetas } from './tarjetas.js';
import { capitalPendienteDeuda } from './deudas.js';
import { hoy as hoyBogota } from './fechas.js';

const vivos = (l) => (l || []).filter((x) => x && !x.deleted);
const sinTildes = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const sumar = (l, f) => l.reduce((s, x) => s + f(x), 0);

// Del más reciente al más antiguo; el saldo inicial queda debajo de todo lo de su día.
const orden = (a, b) => b.fecha.localeCompare(a.fecha) || (!!a.inicial - !!b.inicial) || String(b.createdAt).localeCompare(String(a.createdAt));

export function todosLosMovimientos(datos, hoy) {
  const cuentas = new Map(vivos(datos.cuentas).map((c) => [c.id, c]));
  const tarjetas = new Map(vivos(datos.tarjetas).map((t) => [t.id, t]));
  const out = [];
  const poner = ({ fecha, valor, titulo, detalle = '', ref, medio, clase, createdAt = '', transferencia = false, inicial = false, cuentaId = null, yaEnSaldo = false }) =>
    out.push({ fecha, valor, titulo, detalle, ref, medio, clase, createdAt, transferencia, inicial, cuentaId, yaEnSaldo, quedo: null, debes: null });
  const deCuenta = (id) => ({ cuentaId: id, medio: cuentas.get(id)?.nombre || 'otra cuenta', clase: cuentas.get(id)?.tipo === 'efectivo' ? 'efectivo' : 'cuenta' });

  const movs = entradas(datos);
  for (const e of movs) poner({ ...e, ...deCuenta(e.cuentaId), createdAt: e.c });
  for (const c of cuentas.values()) {
    const inicial = c.saldoInicial; // el que la persona escribió
    if (!inicial) continue;
    const creada = c.createdAt ? hoyBogota(new Date(c.createdAt)) : '';
    const fecha = movs.reduce((f, e) => (e.cuentaId === c.id && !e.yaEnSaldo && (!f || e.fecha < f) ? e.fecha : f), creada);
    poner({ ...deCuenta(c.id), fecha, valor: inicial, titulo: 'Saldo inicial', ref: { col: 'cuentas', id: c.id }, inicial: true });
  }

  for (const c of vivos(datos.comprasTarjeta)) {
    const t = tarjetas.get(c.tarjetaId);
    if (!t || c.fecha > hoy || (c.avance && c.cuentaId)) continue; // el avance ya sale como entrada a la cuenta
    poner({ fecha: c.fecha, valor: -c.valor, titulo: c.saldoInicial ? 'Lo que ya debías antes de Finanzas al Korte' : c.descripcion || 'Compra', detalle: c.nota || '',
      ref: { col: 'comprasTarjeta', id: c.id }, medio: t.nombre, clase: 'tarjeta', createdAt: c.createdAt, inicial: !!c.saldoInicial });
  }
  const ajustes = new Set(vivos(datos.ajustesExtracto).map((a) => `${a.tarjetaId}|${a.fechaCorte}`));
  for (const x of transaccionesTarjetas(datos, '0000-01-01', hoy)) {
    if (x.origen !== 'tarjetas') continue;
    poner({ fecha: x.fecha, valor: -x.valor, titulo: 'Intereses y manejo',
      detalle: ajustes.has(`${x.ref.id}|${x.fecha}`) ? 'Según tu extracto' : 'Calculado por Finanzas al Korte según tu tasa',
      ref: x.ref, medio: tarjetas.get(x.ref.id).nombre, clase: 'tarjeta', createdAt: '\uffff' }); // el corte va después de lo de ese día
  }

  out.sort(orden);
  const saldos = new Map();
  for (let i = out.length - 1; i >= 0; i--) {
    const m = out[i];
    if (!m.cuentaId || m.yaEnSaldo) continue; // X37: ya venía en el saldo escrito, no lo mueve
    m.quedo = (saldos.get(m.cuentaId) || 0) + m.valor;
    saldos.set(m.cuentaId, m.quedo);
  }
  return out;
}

// «debes»: cuánto se debía en esa tarjeta o deuda justo después. Se calcula solo para las filas que se muestran.
export function conDeuda(datos, filas, hoy) {
  const hasta = (lista, m) => (lista || []).filter((x) => x.fecha < m.fecha || (x.fecha === m.fecha && String(x.createdAt || '') <= String(m.createdAt)));
  const buscar = (col, id) => vivos(datos[col]).find((x) => x.id === id);
  return filas.map((m) => {
    const { col, id } = m.ref;
    if (col === 'pagosDeuda') {
      const pago = buscar('pagosDeuda', id);
      const d = pago && buscar('deudas', pago.deudaId);
      if (!d || d.estado === 'cerrada') return m;
      const todos = vivos(datos.pagosDeuda).filter((x) => x.deudaId === d.id);
      const previos = hasta(todos, m);
      // En el último pago se cuenta a hoy, para que cuadre con la pantalla de Deudas.
      return { ...m, debes: capitalPendienteDeuda(d, previos, previos.length === todos.length ? hoy : m.fecha) };
    }
    const tarjetaId = col === 'tarjetas' ? id : (col === 'comprasTarjeta' || col === 'pagosTarjeta') ? buscar(col, id)?.tarjetaId : null;
    const t = tarjetaId && buscar('tarjetas', tarjetaId);
    if (!t) return m;
    const recorte = (l) => hasta(l, m);
    return { ...m, debes: estadoTarjeta(t, recorte(datos.comprasTarjeta), recorte(datos.pagosTarjeta), datos.ajustesExtracto, m.fecha).saldo };
  });
}

const CLASES = {
  todo: () => true,
  efectivo: (m) => m.clase === 'efectivo',
  cuentas: (m) => m.clase === 'cuenta',
  tarjetas: (m) => ['comprasTarjeta', 'tarjetas', 'pagosTarjeta'].includes(m.ref.col),
  deudas: (m) => ['pagosDeuda', 'pagosTarjeta'].includes(m.ref.col),
};

export function filtrarMovimientos(lista, { mes = '', clase = 'todo', texto = '' } = {}) {
  const q = sinTildes(texto).trim();
  // «35.000», «35000» y «$35.000» buscan también por el valor.
  const num = /^\$?\s*\d[\d.]*$/.test(q) ? Number(q.replace(/\D/g, '')) : null;
  return lista.filter((m) => (!mes || m.fecha.slice(0, 7) === mes) && (CLASES[clase] || CLASES.todo)(m)
    && (!q || Math.abs(m.valor) === num || sinTildes(`${m.titulo} ${m.detalle} ${m.medio}`).includes(q)));
}

// Una compra con tarjeta y su pago no se suman dos veces: la compra va en «conTarjeta» y el pago en «salio».
export function totalesMovimientos(lista) {
  const t = { entro: 0, salio: 0, conTarjeta: 0, cargos: 0 };
  for (const m of lista) {
    if (m.transferencia || m.inicial) continue;
    if (m.ref.col === 'comprasTarjeta' && !m.cuentaId) t.conTarjeta -= m.valor;
    else if (m.ref.col === 'tarjetas') t.cargos -= m.valor;
    else if (m.valor > 0) t.entro += m.valor;
    else t.salio -= m.valor;
  }
  return t;
}

export function loQueResta(datos, hoy) {
  const cuentas = saldosCuentas(datos).filter(({ cuenta, saldo }) => !cuenta.archivada || saldo !== 0)
    .map(({ cuenta, saldo }) => ({ id: cuenta.id, nombre: cuenta.nombre, tipo: cuenta.tipo, saldo }));
  const tarjetas = vivos(datos.tarjetas).map((t) => {
    const e = estadoTarjeta(t, datos.comprasTarjeta, datos.pagosTarjeta, datos.ajustesExtracto, hoy);
    return { id: t.id, nombre: t.nombre, banco: t.banco, debes: e.saldo, cupoDisponible: e.cupoDisponible, archivada: t.archivada };
  }).filter((t) => !t.archivada || t.debes !== 0).map(({ archivada, ...t }) => t);
  const deudas = vivos(datos.deudas).filter((d) => d.estado !== 'cerrada')
    .map((d) => ({ id: d.id, nombre: d.acreedor, falta: capitalPendienteDeuda(d, datos.pagosDeuda || [], hoy) }))
    .filter((d) => d.falta > 0);
  return {
    cuentas, totalCuentas: sumar(cuentas, (c) => c.saldo),
    tarjetas, totalTarjetas: sumar(tarjetas, (t) => t.debes),
    deudas, totalDeudas: sumar(deudas, (d) => d.falta),
  };
}
