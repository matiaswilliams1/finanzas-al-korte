// Importar la nota: pegar, revisar en tabla editable y guardar solo al confirmar.
import * as store from '../data/store.js';
import { html, $, montar, toast, celebrar, boton, campoArea, crudo } from '../ui/ui.js';
import { registrarPantalla, ir } from '../ui/router.js';
import { formatoPesos, formatoMiles, leerPesos } from '../core/dinero.js';
import { hoy, esFechaValida } from '../core/fechas.js';
import { analizarNota, prestamoDesdeFila, cuentaDesdeFila, normalizarNombre, moraImportar } from '../core/nota.js';
import { pintar, TIPOS_CUENTA } from './cuentas.js';
import * as anotar from '../core/anotar.js';

registrarPantalla('importar', { titulo: 'Pegar mi lista', pestaña: 'ajustes', atras: 'ajustes', vivo: false, render: paso1 });

function paso1(cont, _params, textoPrevio = '') {
  pintar(cont, html`
    <div class="pila pila--grande">
      <div>
        <h2>Pegar mi lista de préstamos</h2>
        <p class="texto-2">Copia el texto de tu nota con las cuentas y los préstamos. Antes de guardar nada vas a poder revisarlo y corregirlo.</p>
      </div>
      ${campoArea({ nombre: 'nota', etiqueta: 'Tu lista', valor: textoPrevio, filas: 14, placeholder: 'EFECTIVO: $500.000\nDiarios\nPréstamo Ana: $300.000 📅 $20k' })}
      ${boton('Leer lista', { bloque: true, attrs: { 'data-accion': 'leer' } })}
    </div>`, {
    leer: () => {
      const texto = $('textarea', cont)?.value || '';
      if (!texto.trim()) { toast('Pega primero el texto de tu nota.', { tipo: 'info' }); return; }
      let res;
      try { res = analizarNota(texto, { hoy: hoy() }); } catch (e) { toast('No pude leer la nota. Revisa el texto.', { tipo: 'error' }); return; }
      if (!res.cuentas.length && !res.prestamos.length) {
        toast('No encontré cuentas ni préstamos en ese texto.', { tipo: 'error' });
        return;
      }
      paso2(cont, res, texto);
    },
  });
}

const FRECUENCIAS = [
  { valor: '', texto: 'Sin definir' }, { valor: 'diaria', texto: 'Diaria' }, { valor: 'semanal', texto: 'Semanal' },
  { valor: 'quincenal', texto: 'Quincenal' }, { valor: 'mensual', texto: 'Mensual' },
];

