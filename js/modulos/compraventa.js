// Módulo «compraventa»: productos, ventas y compras de mercancía. Se apaga en Ajustes.
import { registrarModulo } from './registro.js';
import { abrirVenta, abrirCompra, abrirEditarMov } from '../screens/inventario.js';
import { ir } from '../ui/router.js';

registrarModulo({
  id: 'compraventa', orden: 20,
  registrar: [
    { clave: 'venta', signo: '+', texto: 'Vendí', principal: 3, abrir: () => abrirVenta() },
    { clave: 'compra', signo: '−', texto: 'Compré mercancía', abrir: () => abrirCompra() },
  ],
  editar: {
    movInventario: (id) => abrirEditarMov(id),
    productos: async (id) => ir('producto', { id }),
  },
});
