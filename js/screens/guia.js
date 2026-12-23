// Primera vez: cuánta plata hay en efectivo y en cada banco, y si también vende productos.
import * as store from '../data/store.js';
import * as sync from '../data/sync.js';
import { NEGOCIOS_GUIA } from '../data/esquema.js';
import { registrarPantalla, ir } from '../ui/router.js';
import { html, montar, boton, campoDinero, campoTexto, errorCampo, toast, $, $$ } from '../ui/ui.js';
import { normalizarNombre } from '../core/nota.js';
import { conectarBancos, alEnviar } from './cuentas.js';

// Id fijo por nombre: la misma cuenta creada en dos aparatos es una sola al unirlos. El efectivo conserva el de la versión 1.
export const idCuentaGuia = (nombre) => {
  const n = normalizarNombre(nombre).replace(/\s+/g, '-');
  return n === 'efectivo' ? 'cta-efectivo' : `cta-guia-${n}`;
};

async function guardar(cuentas, vende) {
  for (const c of cuentas) {
    const id = idCuentaGuia(c.nombre);
    if (!store.obtener('cuentas', id)) await store.fijar('cuentas', id, { ...c, archivada: false });
  }
  // Los préstamos y las ventas se anotan en estos negocios.
  for (const clave of vende ? ['prestamos', 'compraventa'] : ['prestamos']) {
    const [id, nombre] = NEGOCIOS_GUIA[clave];
    if (!store.obtener('negocios', id)) await store.fijar('negocios', id, { nombre });
  }
  await store.guardarAjustes({ guia: 'hecha', modulos: { prestamos: true, compraventa: vende } });
}

registrarPantalla('guia', {
  titulo: 'Empecemos',
  pestaña: 'inicio',
  vivo: false, // tiene campos a medio escribir: no se repinta sola
  render(cont) {
    // Con cuentas ya puestas, o mientras se busca en Google, llenar esto las repetiría.
    if (store.datos().cuentas.some((c) => !c.archivada) || !sync.yaBusco()) { queueMicrotask(() => ir('inicio')); return; }
    montar(cont, html`<div class="n-guia"><form class="pila pila--grande" novalidate>
      <div><h1>¿Cuánta plata tienes hoy?</h1><p class="texto-2">Con esto sale tu Capital General.</p></div>
      ${campoDinero({ nombre: 'efectivo', etiqueta: 'En efectivo' })}
      <div class="pila">
        <div class="campo"><span class="campo__etiqueta">¿En cuáles bancos tienes plata?</span><div class="bancos" role="group" aria-label="Bancos" data-logos></div></div>
        ${campoTexto({ nombre: 'otroBanco', etiqueta: 'Buscar otro banco', tipo: 'search', placeholder: 'Escribe el nombre', attrs: { autocomplete: 'off', maxlength: '40' } })}
        <div class="pila" data-bancos></div>
      </div>
      <label class="rc-letra"><span class="negrita">También vendo productos</span><input type="checkbox" name="vende" checked></label>
      <div class="pila">
        ${boton('Empezar', { tipo: 'submit', bloque: true })}
        ${boton('Pegar mi lista', { variante: 'secundario', bloque: true, attrs: { 'data-nota': true } })}
      </div>
    </form></div>`);
    const form = $('form', cont);
    const buscar = form.elements.otroBanco;
    const puestos = $('[data-bancos]', form);
    const filas = () => $$('[data-puesto]', puestos);
    let n = 0;
    // Tocar un logo pone su renglón; tocarlo otra vez lo quita.
    conectarBancos($('[data-logos]', form), buscar, {
      elegidos: () => filas().map((x) => x.dataset.puesto),
      alElegir: (nombre) => {
        buscar.value = '';
        if (normalizarNombre(nombre) === 'efectivo') { form.elements.efectivo.focus(); return; } // ya tiene su campo
        const ya = filas().find((x) => normalizarNombre(x.dataset.puesto) === normalizarNombre(nombre));
        if (ya) { ya.remove(); return; }
        const caja = document.createElement('div');
        caja.dataset.puesto = nombre;
        montar(caja, campoDinero({ nombre: `banco${n++}`, etiqueta: `¿Cuánto hay en ${nombre}?` }));
        puestos.append(caja);
      },
    });
    // «Pegar mi lista» crea las cuentas desde la nota: aquí no se guarda ninguna, para no repetirlas.
    $('[data-nota]', form).addEventListener('click', async () => {
      try { await guardar([], form.elements.vende.checked); ir('importar'); }
      catch (e) { console.error('Primera vez:', e?.message); toast('No se pudo guardar. Intenta de nuevo', { tipo: 'error' }); }
    });
    alEnviar(form, async (v) => {
      if (buscar.value.trim()) { errorCampo(buscar, 'Toca el banco para agregarlo, o borra lo que escribiste'); buscar.focus(); return; }
      // En blanco no es $0: queda por poner.
      const cuenta = (nombre, tipo, valor) => ({ nombre, tipo, saldoInicial: valor || 0, ...(valor === null ? { saldoPorPoner: true } : {}) });
      const cuentas = [cuenta('Efectivo', 'efectivo', v.efectivo), ...filas().map((x) => cuenta(x.dataset.puesto, 'banco', v[$('input', x).name]))];
      await guardar(cuentas, v.vende);
      ir('inicio');
    });
  },
});
