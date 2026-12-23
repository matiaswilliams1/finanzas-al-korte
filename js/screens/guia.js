// Primera vez: cuánta plata hay en efectivo y en el banco.
import * as store from '../data/store.js';
import * as sync from '../data/sync.js';
import { registrarPantalla, ir } from '../ui/router.js';
import { html, montar, boton, campoDinero, $ } from '../ui/ui.js';
import { alEnviar, CUENTAS } from './comun.js';

registrarPantalla('guia', {
  titulo: 'Empecemos',
  pestaña: 'inicio',
  vivo: false, // tiene campos a medio escribir: no se repinta sola
  render(cont) {
    // Con las cuentas ya puestas, o mientras se busca en Google, llenar esto las pisaría.
    if (store.datos().cuentas.length || !sync.yaBusco()) { queueMicrotask(() => ir('inicio')); return; }
    montar(cont, html`<div class="entrada"><form class="pila pila--grande" novalidate>
      <h1>¿Cuánta plata tienes hoy?</h1>
      ${campoDinero({ nombre: 'cta-efectivo', etiqueta: 'En efectivo' })}
      ${campoDinero({ nombre: 'cta-banco', etiqueta: 'En el banco' })}
      ${boton('Empezar', { tipo: 'submit', bloque: true })}
    </form></div>`);
    alEnviar($('form', cont), async (v) => {
      for (const c of CUENTAS) {
        if (store.obtener('cuentas', c.valor)) continue; // llegó de otro aparato mientras escribía
        await store.fijar('cuentas', c.valor, { nombre: c.texto, tipo: c.valor.slice(4), saldoInicial: v[c.valor] || 0, archivada: false });
      }
      await store.guardarAjustes({ guia: 'hecha' });
      ir('inicio');
    });
  },
});
