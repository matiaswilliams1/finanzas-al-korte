// Finanzas al Korte — service worker. Cambiar VERSION en cada publicación (también en ajustes.js).
const VERSION = 'finanzas-al-korte-v5.5';

// Cada archivo con su huella: la escribe `node tools/huellas.mjs` y la revisa tests/app.test.js.
const ARCHIVOS = {
  './': 'sha256-rQKr0PcH9J6Kw7Tpa/ilnnna5slzYs9kF77qHAe3gbw=',
  './index.html': 'sha256-rQKr0PcH9J6Kw7Tpa/ilnnna5slzYs9kF77qHAe3gbw=',
  './manifest.webmanifest': 'sha256-Q+MQ9pYc3TiVbwNdBtcV8JZzEOMm0hX4qRpeoL+Ju+E=',
  './config.js': 'sha256-Xzd2CmB5Wf9B2uhJ0/ZwPK6KDFfqWuYaX2Swg1axfLU=',
  './css/base.css': 'sha256-PtzrWmCmu/h8CH/9jNT368XVN98cZ5Mc7auuglOeeJE=',
  './css/intro.css': 'sha256-mMfzQSJ+ZKkQp8Bad4PWzuYXE0S8xEifyVX8g942J3I=',
  './css/pantallas.css': 'sha256-MEe/ZAxqmIiKaqi4i9ijRg0M3bBnBv0KxkPyL83+4I0=',
  './js/app.js': 'sha256-lQlr5HsMvK8RAaDV7gJAZQaovlkni6+RIElUaxDEYls=',
  './js/core/anotar.js': 'sha256-J3oxL7CwYfGJLubRJNZkfx1yO+MBAYSQ7ixsOeAMKKc=',
  './js/core/bancos.js': 'sha256-e+nXzZ2nGDnJCplMfbF1EXGqzNPJ3oIXlzFFA+PjERU=',
  './js/core/capital.js': 'sha256-TeuPAJ6lXMGEtGG9/VzYOXJ2k7NnMVpVPuevGK0voXQ=',
  './js/core/cierre.js': 'sha256-D9zwoRMTkvZEvdAmZXcGqp/agPWMFlrAaOYgDaMA7iU=',
  './js/core/clientes.js': 'sha256-koTQrremDF533pIpmuwkBTNDbtQAURQFVpJesOzsEU8=',
  './js/core/dinero.js': 'sha256-6DFb3Wd6+rcbWUSCAQQ6bNWgOEtIRNZNn1joPLU0Xiw=',
  './js/core/explicaciones.js': 'sha256-P1vONhDPXrhgsW2vNxolSWZXK2hDY5H17l1h3baDJhg=',
  './js/core/fechas.js': 'sha256-MYKLnEU3+DrIRQ3EHQ1dbehsOOPg/7o5bxE+92eHjjk=',
  './js/core/festivos.js': 'sha256-TTxxXAsVWP87QsDryJFtaZy7L0iHQy3vEbIE4kXZvs0=',
  './js/core/ics.js': 'sha256-QZlhMX7XtnL1pg5MPFnESGRL7WCLUmDsx/mGLW3dsxU=',
  './js/core/inventario.js': 'sha256-dMpfQbyF+tyak3iHfowURJuzINZZdAyIa8y7AYzKWao=',
  './js/core/mensajes.js': 'sha256-fSJB9ixBA72gDKmKeMxpNjM4Sinn7xTLc9kor46N4RI=',
  './js/core/movimientos.js': 'sha256-ke8YLBok/HvoiOoL0BsfwM4PdavOs2mLLOQR8hb5fBo=',
  './js/core/nota.js': 'sha256-KL5WnHbetbfh8RStTo3EutMIj7Avwd1os53i5TnKr0U=',
  './js/core/pasos.js': 'sha256-XwA49jG3pxFqQsrKz9dbsr7pO/JradA3wFhY9OiRRpQ=',
  './js/core/perfil.js': 'sha256-wcHifvTxsMvE7hyD9fMWx0m76fJaJ7BvjVjx+oU0QzU=',
  './js/core/perfiles.js': 'sha256-c9tNnGYeOKmB57q+1LBQie4Lz2YcbvdLxA5YR8U1p7I=',
  './js/core/pin.js': 'sha256-0su9YIhQy6E3RXIx7ks0Gmy6ATOj9ea/cyGuuSAKTdo=',
  './js/core/prestamos.js': 'sha256-2Ojxm+TxDQ8+1duGgXQ8fmtQBjWKpVaCPfq9ibBPFoQ=',
  './js/core/promesa.js': 'sha256-3nV/MoxH2CvTqvTSt4CCPx+1C9Kb5sNksFr3P3ElgVY=',
  './js/core/recibo.js': 'sha256-WKTbTQboExRLLBfoX378RY3JcexBjUAG1+bU6y0FxJs=',
  './js/core/tasa.js': 'sha256-rFOg1nS03Sq27GMhredNOB2UkgrEIJGfgcCX6510p3c=',
  './js/data/auth.js': 'sha256-HlYrnD662J0AyQHTxECWYF3+YeEJt0xaLZLmLq2Z2Y8=',
  './js/data/db.js': 'sha256-nQ6h1L6KGwSc+xHykDi3tdoqRrd+WffRT4mnhaMDTGk=',
  './js/data/drive.js': 'sha256-DBhDDNPlVNy9szNDG2mjeuUZ3Guge2fArf6TVaX70kA=',
  './js/data/esquema.js': 'sha256-UJd89gYjxQVD6sORVhsYA33R7KuKdpaK/aebfL4Phdo=',
  './js/data/gunzip.js': 'sha256-mY6NLOdPoA10jv5K3haW4E7+D4jvKhz+PrRI5zVk2wQ=',
  './js/data/store.js': 'sha256-KSwKpGsP8nFnWo1GN1xjlETy5Kc7u4zROybVeWhsNPo=',
  './js/data/sync.js': 'sha256-BjNPFfN/hkP8xfwZlUzOvPLK3L0RKBzY+aEauk4M6SI=',
  './js/data/union.js': 'sha256-UN29mnDMWhgwW1xv8wuaclULKd/55z4OCQoDbD0oFEc=',
  './js/intro.js': 'sha256-rlOhbcrchHMMcAeTFkatdWPoGKHHV2fxbzpQO71z5uc=',
  './js/modulos/compraventa.js': 'sha256-t2EO3445Te28zvl2WdNhA6L+8yWYiWDC/M3iodgezYk=',
  './js/modulos/personal.js': 'sha256-cUd+MIDlJXlxGW/EckAjXuhaerExaCH3bQ6eQf6ORxM=',
  './js/modulos/prestamos.js': 'sha256-0PtQ017j6iiCc1z7leeae+gcU69wwY6I/u6sT1FV9ss=',
  './js/modulos/registro.js': 'sha256-LYUvra9/J2PBBC/9TLK1OszEoFh/1wrvYYujJudr52I=',
  './js/screens/ajustes.js': 'sha256-scV0I84t5xD7KQ45lZlIu7Q0YRAFK0kWbb4cfbGk3sE=',
  './js/screens/candado.js': 'sha256-PaKu4j56OcvixJCKBW4nbhZQ0D0cm0LvDse7o+8SiC4=',
  './js/screens/cierre.js': 'sha256-DrQw2Wg7Joudwi/B9bkXlF4YV+fpIqcTUS7SnWgQHhA=',
  './js/screens/clientes.js': 'sha256-iTpcy+zxxIZAQX0LUeZgsZlt7HeEylTxT7scblq38Fc=',
  './js/screens/copia.js': 'sha256-cHHqSWm243RQDwWhd18P2MY6fXAHiHks+JDWeY6TKno=',
  './js/screens/cuentas.js': 'sha256-v0DiepSR747vVMCd+qGn+eRwDfEZilq1sgT/oUYDLbA=',
  './js/screens/entrada.js': 'sha256-Y3eQdipkFSKM0EkhWIhtWT4CQW0TYOyOdzGJJ5WTsJY=',
  './js/screens/enviar.js': 'sha256-d/+zM0myKs1kB5lXXVxbWjnfiJQnvKIZhUULpI+0F8A=',
  './js/screens/fotos.js': 'sha256-hLKZqXeLdSDFh15fAsmINSCAUhB4zNF2f9Vp4UKoUiA=',
  './js/screens/guia.js': 'sha256-0Q8V+lGvVE4575HMx0n34gIgng+LDkX0dVNjfT18P0s=',
  './js/screens/importar.js': 'sha256-kyk10BHwiNyE61FagSzXO3V51h1g9L+RFxcYDAeE5OI=',
  './js/screens/inicio.js': 'sha256-s0Lr9Mh8AfKubSmtQedCNeLeTurjSTqQVMPr2tjRX9U=',
  './js/screens/inventario.js': 'sha256-UKJwKOU5OeoZXQYOKTTyoQt0mIvXBTOsJrOdvyDlUjQ=',
  './js/screens/movimientos.js': 'sha256-zOB25zVKz9dePe8YFWOvRPKw+W0FWH3Yzg3WAVS42X8=',
  './js/screens/pasos.js': 'sha256-mefUOjYieRGl0hz09+irv/3D8CVSxLkrd7tsLy3+AHE=',
  './js/screens/perfiles.js': 'sha256-AFJRBXKMgl/CfnP4Ob+DA5fd212QsX3MUMHS4FTizdA=',
  './js/screens/prestamo-acciones.js': 'sha256-pFFVNfy2RiiGW0Bpyjr7raTRQrdWu5lEJQPNBdwH01U=',
  './js/screens/prestamo-form.js': 'sha256-m+A4Wrsd+64k1YeYVuclJNZb/axKlFktkglX+SJSNLM=',
  './js/screens/prestamos.js': 'sha256-j1cMy2QKsY/V4nl4Uf5LM65qUwjt6yb1yM4wOdvoPjs=',
  './js/screens/registrar.js': 'sha256-xsmhSzoU+PJfVwVKlHtqP5BetAvIpu93wXUvQIRAwOU=',
  './js/screens/ruta.js': 'sha256-b/Awmlv8AqD6j0Bv1HgQPcoSXHfeJjUwbaTPHuoRjIw=',
  './js/ui/ayuda.js': 'sha256-hfnXEe2CxyCLJOoAKVS8BlGyWpjirefybs8Er2xFJVQ=',
  './js/ui/descargar.js': 'sha256-TVS0NlBTFIt+kz8uyGRrtaWXrpYnPsgV+L9GD7SyV7w=',
  './js/ui/nativo.js': 'sha256-SkN9QHqy2YmjoaFTybvReVZmRJjz/93O+ye4LmT7Ekg=',
  './js/ui/recibo.js': 'sha256-Xd/29aydJD0umaI1VrbA7CqL8Al3tAV7CoLR+SDOMBA=',
  './js/ui/router.js': 'sha256-eX3PpN2twzUx19rpgSlWPRvle0HZJx+kRV2LphXfy8s=',
  './js/ui/saldo.js': 'sha256-BLMB7uk4FYkjdqQiK1iJ6TbWrmV1/GrNoUPLq6ZTKNo=',
  './js/ui/sonido.js': 'sha256-Kpoq4RfU2bt1mdTcX1ZB9l+rTzZaYxCVSE/jUR9e8bk=',
  './js/ui/ui.js': 'sha256-mZqTiHlCENvI7mz+4HMYqiP42i6XuFZwRE4ib8nhzOU=',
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