const num = (s) => { const n = parseFloat(String(s ?? '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
const textoAviso = (a) => (a === 'Falta la cuota' ? 'Falta la cuota: escríbela' : a === 'Fecha no reconocida' ? 'No entendí la fecha' : a);
const opciones = (lista, sel) => lista.map((o) => html`<option value="${o.valor}" ${o.valor === sel ? crudo('selected') : ''}>${o.texto}</option>`);

function leerFila(tr) {
  const g = (c) => tr.querySelector(`[data-c="${c}"]`);
  return {
    incluir: g('incluir').checked,
    nombre: g('nombre').value.trim(),
    tipo: g('tipo')?.value,
    saldo: leerPesos(g('saldo').value) ?? 0,
    ilegible: [g('saldo'), g('cuota')].some((c) => c && c.value.trim() && leerPesos(c.value) === null),
    frecuencia: g('frecuencia')?.value || null,
    cuota: g('cuota') ? (leerPesos(g('cuota').value) || null) : null,
    fechaProxima: g('fecha')?.value || null,
    entregado: g('entregado') ? (leerPesos(g('entregado').value) || 0) : 0,
  };
}

function paso2(cont, res, texto) {
  const d = store.datos();
  const mora = moraImportar(store.ajustes());
  const CADA = { unica: 'una sola vez', semanal: 'cada semana', mensual: 'cada mes' };
  const existentes = new Set(d.cuentas.map((c) => normalizarNombre(c.nombre)));
  const ver = res.verificacion;
  // Si todas las filas de la nota traen la misma frecuencia, el selector «para todos» arranca con esa.
  const frecuencias = new Set((res.prestamos || []).map((x) => x.frecuencia));
  const conFrec = [...frecuencias].filter(Boolean);
  const freqDefecto = frecuencias.size === 1 && conFrec.length ? conFrec[0] : conFrec.length ? '' : store.ajustes().frecuenciaDefecto || 'mensual';
  const vivas = d.cuentas.filter((c) => !c.archivada && !c.deleted);
  const reciente = anotar.cuentaReciente?.(d, 'entra');
  const cuentaIni = vivas.find((c) => c.id === reciente)?.id || (vivas.find((c) => c.tipo === 'efectivo') || vivas[0])?.id || '';

  const raiz = pintar(cont, html`
    <div class="pila pila--grande">
      <div>
        <h2>Revisa lo que encontré</h2>
        <p class="texto-2">Corrige lo que haga falta. Solo se guarda lo marcado y cuando toques «Guardar todo».</p>
      </div>
      <div data-verificacion class="pila pila--chica"></div>

      <div class="rejilla-2 im-todos">
        <label class="campo"><span class="campo__etiqueta">¿Cuándo cobras la próxima cuota?</span><input type="date" class="campo__control" data-todos="fecha" value="${hoy()}" aria-label="¿Cuándo cobras la próxima cuota? (para todos)"></label>
        <label class="campo"><span class="campo__etiqueta">¿Cada cuánto pagan? (los que no lo dicen)</span><select class="campo__control" data-todos="frecuencia" aria-label="Frecuencia para todos">${opciones([{ valor: '', texto: 'Lo que diga cada préstamo' }, ...FRECUENCIAS.slice(1)], freqDefecto)}</select></label>
        <label class="campo"><span class="campo__etiqueta">¿Cuánto ganas?</span><select class="campo__control" data-todos="modoGana" aria-label="Cómo se cuenta lo que ganas">
          <option value="fila" selected>Lo escribo en cada préstamo</option><option value="pct">Un % de ganancia para todos</option></select></label>
        <label class="campo im-pct" data-pct hidden><span class="campo__etiqueta">% de ganancia</span><input class="campo__control" data-todos="pct" inputmode="decimal" placeholder="Ej: 20" aria-label="Porcentaje de ganancia para todos"></label>
        <label class="campo"><span class="campo__etiqueta">Recargo si se atrasan (%)</span><input class="campo__control" data-todos="mora" inputmode="decimal" value="${String(mora.porcentaje).replace('.', ',')}" aria-label="Recargo si se atrasan, en porcentaje, para todos"><span class="texto-3">0 = sin recargo. Se cobra ${CADA[mora.periodicidad] || 'cada mes'}, sobre ${mora.base === 'total' ? 'el total' : 'el saldo'}.</span></label>
        <label class="campo"><span class="campo__etiqueta">¿A qué cuenta entran los cobros?</span><select class="campo__control" data-todos="cuenta" aria-label="Cuenta donde entran los cobros">${vivas.length ? vivas.map((c) => html`<option value="${c.id}" ${c.id === cuentaIni ? crudo('selected') : ''}>${c.nombre}</option>`) : html`<option value="">Efectivo</option>`}</select></label>
      </div>

      <div class="pila pila--chica">
        <div class="seccion-titulo">Cuentas (${res.cuentas.length})</div>
        ${res.cuentas.length ? html`<div class="p-tabla-scroll"><table class="tabla tabla--editable im-tabla">
          <thead><tr><th>✓</th><th>Nombre</th><th>Tipo</th><th>Saldo</th></tr></thead>
          <tbody>${res.cuentas.map((c, i) => {
            const dup = existentes.has(normalizarNombre(c.nombre));
            return html`<tr data-fila="cuenta" data-i="${i}">
              <td data-etiqueta="Incluir"><input type="checkbox" data-c="incluir" aria-label="Incluir" ${dup ? '' : crudo('checked')}></td>
              <td data-etiqueta="Nombre"><input class="campo__control" data-c="nombre" value="${c.nombre}" aria-label="Nombre de la cuenta">${dup ? html`<div class="texto-3">Ya tienes una cuenta así</div>` : ''}</td>
              <td data-etiqueta="Tipo"><select class="campo__control" data-c="tipo" aria-label="Tipo">${opciones(TIPOS_CUENTA, c.tipo)}</select></td>
              <td data-etiqueta="Saldo"><input class="campo__control" data-c="saldo" data-dinero inputmode="numeric" value="${formatoMiles(c.saldo)}" aria-label="Saldo"></td>
            </tr>`;
          })}</tbody></table></div>` : html`<p class="texto-2">No encontré cuentas.</p>`}
      </div>

      <div class="pila pila--chica">
        <div class="seccion-titulo">Préstamos (${res.prestamos.length})</div>
        ${res.prestamos.length ? html`<div class="p-tabla-scroll"><table class="tabla tabla--editable im-tabla">
          <thead><tr><th>✓</th><th>Cliente</th><th>Saldo</th><th>Frecuencia</th><th>Cuota</th><th>Le entregaste (opcional)</th><th>Próxima fecha</th><th>Observaciones</th></tr></thead>
          <tbody>${res.prestamos.map((f, i) => { const du = f.dudoso || {}; const inv = (k) => (du[k] ? crudo('aria-invalid="true"') : ''); const cl = (k) => `campo__control${du[k] ? ' im-dudoso' : ''}`; return html`<tr data-fila="prestamo" data-i="${i}">
            <td data-etiqueta="Incluir"><input type="checkbox" data-c="incluir" aria-label="Incluir" ${f.incluir ? crudo('checked') : ''}></td>
            <td data-etiqueta="Cliente"><input class="campo__control" data-c="nombre" value="${f.nombreCliente}" aria-label="Cliente"></td>
            <td data-etiqueta="Saldo"><input class="${cl('saldo')}" ${inv('saldo')} data-c="saldo" data-dinero inputmode="numeric" value="${formatoMiles(f.saldo)}" aria-label="Saldo"></td>
            <td data-etiqueta="Frecuencia"><select class="campo__control" data-c="frecuencia" aria-label="Frecuencia">${opciones(FRECUENCIAS, f.frecuencia || '')}</select></td>
            <td data-etiqueta="Cuota"><input class="${cl('cuota')}" ${inv('cuota')} data-c="cuota" data-dinero inputmode="numeric" value="${f.cuota ? formatoMiles(f.cuota) : ''}" aria-label="Cuota"></td>
            <td data-etiqueta="Le entregaste (opcional)"><input class="campo__control" data-c="entregado" data-dinero inputmode="numeric" value="" aria-label="Le entregaste (opcional)" aria-describedby="im-ayuda-ent"><div class="texto-3" id="im-ayuda-ent">Si ya te abonó, escribe solo el capital que falta</div><div class="texto-3 im-falta-ent" role="status"></div></td>
            <td data-etiqueta="Próxima fecha"><input type="date" class="${cl('fecha')}" ${inv('fecha')} data-c="fecha" value="${f.fechaProxima || ''}" aria-label="Próxima fecha" data-vacia="1"></td>
            <td data-etiqueta="Observaciones" class="texto-3">${[...f.avisos.map(textoAviso), f.pagadoHoy ? 'Pagó hoy' : ''].filter(Boolean).map((x, k) => (k < f.avisos.length && (du.cuota || du.fecha || du.saldo) && x !== 'Sin frecuencia' ? html`<div class="im-aviso" role="alert">${x}</div>` : html`<div>${x}</div>`))}</td>
          </tr>`; })}</tbody></table></div>` : html`<p class="texto-2">No encontré préstamos.</p>`}
      </div>

      ${res.ignoradas.length ? html`<details class="detalles"><summary>Líneas que ignoré (${res.ignoradas.length})</summary>
        <div class="pila pila--chica">${res.ignoradas.map((x) => html`<div class="texto-3">Línea ${x.linea}: ${x.texto}</div>`)}</div></details>` : ''}

      <div class="rejilla-2">
        ${boton('Guardar todo', { bloque: true, attrs: { 'data-accion': 'guardar' } })}
        ${boton('Volver a pegar', { variante: 'secundario', bloque: true, attrs: { 'data-accion': 'volver' } })}
      </div>
    </div>`, {
    volver: () => paso1(cont, null, texto),
    guardar: (btn) => guardar(raiz, res, btn),
  });

  // Los campos de dinero de la tabla se formatean al escribir (montar no los toca: pintar ya montó).
  const filas = (tipo) => [...raiz.querySelectorAll(`tr[data-fila="${tipo}"]`)];
  const verificar = () => {
    const sumaP = filas('prestamo').reduce((s, tr) => s + leerFila(tr).saldo, 0);
    const sumaC = filas('cuenta').reduce((s, tr) => s + leerFila(tr).saldo, 0);
    const avisos = [];
    if (ver.clientesNota != null) {
      avisos.push(sumaP === ver.clientesNota
        ? html`<div class="banner banner--info">La suma de préstamos (${formatoPesos(sumaP)}) coincide con la línea CLIENTES de la nota.</div>`
        : html`<div class="banner banner--alerta">La suma de préstamos da ${formatoPesos(sumaP)} y la nota dice ${formatoPesos(ver.clientesNota)}.</div>`);
    }
    if (ver.totalNota != null) {
      avisos.push(sumaP + sumaC === ver.totalNota
        ? html`<div class="banner banner--info">El total (${formatoPesos(sumaP + sumaC)}) coincide con el TOTAL de la nota.</div>`
        : html`<div class="banner banner--alerta">Cuentas más préstamos dan ${formatoPesos(sumaP + sumaC)} y la nota dice ${formatoPesos(ver.totalNota)}.</div>`);
    }
    montar($('[data-verificacion]', raiz), html`${avisos}`);
  };
  raiz.firstElementChild.addEventListener('input', verificar);
  verificar();
  // Fecha que se usa en las filas que no traen la suya: se avisa bajo cada una.
  const pintarDefecto = () => {
    const f = raiz.querySelector('[data-todos="fecha"]')?.value || hoy();
    for (const td of raiz.querySelectorAll('td[data-etiqueta="Próxima fecha"]')) {
      let nota = td.querySelector('.im-defecto');
      if (!nota) { nota = document.createElement('div'); nota.className = 'texto-3 im-defecto'; td.appendChild(nota); }
      nota.textContent = td.querySelector('input')?.value ? '' : `Se usará ${f.split('-').reverse().join('/')}`;
    }
  };
  // «Falta lo que entregaste» solo si no hay ni entregado en la fila ni % para todos.
  const pintarEntregado = () => {
    const pct = raiz.querySelector('[data-todos="modoGana"]')?.value === 'pct' && num(raiz.querySelector('[data-todos="pct"]')?.value) > 0;
    const cx = raiz.querySelector('[data-pct]'); if (cx) cx.hidden = raiz.querySelector('[data-todos="modoGana"]')?.value !== 'pct';
    for (const tr of filas('prestamo')) {
      const av = tr.querySelector('.im-falta-ent');
      if (av) av.textContent = pct || leerFila(tr).entregado > 0 ? '' : 'Si lo dejas vacío, queda con lo que debe';
    }
  };
  raiz.addEventListener('input', () => { pintarDefecto(); pintarEntregado(); });
  raiz.addEventListener('change', pintarEntregado);
  pintarDefecto();
  pintarEntregado();
}

async function guardar(raiz, res, btn) {
  if (btn.disabled) return;
  const fd = raiz.querySelector('[data-todos="fecha"]')?.value;
  const pct = raiz.querySelector('[data-todos="modoGana"]')?.value === 'pct' ? num(raiz.querySelector('[data-todos="pct"]')?.value) : null;
  const recargo = num(raiz.querySelector('[data-todos="mora"]')?.value) ?? 0;
  if (recargo < 0 || recargo > 100) { toast('El recargo va de 0 a 100.', { tipo: 'error' }); return; }
  const extra = {
    mora: { ...moraImportar(store.ajustes()), porcentaje: recargo },
    fechaDefecto: esFechaValida(fd) ? fd : undefined, frecuenciaDefecto: raiz.querySelector('[data-todos="frecuencia"]')?.value || undefined,
    porcentajeGanancia: pct > 0 ? pct : undefined, cuentaId: raiz.querySelector('[data-todos="cuenta"]')?.value || undefined,
  };
  const filasC = [...raiz.querySelectorAll('tr[data-fila="cuenta"]')].map((tr) => ({ ...res.cuentas[+tr.dataset.i], ...leerFila(tr) })).filter((x) => x.incluir);
  const filasP = [...raiz.querySelectorAll('tr[data-fila="prestamo"]')].map((tr) => ({ base: res.prestamos[+tr.dataset.i], ...leerFila(tr) })).filter((x) => x.incluir);
  if (!filasC.length && !filasP.length) { toast('No hay nada marcado para guardar.', { tipo: 'info' }); return; }
  if ([...filasC, ...filasP].some((x) => x.ilegible)) { toast('Hay un valor que no se entiende. Escríbelo en pesos, por ejemplo 50.000.', { tipo: 'error' }); return; }
  if (filasC.some((x) => !x.nombre) || filasP.some((x) => !x.nombre)) { toast('Algo de lo marcado no tiene nombre. Escríbelo o quítale la marca.', { tipo: 'error' }); return; }

  btn.disabled = true;
  const d = store.datos();
  const ajustes = store.ajustes();
  const hoyF = hoy();
  const mapa = new Map(d.clientes.map((c) => [normalizarNombre(c.nombre), c.id]));
  let nCuentas = 0; let nClientes = 0; let nPrestamos = 0;
  try {
    for (const c of filasC) {
      await store.crear('cuentas', cuentaDesdeFila({ ...c, saldo: c.saldo }));
      nCuentas++;
    }
    for (const f of filasP) {
      const clave = normalizarNombre(f.nombre);
      let clienteId = mapa.get(clave);
      if (!clienteId) {
        const c = await store.crear('clientes', { nombre: f.nombre, telefono: '', cedula: '', direccion: '', fiador: null, notas: '', calificacion: null });
        clienteId = c.id; mapa.set(clave, clienteId); nClientes++;
      }
      const fila = { ...f.base, nombreCliente: f.nombre, saldo: f.saldo, frecuencia: f.frecuencia, cuota: f.cuota, fechaProxima: f.fechaProxima, entregado: f.entregado };
      await store.crear('prestamos', prestamoDesdeFila(fila, { hoy: hoyF, clienteId, ajustes }, extra));
      nPrestamos++;
    }
  } catch (e) {
    btn.disabled = false;
    toast(`Se guardó solo una parte (${nCuentas} cuentas, ${nPrestamos} préstamos). Revisa antes de repetir para no duplicar.`, { tipo: 'error', duracion: 7000 });
    return;
  }
  celebrar('¡Nota importada!');
  const pl = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  toast(`Listo: ${pl(nCuentas, 'cuenta', 'cuentas')}, ${pl(nClientes, 'cliente nuevo', 'clientes nuevos')} y ${pl(nPrestamos, 'préstamo', 'préstamos')}.`, { tipo: 'ok', duracion: 5000 });
  ir('inicio');
}
