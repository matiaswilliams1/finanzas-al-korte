// Perfiles de la guía y reglas de «qué se muestra». Módulo puro, sin DOM.
import { modulosEfectivos, NEGOCIOS_GUIA } from '../data/esquema.js';

export const PERFILES_GUIA = [
  { id: 'conductor', nombre: 'Conductor', emoji: '🚗', texto: 'Manejo carro o moto', sub: 'taxi, plataforma, mototaxi', categorias: ['cat-carreras', 'cat-gasolina', 'cat-lavado', 'cat-peajes', 'cat-soat', 'cat-mantenimiento'], fijos: [{ emoji: '🚗', nombre: 'Cuota del carro o moto', categoriaId: 'cat-transporte' }] },
  { id: 'domicilios', nombre: 'Domiciliario en bici o a pie', emoji: '🚲', texto: 'Hago domicilios en bici o a pie', sub: 'Rappi, mensajería, a pie', categorias: ['cat-domicilios', 'cat-comida', 'cat-transporte', 'cat-hormiga'], fijos: [] },
  { id: 'empleado', nombre: 'Empleado', emoji: '👔', texto: 'Soy empleado/a', sub: 'recibo sueldo', categorias: ['cat-sueldo', 'cat-mercado', 'cat-transporte', 'cat-comida', 'cat-hormiga'], fijos: [{ emoji: '💵', nombre: 'Sueldo', categoriaId: 'cat-sueldo', tipo: 'ingreso' }] },
  { id: 'pensionado', nombre: 'Pensionado', emoji: '🧓', texto: 'Soy pensionado/a', sub: 'recibo pensión', categorias: ['cat-pension', 'cat-mercado', 'cat-medicamentos', 'cat-servicios', 'cat-salud'], fijos: [{ emoji: '🧓', nombre: 'Pensión', categoriaId: 'cat-pension', tipo: 'ingreso' }] },
  { id: 'estudiante', nombre: 'Estudiante', emoji: '🎓', texto: 'Estudio', sub: 'mesada o trabajo por horas', categorias: ['cat-mesada', 'cat-hormiga', 'cat-comida', 'cat-transporte', 'cat-diversion'], fijos: [{ emoji: '💌', nombre: 'Mesada', categoriaId: 'cat-mesada', tipo: 'ingreso' }] },
  { id: 'gastos', nombre: 'Gastos del hogar', emoji: '📒', texto: 'Solo quiero controlar mis gastos', sub: 'sin negocio ni préstamos', categorias: ['cat-mercado', 'cat-hormiga', 'cat-servicios', 'cat-colegio', 'cat-medicamentos'], fijos: [] },
];

// Primera pregunta de la guía: «¿Qué negocio tienes?». `mod`: lo que prende; `perfil`: el perfil que marca; `nombre`: el del negocio.
export const TIPOS_NEGOCIO = [
  { id: 'tienda', emoji: '🏪', texto: 'Tienda', mod: 'compraventa', nombre: 'Mi tienda' },
  { id: 'peluqueria', emoji: '💈', texto: 'Peluquería o barbería', mod: 'servicios', nombre: 'Mi peluquería' },
  { id: 'ropa', emoji: '👗', texto: 'Vendo ropa o por catálogo', mod: 'compraventa', nombre: 'Ropa y catálogo' },
  { id: 'comida', emoji: '🍲', texto: 'Comida o restaurante', mod: 'compraventa', nombre: 'Mi comida' },
  { id: 'prestamista', emoji: '💸', texto: 'Presto plata', mod: 'prestamos', nombre: 'Préstamos' },
  { id: 'profesional', emoji: '💼', texto: 'Abogado, consultor o servicios', mod: 'servicios', nombre: 'Servicios' },
  { id: 'conductor', emoji: '🚗', texto: 'Manejo carro o moto', perfil: 'conductor', nombre: 'Mi carro o moto' },
  { id: 'domicilios', emoji: '🛵', texto: 'Hago domicilios', perfil: 'domicilios', nombre: 'Domicilios' },
  { id: 'finca', emoji: '🌱', texto: 'Finca o cosecha', mod: 'compraventa', nombre: 'Mi finca' },
  { id: 'dias', emoji: '🧹', texto: 'Trabajo por días', sub: 'me pagan cada día; lo anotas en «Ingreso»', perfil: 'gastos' },
  { id: 'ninguno', emoji: '🙋', texto: 'No tengo negocio' },
];

