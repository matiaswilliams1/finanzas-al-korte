// Unión de documentos por registro (módulo puro). Gana el updatedAt más reciente; nunca se pierde un id.
import { COLECCIONES, VERSION_ESQUEMA, FECHA_FABRICA } from './esquema.js';
import { unirEdiciones } from '../core/deudas.js';

function estable(v) {
  return JSON.stringify(v, (k, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : x);
}

/** Hora de un cambio nuevo: siempre después de lo que reemplaza, aunque el reloj del celular esté atrasado. */
export const horaTras = (previa, en = new Date().toISOString()) => (previa && previa >= en ? new Date(Date.parse(previa) + 1).toISOString() : en);

/** ¿`de` trae algo que `a` no tiene, o lo trae más reciente? */
export function traeAlgo(de, a) {
  for (const [c, lista] of Object.entries(de.colecciones || {})) {
    const horas = new Map((a.colecciones?.[c] || []).map((r) => [r.id, r.updatedAt || '']));
    for (const r of lista || []) if (!horas.has(r.id) || (r.updatedAt || '') > horas.get(r.id)) return true;
  }
  return (de.ajustes?.updatedAt || '') > (a.ajustes?.updatedAt || '');
}

export function unirRegistros(a, b) {
  if (!a) return b;
  if (!b) return a;
  const ua = a.updatedAt || '';
  const ub = b.updatedAt || '';
  if (ua !== ub) return ua > ub ? a : b;
  if (!!a.deleted !== !!b.deleted) return a.deleted ? a : b;
  return estable(a) >= estable(b) ? a : b;
}

const NO_SON_DATOS = new Set(['categorias', 'negocios', 'fotos', 'actividad', 'logros', 'historial']); // los crea la app o la guía
export const tieneDatos = (doc) => COLECCIONES.some((c) => !NO_SON_DATOS.has(c) && doc.colecciones?.[c]?.length);

// Gana el bloque más reciente, pero las claves que solo trae el otro (módulos, guía, calendario) se conservan.
// Si un lado no tiene datos propios (celular nuevo, «Saltar» la guía), mandan los ajustes del que sí tiene.
function unirAjustes(a, b, datosA, datosB) {
  if (datosA !== datosB && a && b) {
    const [vacio, lleno] = datosA ? [b, a] : [a, b];
    const u = { ...vacio, ...lleno, updatedAt: [a.updatedAt || '', b.updatedAt || ''].sort().pop() };
    if (!lleno.modulos) delete u.modulos; // copia vieja: las secciones se deducen de sus datos
    return u;
  }
  const g = unirRegistros(a, b);
  const p = g === a ? b : a;
  return { ...(p || {}), ...(g || {}) };
}

// La misma cuenta creada en dos celulares: la que no tiene saldo puesto nunca borra el saldo que alguien escribió en el otro.
function unirCuentas(a, b) {
  const g = unirRegistros(a, b);
  const p = g === a ? b : a;
  if (!g?.saldoPorPoner || g.deleted || !p || p.deleted || p.saldoPorPoner) return g;
  if (g.saldoQuitado > p.updatedAt && g.createdAt === p.createdAt) return g; // se le quitó a propósito después, y a esa misma: no a otra que nació aparte en otro celular
  // Un instante después de las dos: así otra pestaña que tenga la versión sin saldo no la guarda encima.
  const t = Date.parse(g.updatedAt);
  return { ...g, saldoInicial: p.saldoInicial, saldoPorPoner: false, ...(t && { updatedAt: new Date(t + 1).toISOString() }) };
}

// La app no deja borrar un cliente con deudas, un producto con movimientos ni una cuenta con plata que entró o salió.
// Si un celular lo borró mientras el otro lo usaba, vuelve: si no, quedaría una deuda «Sin nombre» o plata por fuera del Capital.
function revivirUsados(cols, local, remoto) {
  const vivos = (c) => cols[c].filter((r) => !r.deleted);
  const sinPrestamo = new Set(cols.prestamos.filter((p) => p.deleted).map((p) => p.id)); // sus abonos no cuentan ni se ven
  const usados = {
    clientes: () => vivos('prestamos').map((p) => p.clienteId),
    productos: () => vivos('movInventario').map((m) => m.productoId),
    cuentas: () => [
      ...vivos('movimientos').flatMap((m) => [m.cuentaId, m.cuentaDestinoId]), ...vivos('movInventario').map((m) => m.cuentaId),
      ...vivos('pagos').filter((g) => g.tipo === 'pago' && !sinPrestamo.has(g.prestamoId)).map((g) => g.cuentaId),
      ...vivos('prestamos').filter((p) => p.entregado > 0 && !p.importado && p.origen !== 'venta').map((p) => p.cuentaId),
    ],
  };
  for (const [c, de] of Object.entries(usados)) {
    if (!cols[c].some((r) => r.deleted)) continue;
    const ids = new Set(de());
    cols[c] = cols[c].map((r) => {
      if (!r.deleted || !ids.has(r.id)) return r;
      const conDatos = [local, remoto].map((d) => d.colecciones?.[c]?.find((x) => x.id === r.id)).filter((x) => x?.nombre);
      return conDatos.length ? { ...conDatos.reduce(unirRegistros), deleted: false, updatedAt: horaTras(r.updatedAt, r.updatedAt) } : r;
    });
  }
}

export function unirDocumentos(local, remoto) {
  const colecciones = {};
  // También las colecciones desconocidas (de una versión futura): nunca se pierden al unir.
  const nombres = new Set(COLECCIONES);
  for (const doc of [local, remoto]) for (const [c, l] of Object.entries(doc.colecciones || {})) if (Array.isArray(l)) nombres.add(c);
  // Los pagos primero: unir una deuda editada en dos aparatos necesita los de ambos.
  for (const c of [...nombres].sort((x, y) => (y === 'pagosDeuda') - (x === 'pagosDeuda'))) {
    const mapa = new Map();
    for (const r of [...(local.colecciones?.[c] || []), ...(remoto.colecciones?.[c] || [])]) {
      const previo = mapa.get(r.id);
      mapa.set(r.id, (c === 'deudas' && previo && unirEdiciones(previo, r, colecciones.pagosDeuda)) || (c === 'cuentas' ? unirCuentas : unirRegistros)(previo, r));
    }
    colecciones[c] = [...mapa.values()].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  }
  revivirUsados(colecciones, local, remoto);
  return {
    app: 'finanzas-al-korte',
    version: Math.max(local.version || 1, remoto.version || 1, VERSION_ESQUEMA),
    actualizado: [local.actualizado, remoto.actualizado, FECHA_FABRICA].filter(Boolean).sort().pop(),
    ajustes: unirAjustes(local.ajustes, remoto.ajustes, tieneDatos(local), tieneDatos(remoto)),
    colecciones,
  };
}

// ---------- Volver a una copia y cuentas repetidas ----------
const NO_VOLVER = new Set(['fotos', 'actividad', 'logros', 'historial']); // las fotos no se tocan; lo demás lo anota la app sola
const sinMarca = (r) => estable({ ...r, updatedAt: undefined });

// Deja `actual` como `copia` (ambos ya migrados). Todo queda con la hora `en` para que gane al unir con Drive u otro celular.
// Devuelve el documento nuevo (no muta), cuántos registros cambian a la vista y si la copia trae algo borrado o cambiado aquí después.
export function volverADocumento(actual, copia, ajustesCopia, en = new Date().toISOString()) {
  const todos = [actual, copia].flatMap((d) => Object.values(d.colecciones).flat()).map((r) => r.updatedAt || '');
  const tope = todos.reduce((m, x) => (x > m ? x : m), '');
  const t = horaTras(tope, en); // un reloj adelantado no le gana a volver
  const colecciones = {};
  let cambios = 0, traeViejo = false;
  for (const c of new Set([...Object.keys(actual.colecciones), ...Object.keys(copia.colecciones)])) {
    const mios = new Map((actual.colecciones[c] || []).map((r) => [r.id, r]));
    if (NO_VOLVER.has(c)) { colecciones[c] = [...mios.values()]; continue; }
    const suyos = new Map((copia.colecciones[c] || []).map((r) => [r.id, r]));
    colecciones[c] = [...new Set([...mios.keys(), ...suyos.keys()])].sort().map((id) => {
      const mio = mios.get(id), suyo = suyos.get(id);
      const queda = suyo && !suyo.deleted;
      const hay = mio && !mio.deleted;
      if (queda && (!hay || sinMarca(mio) !== sinMarca(suyo))) {
        cambios++;
        if (mio && (mio.deleted || (mio.updatedAt || '') > (suyo.updatedAt || ''))) traeViejo = true;
      } else if (!queda && hay) cambios++;
      return queda ? { ...suyo, updatedAt: t, ...(suyo.saldoPorPoner && { saldoQuitado: t }) } : { ...(mio || suyo), deleted: true, updatedAt: t };
    });
  }
  // El calendario es de la cuenta de Google: se queda el de ahora. Las listas de «ya hecho» que la copia no traía quedan vacías.
  const ajustes = { ...actual.ajustes, ...ajustesCopia, updatedAt: t };
  for (const [k, v] of Object.entries(actual.ajustes || {})) if (Array.isArray(v) && ajustesCopia?.[k] === undefined) ajustes[k] = [];
  if (actual.ajustes?.calendario === undefined) delete ajustes.calendario;
  else ajustes.calendario = actual.ajustes.calendario;
  return { doc: { ...actual, ajustes, colecciones }, cambios, traeViejo };
}

// De lo borrado solo queda la marca: nombre, cédula, dirección y demás datos de la persona no siguen guardados ni viajan en las copias o en Drive.
// Las fotos no: su marca dice qué archivo falta quitar.
export function soloLaMarca(doc, antesDe) {
  const vaciar = (r) => (r.deleted && (r.updatedAt || '') < antesDe ? { id: r.id, createdAt: r.createdAt, updatedAt: r.updatedAt, deleted: true } : r);
  return { ...doc, colecciones: Object.fromEntries(Object.entries(doc.colecciones).map(([c, l]) => [c, c === 'fotos' ? l : l.map(vaciar)])) };
}

const nombreCuenta = (c) => `${String(c.nombre || '').normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()}|${c.tipo || ''}`;

// La primera vez que se juntan dos aparatos. Devuelve `local` u otra copia; no muta. `en` vacío: nada cambia de fecha.
// - Cuenta de `local` que solo repite una de `otro` (mismo nombre y tipo, sin ningún movimiento ni referencia): queda
//   borrada, para no sumar la plata dos veces.
// - Dos cuentas que nacieron por separado con el mismo id (la guía lo pone fijo) y otro saldo: manda la de `otro`. Si la de
//   aquí ya tiene movimientos, sigue aparte («Efectivo 2») con todo lo suyo: así no se pierde la plata de ninguna.
export function sinCuentasRepetidas(local, otro, en = new Date().toISOString()) {
  const suyas = (otro.colecciones?.cuentas || []).filter((c) => !c.deleted);
  if (!suyas.length) return local;
  const porId = new Map(suyas.map((c) => [c.id, c]));
  const ids = new Set((local.colecciones.cuentas || []).map((c) => c.id));
  const nuevas = suyas.filter((c) => !ids.has(c.id));
  const resto = JSON.stringify([local.ajustes, Object.entries(local.colecciones).filter(([c]) => c !== 'cuentas').map(([, l]) => l.filter((r) => !r.deleted))]);
  const usada = (c) => resto.includes(JSON.stringify(c.id));
  const aparte = []; // [id viejo, id nuevo], como van en el texto del registro
  const marca = (...rs) => { const u = rs.map((r) => r.updatedAt || '').sort().pop(); return en ? horaTras(u, en) : u; };
  let cambio = false;
  const cuentas = local.colecciones.cuentas.flatMap((c) => {
    if (c.deleted) return [c];
    const misma = porId.get(c.id);
    if (misma) {
      if (misma.createdAt === c.createdAt || misma.saldoInicial === c.saldoInicial || misma.saldoPorPoner || c.saldoPorPoner) return [c];
      cambio = true;
      const queda = { ...misma, updatedAt: en ? marca(misma, c) : misma.updatedAt };
      if (!usada(c)) return [queda];
      const id = `${c.id}-${String(c.createdAt).replace(/\D/g, '')}`; // fijo: si se corta el internet, el segundo intento no crea otra
      aparte.push([JSON.stringify(c.id), JSON.stringify(id)]);
      return [queda, { ...c, id, nombre: `${c.nombre} 2`, updatedAt: marca(c) }];
    }
    if (usada(c)) return [c];
    const i = nuevas.findIndex((o) => nombreCuenta(o) === nombreCuenta(c) && !(o.saldoPorPoner && !c.saldoPorPoner)); // un saldo escrito aquí no se cambia por uno sin poner
    if (i < 0) return [c];
    nuevas.splice(i, 1);
    cambio = true;
    return [{ ...c, deleted: true, updatedAt: marca(c) }];
  });
  if (!cambio) return local;
  const conLaNueva = (r) => {
    const antes = JSON.stringify(r);
    const texto = aparte.reduce((t, [viejo, nuevo]) => t.replaceAll(viejo, nuevo), antes);
    return texto === antes ? r : { ...JSON.parse(texto), updatedAt: marca(r) };
  };
  const demas = aparte.length ? Object.fromEntries(Object.entries(local.colecciones).map(([c, l]) => [c, l.map(conLaNueva)])) : local.colecciones;
  return { ...local, colecciones: { ...demas, cuentas } };
}
