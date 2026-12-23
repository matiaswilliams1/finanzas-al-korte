// Finanzas al Korte — service worker. Cambiar VERSION en cada publicación (también en ajustes.js).
const VERSION = 'finanzas-al-korte-v3.1';

// Cada archivo con su huella: la escribe `node tools/huellas.mjs` y la revisa tests/app.test.js.
const ARCHIVOS = {
  './': 'sha256-mk6bj2TyIYwNr3FRZO0aL6nPwa2weywI3N9hKHlWCPQ=',
  './index.html': 'sha256-mk6bj2TyIYwNr3FRZO0aL6nPwa2weywI3N9hKHlWCPQ=',
  './manifest.webmanifest': 'sha256-Q+MQ9pYc3TiVbwNdBtcV8JZzEOMm0hX4qRpeoL+Ju+E=',
  './config.js': 'sha256-xhEx6Z2wNZnno3S+iDIZZlmoWBmyTQDPqRlAhtvshao=',
  './css/base.css': 'sha256-9ak43tV1Gdr+NR+CtbJu+YA+uc7xZSVqcVl2l0zkvQY=',
  './css/intro.css': 'sha256-u5e20vnYsIGnyMaGp6k6eynI091m0JbPDIqOpPQyw7I=',
  './css/pantallas.css': 'sha256-zEkaBxDzQdiay159Sph933MYe9dAtORejbx84qGFKQc=',
  './js/app.js': 'sha256-GUWDGgbn0+aRJpGojRZnwHX3eurUnl5AdKNc5TMDsEc=',
  './js/core/anotar.js': 'sha256-kzKwm4SlUBPfzO70Rt6RBP4ilyfEiVvs4j81SlXUp3o=',
  './js/core/bancos.js': 'sha256-e+nXzZ2nGDnJCplMfbF1EXGqzNPJ3oIXlzFFA+PjERU=',
  './js/core/capital.js': 'sha256-dwiBDuKOKSWMQSlGcxQAXsYPXfwL9Y0ROrxNzcfY2Q0=',
  './js/core/cierre.js': 'sha256-2dk45KENP6SrSDPfpeg32hUNObdadgcQlzzb98QBMXA=',
  './js/core/clientes.js': 'sha256-+Xow7VB2JkvQwp6JVGVhlhHoJ6kIjoLDOeiqbXjl/7g=',
  './js/core/deudas.js': 'sha256-QFXFK4wA80+TC0bA6PAELYe16iUcdFe8GzqET8klMnk=',
  './js/core/dinero.js': 'sha256-6DFb3Wd6+rcbWUSCAQQ6bNWgOEtIRNZNn1joPLU0Xiw=',
  './js/core/explicaciones.js': 'sha256-/hkufnJFRQua3sjEBB797AAVPjSX1n7983aZxXtK5Nc=',
  './js/core/fechas.js': 'sha256-xdE1iMmrAYGU17BB9zMALax+U6lmc8t2JPT5eVBYqRw=',
  './js/core/festivos.js': 'sha256-P07sPdlkEaqmbh88tweVDrBZMT4O77/NDmbo+dpSREE=',
  './js/core/ics.js': 'sha256-gqwboKG3xUm3AD5cVQYw6Lrm1GP4ZX2XW8DFrUXu6Eg=',
  './js/core/inventario.js': 'sha256-dA9DwiLWfR4MsXlvcAhPj8pWqlDxiteq+YApJJBI/EM=',
  './js/core/mensajes.js': 'sha256-SLcAG9oyRwPLDeto/mVP0mpJt9zht9xzc9i+kuTSZ/8=',
  './js/core/movimientos.js': 'sha256-1W8eRkvv5w37vBeoEGa3z4wsA1ZlzhaIGo/Fwh4vxqk=',
  './js/core/nota.js': 'sha256-vaYKM1uYWv3ONhpdvxpcpytzpKmG8PWIKwcU81QFtAg=',
  './js/core/pasos.js': 'sha256-G0qJJ07Q5OSwbXRsSlGU+etCZtICIDgB5hF4GsFgaGU=',
  './js/core/perfil.js': 'sha256-HorlPoLHBojKpUDHl6QPqkHUG9DqVXA0BsMEid68yRE=',
  './js/core/prestamos.js': 'sha256-39wKVOM2bQ0GFfnrtJbKnRnLruysDwPMdhpP9xC3dUo=',
  './js/core/promesa.js': 'sha256-qSo2H7jAsMnvrETa6dGeLMcIvptizahuF0/BI1UhCuI=',
  './js/core/recibo.js': 'sha256-PpW72mVr8eGDtTRPNChn3VRbwYFWs30GAW3XjiN7HSI=',
  './js/core/tarjetas.js': 'sha256-7jVpNTJ61pXbcbmgt6LSimAcmonqmUlmxNgPlYdpVCA=',
  './js/core/tasa.js': 'sha256-rFOg1nS03Sq27GMhredNOB2UkgrEIJGfgcCX6510p3c=',
  './js/data/auth.js': 'sha256-MKFw5oPcfAj8mnO8sIcQP7auHgwHhxbKgt7DumeMap0=',
  './js/data/db.js': 'sha256-sRMzkJGG8/pCMG2nEF5XlAaeHt5WlZP7Jm7yZ2V+6JQ=',
  './js/data/drive.js': 'sha256-Mxk5/jRpqA7DDH+eCmCzQdkpM/6/24Gu5kpqIRUKKA4=',
  './js/data/esquema.js': 'sha256-D1sN4tWtlS1aCG2LLep1niRSn4f6/wDauOSjjdT1xGk=',
  './js/data/store.js': 'sha256-mDbRbOMSuFPibutUHwiZyoNuiN5v4Z0P7gndQfIpg4Y=',
  './js/data/sync.js': 'sha256-ZhCpC+Y5xlTKfMzw5ZClm9p7dmZQnPA5vq8qdZoZsMw=',
  './js/data/union.js': 'sha256-hcHQrD4UTcr4lVgQkWY8AY173q65Ws5N68YY+qpcwSI=',
  './js/intro.js': 'sha256-NbtM4VGwhX401FhlIzFUU9K5oZ289ioBUIJIshnHReM=',
  './js/modulos/compraventa.js': 'sha256-oFYhN+oR+6CQuRMILosqIbLqfDaJKxKqgwCU5vYLnGI=',
  './js/modulos/personal.js': 'sha256-JHiza3X0goCVgpWJVqQCNtFp5Xbb5zT8wx0sAcSd8Ns=',
  './js/modulos/prestamos.js': 'sha256-M9xXor4VE91iLBzY9uaLyftDpRY8pIutmcWpHwGciSY=',
  './js/modulos/registro.js': 'sha256-9ZmoLgqY1rLjoWZ9bExdl0xCi5Ad+NbCsZzaVODGnXw=',
  './js/screens/ajustes.js': 'sha256-EoYdB8W3zo5rPOjkH7Cd95jiKXd9DBDvHZnjlWtu2P0=',
  './js/screens/cierre.js': 'sha256-RVkEo9zsUBXfYysxff74DfO+fDSvlweQ33++bksqGjo=',
  './js/screens/clientes.js': 'sha256-Vz9DXsxYMZteNymuJoa4N4Mj6AnbWVhchWslIclolwg=',
  './js/screens/copia.js': 'sha256-ZREUhFA2EEDqTRKOoWBqdOtqtTbS/e19bv/8Ddr3LgI=',
  './js/screens/cuentas.js': 'sha256-6pTq8Uz94qRLqxMrZW4axXocqf35OUFpWBNhfXa+OA8=',
  './js/screens/entrada.js': 'sha256-2PbPDs5AGwQy8NaiSs0q4e+wSe6oWyr+lZnvROOrB/8=',
  './js/screens/enviar.js': 'sha256-2pxGkWPzJcfJjo9ODTWNjjtxhXrixBQVM7v06rHlRHw=',
  './js/screens/fotos.js': 'sha256-U9H3nt/RvToPEZ6g1lrbvL4tITyQIKudWEj55qJ6D8g=',
  './js/screens/guia.js': 'sha256-h7zHTxlH7dQtLT2ZXtXW7zSHIOPPqeL5KwvR5+MVNUU=',
  './js/screens/importar.js': 'sha256-FubQuUNIkOdVafGdHrkA1IAgU7KO4vKCJccECRtbSeo=',
  './js/screens/inicio.js': 'sha256-TAEmq7XYE2R69W7poGD+dHXOp8LEBaBZUW/AV2hyKP4=',
  './js/screens/inventario.js': 'sha256-3LQdtDfwPb5MZ8Mi7+eFoKQOVOnrRjJLt7kVQaFRXXw=',
  './js/screens/movimientos.js': 'sha256-4NEpXhQdun240G7YMGlucqlk1nd3LwvHvg7AU5IVCMo=',
  './js/screens/pasos.js': 'sha256-bjqo/K1BDytg7efDmRdFEJVvO1WiFGNl2I8nF1LYWYg=',
  './js/screens/prestamo-acciones.js': 'sha256-D6QdtlAozANL1noivAc0O9j7yOAVxGmDE8M1sUn5uNw=',
  './js/screens/prestamo-form.js': 'sha256-8MAVdHkaU/sANVt9aDqoruCAeoNgoki7bD8N+wUtPZo=',
  './js/screens/prestamos.js': 'sha256-py5vvAV5lpIucU3CQ8abl+1fmY4oshZzMZdwCXPwhRY=',
  './js/screens/registrar.js': 'sha256-rqUgPT+xGFyOIH9AoTJiVLeilXpIVbBArzkt/HeHcz8=',
  './js/ui/ayuda.js': 'sha256-hfnXEe2CxyCLJOoAKVS8BlGyWpjirefybs8Er2xFJVQ=',
  './js/ui/descargar.js': 'sha256-I1DetgZ4dkrui744MZJxZ1n2a8AN/q26rB7AKpFevlg=',
  './js/ui/recibo.js': 'sha256-C0tuT7iS7aEu0ZiRYUybPD6sJi4RKLYEbAfG8M4wPM4=',
  './js/ui/router.js': 'sha256-CFI1yvsAIVR384Ppn74MkZnTWhrqZmnejRd9pVooPuU=',
  './js/ui/saldo.js': 'sha256-PLYMoarxprf7aunOZk3+kkbBRP6CH+fhU2lhON3o3cg=',
  './js/ui/ui.js': 'sha256-lKphSFc8Al6Fp/w7DX6bMbTvS5U0rht0pYAMZQyUdbE=',
  './icons/apple-touch-icon.png': 'sha256-tyKHkbFQydYWCh9cJmbuZAIOk2aMhXCDGqwsbq/ltoU=',
  './icons/bancos/addi.png': 'sha256-sdIiec5GQ5ZOtKGT7261VmAuZIZSbsL5+aTLf5ox2KA=',
  './icons/bancos/ban100.png': 'sha256-45YGJ/R9d/M60aufvVXA14kqREE/y6mMmgTLj6AtSO0=',
  './icons/bancos/bancamia.png': 'sha256-PqN7sLFwECWh1iPfdrONr63mGHun8NDSHe7hKQssYxs=',
  './icons/bancos/banco-agrario.png': 'sha256-19XU+eM8oBi+H4WBNmlziKTH4+SCfkhILoo0SfTbPFA=',
  './icons/bancos/banco-av-villas.png': 'sha256-qzDxcKUNt3lC0F70y/WZ9exYFGctIqO2miZmFkja2vc=',
  './icons/bancos/banco-caja-social.png': 'sha256-CrHjKOkRVOyZXzOq+EzGMgClBn4+L0Nco9zhu2DgU6k=',
  './icons/bancos/banco-contactar.png': 'sha256-m7c3dnoMN+sFaW0jQaFlSRHf0LVejnFyDCfnDGLuDTg=',
  './icons/bancos/banco-coopcentral.png': 'sha256-nJ6LDbWR234uWnhBIKHElgoCbnqawu16l80iUiqWNgo=',
  './icons/bancos/banco-de-bogota.png': 'sha256-VBAAk43REIavVUi3Zgnec8DIMdVinQzvV8/TuYZ3RiA=',
  './icons/bancos/banco-de-occidente.png': 'sha256-N3OFnm3KibibbmN9mPLBXu3fj6QYjMgBd2ayIy4O1bw=',
  './icons/bancos/banco-falabella.png': 'sha256-uLtfQgcJcKES06fngt9a/GTuTaRisj7USSIEPbjeXPU=',
  './icons/bancos/banco-finandina.png': 'sha256-ntKpH7Pinw8jqk80Zd1YINrk4gs6qM1D1aW3u5k097U=',
  './icons/bancos/banco-gnb-sudameris.png': 'sha256-crgXGf5o4iQXymZkEzMP1Kf0fTF69Xm+PuWJ65hlDJo=',
  './icons/bancos/banco-mundo-mujer.png': 'sha256-fkh4MNw3G8VenGtQfGlANZVv0wP7ZDLMpnANjhjWPnk=',
  './icons/bancos/banco-pichincha.png': 'sha256-isEjJ23hOccfXXFmVOI/nBy00CFCEUR1DTs/b8U3cYs=',
  './icons/bancos/banco-popular.png': 'sha256-wkPemRFB6rjKNIs4eeAAr1M7I9tq9JQG9166ZxE9r1U=',
  './icons/bancos/banco-santander.png': 'sha256-87AzpnrXbjnNFrioLYWmG/dJO1AzBMtKpnVsNgVIpXc=',
  './icons/bancos/banco-serfinanza.png': 'sha256-tIF/zeTPiiBRh+wrucj0slD70qfdLtpjWxR5EFdVO6U=',
  './icons/bancos/banco-union.png': 'sha256-9mEYgjCXI8lB/VKDwHOCPVQ3tM/1bdPndx2+CGgeUFc=',
  './icons/bancos/banco-w.png': 'sha256-HbPRgUfifD5odRxPqGXblgr0gx2tZFJ/qS3i90+mu1c=',
  './icons/bancos/bancoldex.png': 'sha256-jglvLWQDWjllQFCOvGCU3z5nfRx0Tunwh0kf9GvwAoU=',
  './icons/bancos/bancolombia.png': 'sha256-D+eZwusldvNK+W86kKs11igF2BA1HhptrKy3RNeJeCU=',
  './icons/bancos/bancoomeva.png': 'sha256-LP9U5W7YiFRlFpkQep7QkJIwiDF0vlHgrgvxDxZmGfo=',
  './icons/bancos/bbva.png': 'sha256-sPO8DIAMrJD7yuUD/B8zJw9A9+shmYy5v7Fzim7cJEQ=',
  './icons/bancos/bold.png': 'sha256-cWDYM0ZqF7yI1iAXZhi80dI3Hk62i9b910GF7ipHN9U=',
  './icons/bancos/btg-pactual.png': 'sha256-q00xFv6mCqw73tyw+g4yVZjC1RAeda6pECA4I/koQyE=',
  './icons/bancos/cfa.png': 'sha256-NPAR6pkT1ZYXcWzSkw43EvyVR/rw45XyRMW8SUb9mTw=',
  './icons/bancos/coink.png': 'sha256-BG5W3xk9TKSVukr2m59fepRCU/DlY0apP3hHuIHKwBU=',
  './icons/bancos/coltefinanciera.png': 'sha256-jD1hMiCVm6rTJXFA+7GBHC6HUAbF/nJXGmmJ4Aiki48=',
  './icons/bancos/confiar.png': 'sha256-VTQAfjcqmG0J7mgMZrTJZqKHag/P39PydFWpRUDqbqE=',
  './icons/bancos/cotrafa.png': 'sha256-Q/7avJEHV9L9u56rgmj0RMglwU5sWv51ObAskWWUJ00=',
  './icons/bancos/crezcamos.png': 'sha256-UDP0WyM79ygimaewWCJ/tHJPZFLBizx4eQzHa0YuJyI=',
  './icons/bancos/dale.png': 'sha256-zWc/HCDLpQpP9i1Sb8T9WE4KE+f2jW0v6EdIcQ8lWjs=',
  './icons/bancos/davibank.png': 'sha256-eCTe691OHIp5TN+1gjbNuYYUzb50uaxBzuOGXdmcIhc=',
  './icons/bancos/daviplata.png': 'sha256-l1ORr6fsFE8UHkdrG2o7Vx6lZbTJ1APJ9WVo6l21IdY=',
  './icons/bancos/davivienda.png': 'sha256-KlRmUULBw+ivCZK5Cr/MxtapkQk5GbUqjofhvFlSRVg=',
  './icons/bancos/fna.png': 'sha256-3ndYPS8ykcM0zW7YBGoPgs17IK0Qt4AD6rxi8s4fq/M=',
  './icons/bancos/jfk.png': 'sha256-Yyp5tbTed59EWK0gko/X7bRkDX22xjbW1CRWnvezZmI=',
  './icons/bancos/juriscoop.png': 'sha256-us0G0EMuJfBmGHN244vWzAqAM0PZwc/6llgtsnlSXIc=',
  './icons/bancos/lulo-bank.png': 'sha256-ymDJZkVyqlumrw6uIuh6gUexAYE6ES3p3Vuq9fsllbo=',
  './icons/bancos/mercado-pago.png': 'sha256-5S4ry5MzdsFj7Lff5ersdTEgskzZbsGexUSNrilMKkw=',
  './icons/bancos/mibanco.png': 'sha256-PL9XODMuDNY32vyS+xx4ewUfMkwURELJU1YxYDmS4Vw=',
  './icons/bancos/movii.png': 'sha256-OWdF58OCPpTAdd7qcY+RDN0iBUNek76qv0CtiGuxyYE=',
  './icons/bancos/nequi.png': 'sha256-3+nyxAaL328dYuA923L++oUNHcoUPRNbh6GCDqeQFxk=',
  './icons/bancos/nu.png': 'sha256-/W2YJdjvXak/FrFfXo1mo26vLsvMmE1HIFkhYfrW7jk=',
  './icons/bancos/pibank.png': 'sha256-gKtkWJhC5WDXyatv8wvUSKv+kNocc0rZaGD7ZWT9d3U=',
  './icons/bancos/plata.png': 'sha256-lQDfVCg/4XbtOd4YQyZ4fnIazjmW63hLFkQnB4KiY14=',
  './icons/bancos/rappipay.png': 'sha256-wOw5xEEPdfLVygR8NaGtHTRgyjmf1EH2WL6wr4KyhPg=',
  './icons/bancos/revolut.png': 'sha256-Z3SlGwU0DxzFGlLuKgpZi1CwJW4pTiURd690i+6fwto=',
  './icons/bancos/tuya.png': 'sha256-ffO3wK7jQSwNYtur7fBARHfClgTfBBdopZxv1nW5o0E=',
  './icons/bancos/uala.png': 'sha256-rr83j5jRdPHblpSnU2zXJWW2NEhHufDXb5IyeUF6h+M=',
  './icons/icon-192.png': 'sha256-CTS4057EB5E3XqYy57Q4RSl0cD3xFNqTP6oj2RTd6eQ=',
  './icons/icon-512.png': 'sha256-WED2OJsCoyAycF62sjJO6dRGkXT5Hm/AvebJc4XLr4E=',
  './icons/icon-maskable-512.png': 'sha256-OV738dl5aDxEsTNnVeNGJ/0pOSbqef53xL5tkbuh+As=',
  './icons/logo.webp': 'sha256-VNOg4AtI7SqasuFP5XVSe6N73WOMfniUwah5yHlCRA8=',
};

self.addEventListener('install', (ev) => {
  ev.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    // Todo o nada, y cada archivo debe ser el de esta versión: recién publicada, GitHub entrega por unos minutos algunos viejos entre los nuevos.
    // Si uno falla o no es el suyo, no se instala y la vieja sigue sirviendo (se reintenta en la próxima visita).
    await cache.addAll(Object.entries(ARCHIVOS).map(([a, integrity]) => new Request(a, { cache: 'reload', integrity })));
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