// Marca o desmarca un tipo; «No tengo negocio» no va con los demás.
export function alternarTipo(ids, id) {
  const l = [...(ids || [])];
  if (l.includes(id)) return l.filter((x) => x !== id);
  return id === 'ninguno' ? [id] : [...l.filter((x) => x !== 'ninguno'), id];
}

// Un negocio por tipo marcado, con id fijo (dos aparatos no duplican): el primero de cada módulo usa el de fábrica.
export function negociosDeTipos(ids) {
  const usados = new Set();
  return TIPOS_NEGOCIO.filter((t) => t.nombre && (ids || []).includes(t.id)).map((t) => {
    const primero = t.mod && !usados.has(t.mod);
    if (primero) usados.add(t.mod);
    return { id: primero ? NEGOCIOS_GUIA[t.mod][0] : `neg-${t.id}`, nombre: t.nombre, mod: t.mod || null };
  });
}

export const CATEGORIAS_PERFIL = [
  { id: 'cat-carreras', emoji: '🚕', nombre: 'Carreras', tipo: 'ingreso' },
  { id: 'cat-gasolina', emoji: '⛽', nombre: 'Gasolina', tipo: 'gasto' },
  { id: 'cat-lavado', emoji: '🧽', nombre: 'Lavado', tipo: 'gasto' },
  { id: 'cat-peajes', emoji: '🛣️', nombre: 'Peajes', tipo: 'gasto' },
  { id: 'cat-soat', emoji: '📄', nombre: 'SOAT', tipo: 'gasto' },
  { id: 'cat-mantenimiento', emoji: '🔧', nombre: 'Mantenimiento', tipo: 'gasto' },
  { id: 'cat-sueldo', emoji: '💵', nombre: 'Sueldo', tipo: 'ingreso' },
  { id: 'cat-pension', emoji: '🧓', nombre: 'Pensión', tipo: 'ingreso' },
  { id: 'cat-mercado', emoji: '🛒', nombre: 'Mercado', tipo: 'gasto' },
  { id: 'cat-colegio', emoji: '🎒', nombre: 'Colegio y útiles', tipo: 'gasto' },
  { id: 'cat-medicamentos', emoji: '💊', nombre: 'Medicamentos', tipo: 'gasto' },
  { id: 'cat-hormiga', emoji: '🐜', nombre: 'Gastos hormiga', tipo: 'gasto' },
  { id: 'cat-domicilios', emoji: '🛵', nombre: 'Domicilios', tipo: 'ingreso' },
  { id: 'cat-mesada', emoji: '💌', nombre: 'Mesada', tipo: 'ingreso' },
];

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const vivos = (l) => (Array.isArray(l) ? l : []).filter((x) => x && !x.deleted);

// Categorías del perfil que faltan. Una borrada con ese id se devuelve para volver a fijarla.
export function categoriasACrear(idsPerfil, categoriasExistentes) {
  const todas = Array.isArray(categoriasExistentes) ? categoriasExistentes : [];
  const vivas = vivos(todas);
  const quiere = new Set();
  for (const p of PERFILES_GUIA) if ((idsPerfil || []).includes(p.id)) p.categorias.forEach((c) => quiere.add(c));
  return CATEGORIAS_PERFIL.filter((c) => quiere.has(c.id)
    && !vivas.some((x) => x.id === c.id || (x.tipo === c.tipo && norm(x.nombre) === norm(c.nombre))));
}

