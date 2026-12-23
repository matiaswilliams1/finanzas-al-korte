// Si a la cuenta no le alcanza, se pregunta de cuál sale.
import * as store from '../data/store.js';
import { saldoCuenta, saldosCuentas } from '../core/capital.js';
import { opcionesPago } from '../core/anotar.js';
import { formatoPesos } from '../core/dinero.js';
import { abrirHoja, html, boton, $ } from './ui.js';

// Devuelve la cuenta a usar (la misma si alcanza, otra que alcance, o la misma en negativo) o null si cancela.
// `anterior`: lo que esta misma anotación ya había sacado, al corregirla.
export async function elegirCuenta({ cuentaId, valor, anterior = 0 }) {
  const datos = store.datos();
  const cuenta = datos.cuentas.find((c) => c.id === cuentaId);
  if (!cuenta || !(valor > 0)) return cuentaId;
  const saldo = saldoCuenta(datos, cuentaId) + (anterior || 0);
  if (saldo >= valor) return cuentaId;
  const saldos = Object.fromEntries(saldosCuentas(datos).map((x) => [x.cuenta.id, x.saldo]));
  const otras = opcionesPago({ cuentas: datos.cuentas, saldos, valor, cuentaId });
  let resultado = null;
  const { cerrada } = abrirHoja({
    titulo: 'No alcanza la plata',
    contenido: html`
      <div class="pila">
        <p class="texto-2">En ${cuenta.nombre} tienes ${formatoPesos(saldo)} y vas a sacar ${formatoPesos(valor)}.</p>
        ${otras.map((o) => boton(`Sacar de ${o.nombre} (${formatoPesos(o.saldo)})`, { bloque: true, attrs: { 'data-pagar': o.id } }))}
        ${boton(`Anotarlo igual (${cuenta.nombre} queda en negativo)`, { variante: 'secundario', bloque: true, attrs: { 'data-seguir': true } })}
        ${boton('Cancelar', { variante: 'texto', bloque: true, attrs: { 'data-cerrar': true } })}
      </div>`,
    alAbrir: (el, cerrar) => {
      el.querySelectorAll('[data-pagar]').forEach((b) => b.addEventListener('click', () => { resultado = b.dataset.pagar; cerrar(); }));
      $('[data-seguir]', el).addEventListener('click', () => { resultado = cuentaId; cerrar(); });
    },
  });
  await cerrada;
  return resultado;
}
