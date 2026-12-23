// Finanzas al Korte — service worker. Cambiar VERSION en cada publicación (también en ajustes.js).
const VERSION = 'finanzas-al-korte-v3';

const ARCHIVOS = [
  './', './index.html', './manifest.webmanifest', './config.js', './css/base.css', './css/pantallas.css', './css/intro.css',
  './icons/apple-touch-icon.png', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/logo.webp',
  './icons/bancos/addi.png', './icons/bancos/ban100.png', './icons/bancos/bancamia.png', './icons/bancos/banco-agrario.png', './icons/bancos/banco-av-villas.png',
  './icons/bancos/banco-caja-social.png', './icons/bancos/banco-contactar.png', './icons/bancos/banco-coopcentral.png', './icons/bancos/banco-de-bogota.png', './icons/bancos/banco-de-occidente.png',
  './icons/bancos/banco-falabella.png', './icons/bancos/banco-finandina.png', './icons/bancos/banco-gnb-sudameris.png', './icons/bancos/banco-mundo-mujer.png', './icons/bancos/banco-pichincha.png',
  './icons/bancos/banco-popular.png', './icons/bancos/banco-santander.png', './icons/bancos/banco-serfinanza.png', './icons/bancos/banco-union.png', './icons/bancos/banco-w.png',
  './icons/bancos/bancoldex.png', './icons/bancos/bancolombia.png', './icons/bancos/bancoomeva.png', './icons/bancos/bbva.png', './icons/bancos/bold.png',
  './icons/bancos/btg-pactual.png', './icons/bancos/cfa.png', './icons/bancos/coink.png', './icons/bancos/coltefinanciera.png', './icons/bancos/confiar.png',
  './icons/bancos/cotrafa.png', './icons/bancos/crezcamos.png', './icons/bancos/dale.png', './icons/bancos/davibank.png', './icons/bancos/daviplata.png',
  './icons/bancos/davivienda.png', './icons/bancos/fna.png', './icons/bancos/jfk.png', './icons/bancos/juriscoop.png', './icons/bancos/lulo-bank.png',
  './icons/bancos/mercado-pago.png', './icons/bancos/mibanco.png', './icons/bancos/movii.png', './icons/bancos/nequi.png', './icons/bancos/nu.png',
  './icons/bancos/pibank.png', './icons/bancos/plata.png', './icons/bancos/rappipay.png', './icons/bancos/revolut.png', './icons/bancos/tuya.png',
  './icons/bancos/uala.png',
  './js/app.js', './js/intro.js',
  './js/core/anotar.js', './js/core/bancos.js', './js/core/capital.js', './js/core/cierre.js', './js/core/clientes.js', './js/core/deudas.js',
  './js/core/dinero.js', './js/core/explicaciones.js', './js/core/fechas.js', './js/core/festivos.js', './js/core/ics.js', './js/core/inventario.js',
  './js/core/mensajes.js', './js/core/movimientos.js', './js/core/nota.js', './js/core/pasos.js', './js/core/perfil.js', './js/core/prestamos.js', './js/core/promesa.js', './js/core/recibo.js',
  './js/core/tarjetas.js', './js/core/tasa.js',
  './js/data/auth.js', './js/data/db.js', './js/data/drive.js', './js/data/esquema.js', './js/data/store.js', './js/data/sync.js',
  './js/data/union.js',
  './js/modulos/compraventa.js', './js/modulos/personal.js', './js/modulos/prestamos.js', './js/modulos/registro.js',
  './js/screens/ajustes.js', './js/screens/cierre.js', './js/screens/clientes.js', './js/screens/copia.js', './js/screens/cuentas.js', './js/screens/entrada.js', './js/screens/enviar.js', './js/screens/fotos.js',
  './js/screens/guia.js', './js/screens/importar.js', './js/screens/inicio.js', './js/screens/inventario.js', './js/screens/movimientos.js', './js/screens/pasos.js', './js/screens/prestamo-acciones.js',
  './js/screens/prestamo-form.js', './js/screens/prestamos.js', './js/screens/registrar.js',
  './js/ui/ayuda.js', './js/ui/descargar.js', './js/ui/recibo.js', './js/ui/router.js', './js/ui/saldo.js', './js/ui/ui.js',
];

self.addEventListener('install', (ev) => {
  ev.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    // Todo o nada: si falla un archivo, la versión nueva no se instala y la vieja sigue sirviendo (se reintenta en la próxima visita).
    await cache.addAll(ARCHIVOS.map((a) => new Request(a, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

// Solo las cachés propias: en la misma dirección pueden vivir otras apps.
self.addEventListener('activate', (ev) => {
  ev.waitUntil((async () => {
    const nombres = await caches.keys();
    await Promise.all(nombres.filter((n) => n.startsWith('finanzas-al-korte-') && n !== VERSION).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return; // Google y demás pasan directo
  ev.respondWith((async () => {
    const cache = await caches.open(VERSION);
    // Primero lo guardado, también la página: abre al instante con mala señal y siempre es de la misma versión que su código.
    const guardado = await cache.match(req, { ignoreSearch: true });
    if (guardado) return guardado;
    try {
      const resp = await fetch(req);
      if (resp.status === 200) cache.put(req, resp.clone());
      return resp;
    } catch {
      return Response.error();
    }
  })());
});