// R6 #10: ¿trabaja por cuenta propia? (negocio de ventas, servicios o comisiones, o conductor/domiciliario). Un pensionado no.
export const trabajaPorCuentaPropia = (mods, perfiles) => {
  const m = mods instanceof Set ? mods : new Set(mods || []);
  const p = perfiles instanceof Set ? perfiles : new Set(perfiles || []);
  return ['compraventa', 'servicios', 'comisiones'].some((k) => m.has(k)) || p.has('conductor') || p.has('domicilios');
};

export const ORDEN_PERFIL = ['conductor', 'domicilios', 'empleado', 'pensionado', 'estudiante', 'gastos'];
export const perfilDeGuia = (ids) => ORDEN_PERFIL.find((p) => (ids || []).includes(p)) || null;
// C11: todos los perfiles marcados en la guía, en orden.
export const perfilesDeGuia = (ids) => ORDEN_PERFIL.filter((p) => (ids || []).includes(p));

// Perfiles guardados: ajustes.perfiles, o el único ajustes.perfil de antes.
export function perfilesDe(ajustes) {
  if (Array.isArray(ajustes?.perfiles) && ajustes.perfiles.length) return ajustes.perfiles.filter(Boolean);
  return [ajustes?.perfil].filter(Boolean);
}

// «Conductor · Gastos del hogar»
export const nombresPerfiles = (ids) => perfilesDeGuia(ids).map((id) => PERFILES_GUIA.find((p) => p.id === id)?.nombre).filter(Boolean).join(' · ');

export function usaNegocios(datos) {
  const mods = modulosEfectivos(datos?.ajustes, datos);
  return vivos(datos?.negocios).some((n) => n.id !== 'neg-personal' && (n.id !== 'neg-prestamos' || mods.has('prestamos')));
}

// Equipo y socios solo le sirve a quien cobra por su trabajo o ya anotó a alguien.
export const usaEquipo = (datos) => vivos(datos?.equipo).length > 0
  || ['compraventa', 'servicios', 'comisiones'].some((m) => modulosEfectivos(datos?.ajustes, datos).has(m));

export function esTienda({ negocios, ajustes } = {}) {
  if (ajustes?.perfil === 'tienda') return true;
  return vivos(negocios).some((n) => n.id !== 'neg-personal' && /tienda|miscel|granero|abarrot|surti|minimercado|minimarket/.test(norm(n.nombre)));
}

export function palabrasCredito(datos) {
  return esTienda({ negocios: datos?.negocios, ajustes: datos?.ajustes })
    ? { singular: 'Fiado', plural: 'Fiados', porCobrar: 'Fiados por cobrar', saldada: 'Cuenta saldada' }
    : { singular: 'Venta a crédito', plural: 'Ventas a crédito', porCobrar: 'Ventas a crédito por cobrar', saldada: 'Cuenta saldada' };
}

// Nunca cambia el negocio de un registro existente.
export const negocioAlGuardar = (valor, existente, porDefecto = 'neg-personal') => valor || existente?.negocioId || porDefecto;

export const mostrarNegocio = (datos, existente) => !!(usaNegocios(datos) || (existente?.negocioId && existente.negocioId !== 'neg-personal'));

// ---------- Perfiles que se notan (tanda D) ----------

export function rasgosPerfil(ajustes) {
  const ps = perfilesDe(ajustes);
  return Object.fromEntries(ORDEN_PERFIL.map((p) => [p, ps.includes(p)]));
}

const MODS_OFICIO = {
  prestamos: ['cat-transporte', 'cat-celular', 'cat-comida'],
  compraventa: ['cat-ventas', 'cat-transporte', 'cat-servicios', 'cat-arriendo'],
  servicios: ['cat-honorarios', 'cat-seguridad-social', 'cat-transporte', 'cat-celular'],
  comisiones: ['cat-comisiones', 'cat-transporte'],
};

