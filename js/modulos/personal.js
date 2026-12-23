// Módulo «personal» (siempre activo): gastos, plata que entra y plata que pasa entre cuentas.
import { registrarModulo } from './registro.js';
import * as store from '../data/store.js';
import { abrirMovimiento } from '../screens/registrar.js';

registrarModulo({
  id: 'personal', orden: 0, siempre: true,
  registrar: [
    { clave: 'gasto', signo: '−', texto: 'Gasté', principal: 4, abrir: () => abrirMovimiento({ tipo: 'gasto' }) },
    { clave: 'ingreso', signo: '+', texto: 'Me entró otra plata', abrir: () => abrirMovimiento({ tipo: 'ingreso' }) },
    { clave: 'transferencia', signo: '⇄', texto: 'Pasé plata de una cuenta a otra', abrir: () => abrirMovimiento({ tipo: 'transferencia' }) },
  ],
  editar: {
    movimientos: (id) => { const m = store.obtener('movimientos', id); return m ? abrirMovimiento({ tipo: m.tipo, id }) : null; },
  },
});
