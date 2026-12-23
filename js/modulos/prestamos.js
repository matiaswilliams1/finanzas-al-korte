// Módulo «prestamos»: abonos y préstamos. También corre con el inventario (ventas a crédito).
import { registrarModulo } from './registro.js';
import * as store from '../data/store.js';
import { ir } from '../ui/router.js';
import { abrirCobro } from '../screens/registrar.js';
import { abrirFormPrestamo } from '../screens/prestamo-form.js';
import { abrirPagar } from '../screens/prestamo-acciones.js';

registrarModulo({
  id: 'prestamos', orden: 10,
  registrar: [
    { clave: 'cobro', signo: '+', texto: 'Me abonaron', principal: 1, abrir: ({ cliente }) => abrirCobro(cliente) },
    { clave: 'prestamo', signo: '−', texto: 'Presté', principal: 2, abrir: ({ cliente }) => abrirFormPrestamo({ clienteId: cliente }) },
  ],
  editar: {
    pagos: (id) => { const g = store.obtener('pagos', id); return g ? abrirPagar(g.prestamoId, { pagoId: id }) : null; },
    prestamos: (id) => ir('prestamo', { id }),
  },
});
