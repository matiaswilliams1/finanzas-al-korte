// Cuentas: con cuál pagar o cobrar, y el saldo con el que empieza. Módulo puro.

const vivos = (movs) => (movs || []).filter((m) => m && !m.deleted);

// Saldo inicial que hace que la cuenta tenga HOY `tieneHoy`: se le quita lo ya movido (saldoAhora − inicial).
export const saldoInicialPara = (tieneHoy, saldoAhora, inicial) => tieneHoy - (saldoAhora - (inicial || 0));

// Otras cuentas vivas que alcanzan para `valor`, de mayor a menor saldo.
// `excluir`: más cuentas que no se ofrecen (ej. el destino de una transferencia).
export function opcionesPago({ cuentas, saldos, valor, cuentaId, excluir = [] }) {
  // X33: una inversión (CDT) no se saca así no más: nunca se ofrece para pagar.
  return (cuentas || []).filter((c) => c && !c.deleted && !c.archivada && c.tipo !== 'inversion' && c.id !== cuentaId && !excluir.includes(c.id))
    .map((c) => ({ id: c.id, nombre: c.nombre, saldo: Number(saldos?.[c.id]) || 0 }))
    .filter((c) => c.saldo >= valor)
    .sort((a, b) => b.saldo - a.saldo);
}

// X33: para elegir por defecto, las inversiones solo si no hay otra cuenta.
export function cuentasDeDiario(cuentas) {
  const vivas = (cuentas || []).filter((c) => c && !c.deleted && !c.archivada);
  const otras = vivas.filter((c) => c.tipo !== 'inversion');
  return otras.length ? otras : vivas;
}

// V12: última cuenta usada para pagar ('sale') o para cobrar ('entra'); respaldo efectivo, primera viva, ''.
export function cuentaReciente(datos, sentido, { sinRespaldo = false } = {}) {
  const d = datos || {};
  const vivas = cuentasDeDiario(d.cuentas);
  const candidatos = [];
  const sale = sentido === 'sale';
  const sumar = (lista, ok) => { for (const x of vivos(lista)) if (x.cuentaId && ok(x)) candidatos.push(x); };
  if (sale) {
    sumar(d.movimientos, (m) => m.tipo === 'gasto');
    sumar(d.pagosDeuda, () => true);
    sumar(d.pagosTarjeta, () => true);
    sumar(d.movInventario, (m) => m.tipo === 'compra');
  } else {
    sumar(d.movimientos, (m) => m.tipo === 'ingreso');
    sumar(d.pagos, (p) => p.tipo === 'pago');
    sumar(d.serviciosPrestados, (s) => s.estado === 'cobrado');
    sumar(d.movInventario, (m) => m.tipo === 'venta');
    sumar(d.comisiones, (c) => c.estado === 'cobrada');
  }
  candidatos.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const hallada = candidatos.find((x) => vivas.some((c) => c.id === x.cuentaId));
  if (hallada) return hallada.cuentaId;
  if (sinRespaldo) return '';
  return (vivas.find((c) => c.tipo === 'efectivo') || vivas[0])?.id || '';
}
