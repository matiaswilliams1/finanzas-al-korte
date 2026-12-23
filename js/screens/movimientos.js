// «Movimientos»: todo lo que entró y salió, por mes y con buscador.
import * as store from '../data/store.js';
import { html, montar, $, boton, cifra, fila, listaVacia } from '../ui/ui.js';
import { registrarPantalla } from '../ui/router.js';
import { todosLosMovimientos, conDeuda, filtrarMovimientos, totalesMovimientos } from '../core/movimientos.js';
import { formatoPesos } from '../core/dinero.js';
import { hoy, sumarDias, diaSemana, formatoCorto, NOMBRES_DIAS, MESES_CORTOS } from '../core/fechas.js';
import { pintar, abrirOrigen, sinDibujos } from './cuentas.js';

const PASO = 100;
// Se conservan mientras la app está abierta. mes null = el mes actual; '' = todos.
const filtro = { mes: null, texto: '' };
let limite = PASO;

// Al entrar desde otra pantalla se quitan los filtros; al volver de algo abierto desde la lista, se conservan.
const DETALLE = /#\/(prestamo|producto|cliente)\?/;
globalThis.addEventListener?.('hashchange', ({ oldURL, newURL }) => {
  if (!newURL.includes('#/movimientos') || oldURL.includes('#/movimientos') || DETALLE.test(oldURL)) return;
  Object.assign(filtro, { mes: null, texto: '' });
  limite = PASO;
});

registrarPantalla('movimientos', { titulo: 'Movimientos', pestaña: 'movimientos', atras: 'ajustes', render });

const mesTexto = (m) => `${MESES_CORTOS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
function diaTexto(f, hoyF) {
  if (f === hoyF) return 'Hoy';
  if (f === sumarDias(hoyF, -1)) return 'Ayer';
  if (!f) return 'Sin fecha';
  return `${NOMBRES_DIAS[diaSemana(f)]} ${formatoCorto(f)}${f.slice(0, 4) !== hoyF.slice(0, 4) ? ` ${f.slice(0, 4)}` : ''}`;
}

const linea = (texto, valor) => html`<div class="di-linea"><span class="texto-2">${texto}</span><strong>${valor}</strong></div>`;

function filaMov(m) {
  const titulo = sinDibujos(m.titulo);
  const repetido = titulo.toLowerCase().endsWith(String(m.detalle).toLowerCase()); // «Gasto · Gasolina» ya lo dice
  const sub = [m.medio, repetido ? '' : m.detalle,
    m.quedo === null ? '' : `quedó en ${formatoPesos(m.quedo)}`,
  ].filter(Boolean).join(' · ');
  return fila({
    titulo,
    subtitulo: sub,
    derecha: cifra(m.valor, { tam: 's', signo: true }),
    attrs: { 'data-accion': 'mov', 'data-col': m.ref.col, 'data-ref': m.ref.id },
  });
}

function resultados(datos, todos, mes, hoyF) {
  const lista = filtrarMovimientos(todos, { clase: 'todo', texto: filtro.texto, mes });
  if (!todos.length) return listaVacia({ titulo: 'Lo que anotes aparecerá aquí' });
  if (!lista.length) {
    // Sin filtros puestos, lo único que pasa es que este mes va vacío.
    const soloMes = mes === hoyF.slice(0, 7) && !filtro.texto.trim();
    return html`${listaVacia(soloMes
      ? { titulo: 'Este mes no hay movimientos', texto: 'Para ver los anteriores, toca el botón de abajo.' }
      : { titulo: 'No hay movimientos para mostrar', texto: 'Prueba con otra palabra u otro mes.' })}
      ${mes ? boton(soloMes ? 'Ver los meses anteriores' : 'Buscar en todos los meses', { variante: 'secundario', bloque: true, attrs: { 'data-accion': 'todos-los-meses' } }) : ''}`;
  }
  const t = totalesMovimientos(lista);
  const dias = new Map();
  for (const m of conDeuda(datos, lista.slice(0, limite), hoyF)) {
    if (!dias.has(m.fecha)) dias.set(m.fecha, []);
    dias.get(m.fecha).push(m);
  }
  return html`<section class="tarjeta" aria-label="Totales de lo que ves">
      ${linea('Entró', formatoPesos(t.entro))}
      ${linea('Salió', formatoPesos(t.salio))}
    </section>
    ${[...dias].map(([f, ms]) => html`<div class="pila pila--chica">
      <h2 class="seccion-titulo">${diaTexto(f, hoyF)}</h2>
      <div class="lista">${ms.map(filaMov)}</div>
    </div>`)}
    ${lista.length > limite ? boton(`Ver más (faltan ${lista.length - limite})`, { variante: 'secundario', bloque: true, attrs: { 'data-accion': 'mas' } }) : ''}`;
}

function render(cont) {
  const d = store.datos();
  const hoyF = hoy();
  const todos = todosLosMovimientos(d, hoyF);
  const mes = filtro.mes ?? hoyF.slice(0, 7);
  const meses = [...new Set([hoyF.slice(0, 7), ...todos.map((m) => m.fecha.slice(0, 7))])].filter(Boolean).sort().reverse();
  // Solo cambia la lista: el buscador conserva el foco.
  const repintarLista = () => montar($('[data-resultados]', cont), resultados(d, todos, filtro.mes ?? hoyF.slice(0, 7), hoyF));
  const cambiar = (cambios) => {
    Object.assign(filtro, cambios);
    limite = PASO;
    $('[data-mes]', cont).value = filtro.mes ?? hoyF.slice(0, 7);
    repintarLista();
  };

  pintar(cont, html`
    <div class="pila pila--grande">
      <div class="rejilla-2">
        <label class="campo"><span class="campo__etiqueta">Buscar</span>
          <input class="campo__control" type="search" data-buscar value="${filtro.texto}" placeholder="Nombre o nota" autocomplete="off">
        </label>
        <label class="campo"><span class="campo__etiqueta">Mes</span>
          <select class="campo__control" data-mes>
            ${meses.map((m) => html`<option value="${m}" ${m === mes ? 'selected' : ''}>${mesTexto(m)}</option>`)}
            <option value="" ${mes === '' ? 'selected' : ''}>Todos</option>
          </select>
        </label>
      </div>
      <div class="pila pila--grande" data-resultados>${resultados(d, todos, mes, hoyF)}</div>
    </div>`, {
    'todos-los-meses': () => cambiar({ mes: '' }),
    mas: () => { limite += PASO; repintarLista(); },
    mov: (el) => abrirOrigen(el.dataset.col, el.dataset.ref),
  });
  $('[data-mes]', cont).addEventListener('change', (ev) => cambiar({ mes: ev.target.value }));
  $('[data-buscar]', cont).addEventListener('input', (ev) => cambiar({ texto: ev.target.value }));
}
