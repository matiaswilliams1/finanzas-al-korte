// Todo lo anotado en palabras, de lo más nuevo a lo más viejo. Puro: `valor` es lo mismo que core/capital.js suma a cada cuenta.
export function loAnotado(datos) {
  const vivos = (l) => (l || []).filter((x) => x && !x.deleted);
  const prestamos = vivos(datos.prestamos);
  const movs = vivos(datos.movInventario);
  const cliente = (id) => vivos(datos.clientes).find((c) => c.id === id)?.nombre || 'Un cliente';
  const producto = (id) => vivos(datos.productos).find((p) => p.id === id)?.nombre || 'producto';
  const out = [];
  const poner = (col, r, fecha, titulo, monto, valor = 0, cuentaId = null) => out.push({
    fecha, creado: r.createdAt || '', titulo, monto,
    valor: cuentaId ? valor : 0, cuentaId: cuentaId && valor ? cuentaId : null, ref: { col, id: r.id },
  });

  for (const p of prestamos) {
    if (p.origen === 'venta') {
      const m = movs.find((x) => x.prestamoId === p.id);
      const que = m ? `${m.unidades} de ${producto(m.productoId)}` : p.nota || 'algo';
      poner('prestamos', p, p.fechaInicio, `Le fiaste ${que} a ${cliente(p.clienteId)}`, p.totalDevolver);
    } else {
      poner('prestamos', p, p.fechaInicio, `Le prestaste a ${cliente(p.clienteId)}`, p.entregado, -p.entregado, p.importado ? null : p.cuentaId);
    }
  }
  for (const g of vivos(datos.pagos)) {
    if (g.tipo !== 'pago') continue;
    const p = prestamos.find((x) => x.id === g.prestamoId);
    poner('pagos', g, g.fecha, `Te abonó ${cliente(p?.clienteId)}`, g.valor, g.valor, g.cuentaId);
  }
  for (const m of vivos(datos.movimientos)) {
    const gasto = m.tipo === 'gasto';
    const que = gasto ? 'Gastaste' : m.venta ? 'Vendiste' : 'Te entró plata';
    poner('movimientos', m, m.fecha, m.nota ? `${que}: ${m.nota}` : que, m.valor, gasto ? -m.valor : m.valor, m.cuentaId);
  }
  for (const m of movs) {
    const n = producto(m.productoId);
    if (m.tipo === 'compra') {
      poner('movInventario', m, m.fecha, m.cuentaId ? `Compraste ${m.unidades} de ${n}` : `Anotaste ${m.unidades} de ${n} que ya tenías`, m.valor, -m.valor, m.cuentaId);
    } else if (m.tipo === 'venta') {
      // La venta que quedó debiendo ya sale por su deuda.
      if (!prestamos.some((p) => p.id === m.prestamoId)) poner('movInventario', m, m.fecha, `Vendiste ${m.unidades} de ${n}`, m.valor, m.valor, m.cuentaId);
    } else poner('movInventario', m, m.fecha, `Corregiste cuántas ${n} hay`, null);
  }
  return out.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.creado.localeCompare(a.creado));
}