// Categorías de arranque según el oficio, sin repetir. `explicitos`: módulos que la persona eligió.
export function categoriasDelOficio(ajustes, explicitos = new Set()) {
  const ps = perfilesDe(ajustes);
  const ex = new Set(explicitos || []);
  const out = [];
  const poner = (l) => l.forEach((c) => { if (!out.includes(c)) out.push(c); });
  for (const id of ORDEN_PERFIL) if (ps.includes(id)) poner(PERFILES_GUIA.find((p) => p.id === id).categorias);
  for (const m of Object.keys(MODS_OFICIO)) if (ex.has(m)) poner(MODS_OFICIO[m]);
  return out.length ? out : ['cat-comida', 'cat-transporte', 'cat-hormiga', 'cat-servicios'];
}

// «Personas» para quien solo es pensionado y presta; «Clientes» si además vende o presta servicios.
export function palabraClientes(datos) {
  const mods = modulosEfectivos(datos?.ajustes, datos);
  const trabajo = ['compraventa', 'servicios', 'comisiones'].some((m) => mods.has(m));
  return perfilesDe(datos?.ajustes).includes('pensionado') && !trabajo ? 'Personas' : 'Clientes';
}

const FRASES_PERFIL = {
  conductor: 'Inicio te muestra cuánto te queda limpio hoy y la cuota del carro',
  domicilios: 'Botón «+ Domicilio» en Inicio, sin gasolina, SOAT ni peajes',
  empleado: 'Con tu día de sueldo calculamos cuánto puedes gastar hasta que llegue',
  pensionado: 'Ves cuánta plata tienes en cada cuenta y puedes usar letra grande',
  estudiante: 'Atajos «Tinto» y «Snack», y cuánto llevas en gastos hormiga (los pequeños de cada día)',
  gastos: 'Inicio te dice cuánto puedes gastar después de tus pagos',
};
const FRASES_MOD = {
  prestamos: 'Inicio te muestra lo que cobras hoy y tu capital total',
  deudas: 'Inicio te muestra tu plan para salir de deudas y el siguiente pago',
  tarjetas: 'Ves la fecha de pago de cada tarjeta y la apartamos de lo que puedes gastar',
  metas: 'Lo que apartes para tu meta se resta de lo que puedes gastar',
  compraventa: 'Vendes en pocos toques y ves cuánto ganas',
  servicios: 'Ves quién te debe y cobras con un toque',
  comisiones: 'Anotas tus comisiones por cobrar',
};
const NOMBRE_MOD = { prestamos: 'Presto plata', compraventa: 'Compro y vendo', servicios: 'Presto servicios', comisiones: 'Gano comisiones' };

// Frases cortas (máx. 5) de qué cambia en la app con lo elegido. `mods`: Set o lista de módulos.
export function queCambia(perfiles, mods, haySueldo = true) {
  const ps = perfilesDeGuia(perfiles);
  const m = new Set(mods || []);
  const out = ps.map((p) => (p === 'empleado' && !haySueldo
    ? 'Pon tu sueldo en Gastos e ingresos fijos y te decimos cuánto puedes gastar hasta que llegue' : FRASES_PERFIL[p]));
  for (const k of Object.keys(FRASES_MOD)) {
    if (!m.has(k)) continue;
    out.push(k === 'prestamos' && ps.includes('pensionado') ? 'Ves quién te debe y anotas sus abonos en 2 toques' : FRASES_MOD[k]);
  }
  return out.slice(0, 5);
}

// «Estudiante · Domiciliario en bici o a pie»; sin perfiles, las actividades de trabajo; si no, «Gastos del hogar».
export function resumenPerfil(perfiles, mods) {
  const m = new Set(mods || []);
  const nombres = perfilesDeGuia(perfiles).map((id) => PERFILES_GUIA.find((p) => p.id === id).nombre);
  const trabajo = Object.keys(NOMBRE_MOD).filter((k) => m.has(k)).map((k) => NOMBRE_MOD[k]);
  return [...nombres, ...trabajo].join(' · ') || 'Gastos del hogar';
}
