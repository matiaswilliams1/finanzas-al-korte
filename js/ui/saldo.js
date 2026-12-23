// Elegir cuenta que alcance (C25). confirmarSaldo se conserva por compatibilidad.
import * as store from '../data/store.js';
import { saldoCuenta, saldosCuentas } from '../core/capital.js';
import { opcionesPago } from '../core/anotar.js';
import { formatoPesos } from '../core/dinero.js';
import { abrirHoja, html, boton, $ } from './ui.js';

// true = el mismo id sirve (alcanza o se dejó en negativo); false = cancelar o se eligió otra cuenta.
export async function confirmarSaldo({ cuentaId, valor, anterior = 0, otroValor }) {
  return (await elegirCuenta({ cuentaId, valor, anterior, otroValor })) === cuentaId;
}

// Devuelve la cuenta a usar (la misma si alcanza, otra que alcance, o la misma en negativo) o null si cancela.
export async function elegirCuenta({ cuentaId, valor, anterior = 0, excluir = [], transferencia = false, otroValor }) {
  const datos = store.datos();
  const cuenta = datos.cuentas.find((c) => c.id === cuentaId);
  if (!cuenta || !(valor > 0) || cuenta.saldoPorPoner) return cuentaId; // sin saldo puesto no se sabe si alcanza
  const saldo = saldoCuenta(datos, cuentaId) + (anterior || 0);
  if (saldo >= valor) return cuentaId;
  const saldos = Object.fromEntries(saldosCuentas(datos).map((x) => [x.cuenta.id, x.saldo]));
  const otras = opcionesPago({ cuentas: datos.cuentas, saldos, valor, cuentaId, excluir });
  let resultado = null;
  const { cerrada } = abrirHoja({
    titulo: transferencia ? `A ${cuenta.nombre} no le alcanza para transferir` : `A ${cuenta.nombre} no le alcanza`,
    contenido: html`
      <div class="pila">
        <p class="texto-2">Tiene ${formatoPesos(saldo)} y vas a sacar ${formatoPesos(valor)}.${otras.length ? '' : ' Ninguna otra cuenta tiene suficiente.'}</p>
        <div class="rc-botones">
          ${otroValor ? boton('Pagué otro valor', { bloque: true, attrs: { 'data-otro': true } }) : ''}
          ${otras.map((o) => boton(`${transferencia ? 'Transferir desde' : 'Pagar con'} ${o.nombre} (${formatoPesos(o.saldo)})`, { bloque: true, attrs: { 'data-pagar': o.id } }))}
          ${boton(`${otroValor ? 'Ya lo pagué completo' : 'Registrarlo igual'} (${cuenta.nombre} quedará en negativo)`, { variante: 'secundario', bloque: true, attrs: { 'data-seguir': true } })}
          ${boton('Cancelar', { variante: 'texto', bloque: true, attrs: { 'data-cerrar': true } })}
        </div>
      </div>`,
    alAbrir: (el, cerrar) => {
      el.querySelectorAll('[data-pagar]').forEach((b) => b.addEventListener('click', () => { resultado = b.dataset.pagar; cerrar(); }));
      $('[data-seguir]', el).addEventListener('click', () => { resultado = cuentaId; cerrar(); });
      // Se abre después: la hoja cierra volviendo en el historial.
      $('[data-otro]', el)?.addEventListener('click', () => { cerrar(); setTimeout(otroValor, 120); });
    },
  });
  await cerrada;
  return resultado;
}
