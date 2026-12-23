// Finanzas al Korte — service worker. Cambiar VERSION en cada publicación (también en ajustes.js).
const VERSION = 'finanzas-al-korte-v1';

const ARCHIVOS = [
  './', './index.html', './manifest.webmanifest', './config.js', './css/estilo.css',
  './icons/logo.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png',
  './js/app.js',
  './js/core/anotado.js', './js/core/anotar.js', './js/core/capital.js', './js/core/clientes.js', './js/core/dinero.js', './js/core/fechas.js',
  './js/core/festivos.js', './js/core/inventario.js', './js/core/nota.js', './js/core/prestamos.js', './js/core/promesa.js',
  './js/data/auth.js', './js/data/db.js', './js/data/drive.js', './js/data/esquema.js', './js/data/store.js', './js/data/sync.js', './js/data/union.js',
  './js/screens/ajustes.js', './js/screens/anotado.js', './js/screens/cliente.js', './js/screens/comun.js', './js/screens/entrada.js',
  './js/screens/guia.js', './js/screens/inicio.js', './js/screens/inventario.js', './js/screens/registrar.js',
  './js/ui/descargar.js', './js/ui/router.js', './js/ui/saldo.js', './js/ui/ui.js',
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
