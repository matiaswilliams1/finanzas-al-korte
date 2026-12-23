// Ficha del cliente (deuda, abono, WhatsApp, fotos) y su formulario.
import * as store from '../data/store.js';
import { html, delegar, $, toast, abrirHoja, confirmar, mostrarErrores, boton, cifra, fila, listaVacia, campoTexto, campoArea, segmentado, etiqueta } from '../ui/ui.js';
import { registrarPantalla, ir } from '../ui/router.js';
import { formatoPesos } from '../core/dinero.js';
import { hoy, formatoCorto, formatoFecha } from '../core/fechas.js';
import { estadoPrestamo, lineaCuentaAbierta } from '../core/prestamos.js';
import { porDevolver } from '../core/inventario.js';
import { mensajesDelCliente } from '../core/mensajes.js';
import {
  loQueDebe, enlaceWhatsAppLibre, quienMeDebe, historialCliente,
  formatoTelefono, resumenDebe, fotosHuerfanas,
} from '../core/clientes.js';
import { pintar, hojaForm, alEnviar, pausa } from './cuentas.js';
import { abrirFormPrestamo } from './prestamo-form.js';
import { etiquetaEstado } from './prestamos.js';
import { abrirAbono, abrirPromesa } from './prestamo-acciones.js';


const CALIFICACIONES = {
  bueno: { texto: 'Bueno', tono: 'ok' },
  regular: { texto: 'Regular', tono: 'alerta' },
  malo: { texto: 'Malo', tono: 'peligro' },
};
const urlCache = new Map();
async function urlDeFoto(id) {
  if (urlCache.has(id)) return urlCache.get(id);
  const u = await store.urlFoto(id);
  if (u) urlCache.set(id, u);
  return u;
}

async function comprimirImagen(archivo, max = 1280) {
  let fuente = null; let ancho = 0; let alto = 0; let liberar = () => {};
  if (typeof createImageBitmap === 'function') {
    try {
      const b = await createImageBitmap(archivo, { imageOrientation: 'from-image' });
      fuente = b; ancho = b.width; alto = b.height; liberar = () => b.close?.();
    } catch (e) { fuente = null; }
  }
  if (!fuente) {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    await new Promise((ok, mal) => { img.onload = ok; img.onerror = mal; img.src = url; });
    fuente = img; ancho = img.naturalWidth; alto = img.naturalHeight; liberar = () => URL.revokeObjectURL(url);
  }
  const factor = Math.min(1, max / Math.max(ancho, alto));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(ancho * factor));
  canvas.height = Math.max(1, Math.round(alto * factor));
  canvas.getContext('2d').drawImage(fuente, 0, 0, canvas.width, canvas.height);
  liberar();
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.8));
  if (!blob) throw new Error('No se pudo comprimir');
  return blob;
}

registrarPantalla('cliente', { titulo: 'Cliente', pestaña: 'clientes', atras: 'inicio', render: renderCliente });

const enEspera = new Set(); // clientes recién borrados cuyas fotos aún no se sueltan

function renderCliente(cont, { id } = {}) {
  const c = store.obtener('clientes', id);
  if (!c) {
    pintar(cont, listaVacia({ titulo: 'No encontramos este cliente', accion: { texto: 'Ir a Mi negocio', ruta: 'inicio' } }));
    return;
  }
  const d = store.datos();
  const hoyF = hoy();
  const { total } = loQueDebe(d, id, hoyF);
  const { cuotas, valor, proximo } = resumenDebe(d, id, hoyF);
  const persona = quienMeDebe(d, hoyF).personas.find((x) => x.clienteId === id) || null;
  const textos = new Map((persona?.items || []).map((i) => [i.id, i.texto]));
  const items = d.prestamos.filter((p) => p.clienteId === id).map((p) => ({ p, est: estadoPrestamo(p, d.pagos, hoyF) }));
  const activos = items.filter((x) => textos.has(x.p.id));
  const cerrados = items.filter((x) => x.est.cerrado);
  const nombreDeuda = (p) => (textos.get(p.id) && textos.get(p.id) !== 'Préstamo' ? textos.get(p.id) : `${p.origen === 'venta' || p.fiado ? 'Venta' : 'Préstamo'} del ${formatoCorto(p.fechaInicio)}`);
  const filaDeuda = ({ p, est }) => fila({
    titulo: nombreDeuda(p),
    subtitulo: html`${est.cerrado ? '' : p.abierto || p.fiado ? lineaCuentaAbierta(p) : `Pagó ${est.cuotasPagadas} de ${est.cuotas.length} cuota${est.cuotas.length === 1 ? '' : 's'}`} ${est.cerrado || est.diasAtraso > 0 ? etiquetaEstado(est, p) : ''}`,
    derecha: cifra(est.cerrado ? p.totalDevolver : est.saldo, { tam: 's' }), ruta: `prestamo?id=${p.id}`,
  });
  const fotos = d.fotos.filter((f) => f.clienteId === id);
  const historial = historialCliente(d, id);
  const filaHistorial = (h) => html`<span class="cb-historial__fecha">${formatoFecha(h.fecha)}</span><span>${h.texto}</span><span class="negrita">${formatoPesos(h.valor)}</span>`;
  const dato = (rotulo, v) => (v ? html`<div><div class="texto-3">${rotulo}</div><div>${v}</div></div>` : '');
  const cal = CALIFICACIONES[c.calificacion];
  // Ventas en las que abonó de más (por una devolución o porque bajó el precio) y aún no se le ha devuelto.
  const porVolver = items.map((x) => ({ id: x.p.id, valor: porDevolver(d, x.p.id, hoyF) })).filter((x) => x.valor > 0);

  const raiz = pintar(cont, html`
    <div class="pila pila--grande">
      ${porVolver.map((x) => html`<div class="banner banner--alerta pila pila--chica"><div>Te falta devolverle ${formatoPesos(x.valor)}</div>${boton('Ya se los devolví', { attrs: { 'data-accion': 'ya-devolvi', 'data-id': x.id } })}</div>`)}
      <div class="tarjeta pila cb-ficha">
        <h2>${c.nombre}</h2>
        <div><div class="texto-2">Te debe</div>${cifra(total, { tam: 'xl' })}</div>
        ${total > 0 ? html`<dl class="bi-datos">
          <div><dt>Cuotas que debe</dt><dd class="${cuotas ? 'cb-rojo' : ''}">${cuotas ? `${cuotas} · ${formatoPesos(valor)}` : 'Ninguna, está al día'}</dd></div>
          <div><dt>Próximo pago</dt><dd>${proximo ? `${proximo.fecha === hoyF ? 'Hoy' : formatoCorto(proximo.fecha)} · ${formatoPesos(proximo.valor)}` : 'Sin fecha'}</dd></div>
        </dl>` : ''}
        ${total > 0 ? boton('Abonó', { bloque: true, attrs: { 'data-accion': 'abono' } }) : boton('Nuevo préstamo', { bloque: true, attrs: { 'data-accion': 'prestamo' } })}
        ${boton('Escribirle por WhatsApp', { variante: 'secundario', bloque: true, attrs: { 'data-accion': 'escribir' } })}
      </div>

      ${activos.length ? html`<div class="lista">${activos.map(filaDeuda)}</div>` : ''}

      <details class="detalles"><summary>Más opciones</summary><div class="detalles__cuerpo pila">
        <div class="hilera hilera--envolver cb-acciones">
          ${total > 0 ? boton('Nuevo préstamo', { variante: 'secundario', chico: true, attrs: { 'data-accion': 'prestamo' } }) : ''}
          ${activos.length ? boton('Quedó de pagar', { variante: 'secundario', chico: true, attrs: { 'data-accion': 'quedo' } }) : ''}
          ${c.telefono ? html`<a class="btn btn--secundario btn--chico" href="tel:${c.telefono}">Llamar</a>` : ''}
          ${boton('Editar cliente', { variante: 'secundario', chico: true, attrs: { 'data-accion': 'editar' } })}
          ${boton('Agregar foto', { variante: 'secundario', chico: true, attrs: { 'data-accion': 'foto' } })}
        </div>
        <input type="file" accept="image/*" data-subir class="oculto" aria-label="Foto del cliente">
        ${cal ? etiqueta(`${cal.texto}`, cal.tono) : ''}
        ${dato('Teléfono', formatoTelefono(c.telefono))}
        ${dato('Cédula', c.cedula)}
        ${dato('Dirección o barrio', c.direccion)}
        ${dato('Fiador o codeudor', c.fiador ? [c.fiador.nombre, c.fiador.telefono, c.fiador.cedula].filter(Boolean).join(' · ') : '')}
        ${dato('Notas', c.notas)}
        ${fotos.length ? html`<div class="p-fotos">${fotos.map((f) => html`
          <button type="button" class="p-foto" data-accion="ver-foto" data-id="${f.id}"><img data-foto="${f.id}" alt="Foto del cliente" loading="lazy"></button>`)}</div>` : ''}
        ${cerrados.length ? html`<div class="seccion-titulo">Ya pagados o cerrados</div><div class="lista">${cerrados.map(filaDeuda)}</div>` : ''}
        ${historial.length ? html`<div class="seccion-titulo">Historial</div><div class="cb-historial">${historial.map(filaHistorial)}</div>` : ''}
        ${boton('Borrar cliente', { variante: 'texto', bloque: true, attrs: { 'data-borra': '1', 'data-accion': 'borrar' } })}
      </div></details>
    </div>`, {
    abono: () => abrirAbono(id),
    escribir: () => abrirEscribir(c, hoyF),
    editar: () => abrirFormCliente({ id }),
    prestamo: () => abrirFormPrestamo({ clienteId: id }),
    quedo: () => abrirPromesa(activos.map((x) => x.p.id)),
    'ya-devolvi': async (el) => (await import('./inventario.js')).devolverSobrante(el.dataset.id),
    foto: () => $('[data-subir]', raiz).click(),
    'ver-foto': (el) => verFoto(el.dataset.id),
    borrar: async () => {
      if (store.datos().prestamos.some((p) => p.clienteId === id)) {
        toast('Este cliente tiene préstamos o ventas a crédito. Bórralos primero.', { tipo: 'error' });
        return;
      }
      if (!(await confirmar({ titulo: 'Borrar cliente', mensaje: `¿Borrar a ${c.nombre} y sus fotos?`, aceptar: 'Borrar', peligro: true }))) return;
      // W25: borrado suave con «Deshacer»; las fotos se sueltan solo cuando ya no se puede deshacer.
      await store.borrar('clientes', id);
      enEspera.add(id);
      toast(`Borraste a ${c.nombre}`, { tipo: 'ok', duracion: 8000, accion: { texto: 'Deshacer', alTocar: async () => {
        try { await store.actualizar('clientes', id, { deleted: false }); toast('Listo, se deshizo', { tipo: 'ok' }); }
        catch (e) { console.error('Deshacer cliente:', e?.message); toast('No se pudo deshacer', { tipo: 'error' }); }
      } } });
      setTimeout(() => { enEspera.delete(id); soltarFotosHuerfanas(); }, 8500);
      await pausa();
      ir('inicio');
    },
  });

  delegar(raiz, 'change', '[data-subir]', async (ev, inp) => {
    const archivo = inp.files?.[0];
    if (!archivo) return;
    try {
      toast('Guardando foto…');
      await store.guardarFoto(await comprimirImagen(archivo), { clienteId: id, tipo: 'otra' });
      toast('Foto guardada', { tipo: 'ok' });
    } catch (e) {
      toast('No se pudo guardar la foto', { tipo: 'error' });
    }
    inp.value = '';
  });

  for (const img of raiz.querySelectorAll('img[data-foto]')) {
    urlDeFoto(img.dataset.foto).then((u) => {
      if (u) img.src = u; else img.replaceWith(Object.assign(document.createElement('span'), { textContent: 'Foto', className: 'p-foto-vacia' }));
    }).catch(() => {});
  }
}

/** W25: fotos de clientes ya borrados. También se llama al abrir la app, por si se cerró antes de soltarlas. */
export function soltarFotosHuerfanas() {
  for (const fid of fotosHuerfanas(store.datos(), [...enEspera])) store.borrar('fotos', fid).catch((e) => console.error('Fotos huérfanas:', e?.message));
}

/** Qué mandarle por WhatsApp: los mensajes que aplican hoy. */
function abrirEscribir(c, hoyF) {
  const [primero, ...resto] = mensajesDelCliente(store.datos(), c.id, hoyF);
  if (primero.clave === 'cuenta') return abrirHojaCuenta(primero.texto, c.telefono);
  const cuenta = resto[resto.length - 1].texto;
  const opcion = (m, i) => {
    const variante = i ? 'secundario' : 'primario';
    return m.clave === 'cuenta' ? boton(m.titulo, { variante, bloque: true, attrs: { 'data-cuenta': '1' } })
      : html`<a class="btn btn--${variante} btn--bloque" href="${enlaceWhatsAppLibre(c.telefono, m.texto)}" target="_blank" rel="noopener">${m.titulo}</a>`;
  };
  const h = abrirHoja({
    titulo: `Escribirle a ${c.nombre}`,
    contenido: html`<div class="pila">
      <p class="texto-2">Se abre WhatsApp con el mensaje escrito. Tú lo envías.</p>
      ${[primero, ...resto].map(opcion)}
      ${c.telefono ? '' : html`<p class="texto-2">No tiene teléfono guardado: WhatsApp te deja escoger el contacto.</p>`}
    </div>`,
    alAbrir: (el, cerrar) => $('[data-cuenta]', el).addEventListener('click', () => { cerrar(); h.cerrada.then(() => pausa()).then(() => abrirHojaCuenta(cuenta, c.telefono)); }),
  });
  return h;
}

/** C22: estado de cuenta en pantalla, con WhatsApp, Copiar e Imprimir. */
export function abrirHojaCuenta(texto, telefono) {
  return abrirHoja({
    titulo: 'Estado de cuenta',
    ancho: 'ancho',
    contenido: html`<div class="pila cb-cuenta">
      <textarea class="cb-cuenta__texto" readonly rows="${Math.min(24, String(texto).split('\n').length + 1)}" aria-label="Estado de cuenta">${texto}</textarea>
      <a class="btn btn--primario btn--bloque" href="${enlaceWhatsAppLibre(telefono, texto)}" target="_blank" rel="noopener">Enviar por WhatsApp</a>
      ${boton('Copiar', { variante: 'secundario', bloque: true, attrs: { 'data-accion': 'copiar' } })}
      ${boton('Imprimir o guardar PDF', { variante: 'secundario', bloque: true, attrs: { 'data-accion': 'imprimir' } })}
    </div>`,
    alAbrir: (el) => {
      const ta = el.querySelector('textarea');
      ta.style.height = `${ta.scrollHeight + 2}px`; // se ve entero, sin recuadro que se desplaza
      delegar(el, 'click', '[data-accion]', async (ev, b) => {
        if (b.dataset.accion === 'copiar') {
          try { await navigator.clipboard.writeText(texto); toast('Copiado. Pégalo en WhatsApp', { tipo: 'ok' }); }
          catch (e) { ta?.focus(); ta?.select(); toast('Ya está seleccionado: mantén presionado y elige Copiar'); }
        } else if (b.dataset.accion === 'imprimir') {
          document.body.classList.add('imprimiendo-cuenta');
          window.addEventListener('afterprint', () => document.body.classList.remove('imprimiendo-cuenta'), { once: true });
          try { window.print(); } catch (e) { document.body.classList.remove('imprimiendo-cuenta'); }
        }
      });
    },
  });
}

async function verFoto(fotoId) {
  const f = store.obtener('fotos', fotoId);
  if (!f) return;
  const url = await urlDeFoto(fotoId);
  const h = abrirHoja({
    titulo: 'Foto',
    ancho: 'ancho',
    contenido: html`<div class="pila">
      ${url ? html`<img class="p-foto-grande" src="${url}" alt="Foto del cliente">` : html`<p class="texto-2">La foto aún no está disponible en este celular o computador. Se descargará cuando haya conexión.</p>`}
      ${boton('Borrar foto', { variante: 'peligro', bloque: true, attrs: { 'data-accion': 'eliminar-foto' } })}
    </div>`,
    alAbrir: (el, cerrar) => {
      delegar(el, 'click', '[data-accion="eliminar-foto"]', async () => {
        if (await confirmar({ titulo: 'Borrar foto', mensaje: '¿Borrar esta foto?', aceptar: 'Borrar', peligro: true })) {
          await store.borrar('fotos', fotoId);
          cerrar();
        }
      });
    },
  });
  return h;
}

// ---------- Formulario ----------

export function abrirFormCliente({ id = null } = {}) {
  const c = id ? store.obtener('clientes', id) : null;
  const fi = c?.fiador || {};
  return hojaForm({
    titulo: c ? 'Editar cliente' : 'Nuevo cliente',
    contenido: html`
      <form class="pila" novalidate>
        ${campoTexto({ nombre: 'nombre', etiqueta: 'Nombre', valor: c?.nombre || '', requerido: true })}
        ${campoTexto({ nombre: 'telefono', etiqueta: 'Celular, para escribirle por WhatsApp', valor: c?.telefono || '', tipo: 'tel', placeholder: '300 123 4567' })}
        <details class="detalles"><summary>Más datos</summary><div class="detalles__cuerpo pila">
          ${segmentado({ nombre: 'trato', etiqueta: 'Cómo saludarlo en los mensajes', valor: c?.trato || '', opciones: [{ valor: '', texto: 'Por su nombre' }, { valor: 'don', texto: 'Don' }, { valor: 'dona', texto: 'Doña' }, { valor: 'empresa', texto: 'Empresa' }] })}
          ${campoTexto({ nombre: 'cedula', etiqueta: 'Cédula o documento', valor: c?.cedula || '' })}
          ${campoTexto({ nombre: 'direccion', etiqueta: 'Dirección o barrio', valor: c?.direccion || '' })}
          ${segmentado({ nombre: 'calificacion', etiqueta: 'Calificación', valor: c?.calificacion || '', opciones: [{ valor: '', texto: 'Sin calificar' }, { valor: 'bueno', texto: 'Bueno' }, { valor: 'regular', texto: 'Regular' }, { valor: 'malo', texto: 'Malo' }] })}
          ${campoTexto({ nombre: 'fiadorNombre', etiqueta: 'Fiador o codeudor: nombre', valor: fi.nombre || '' })}
          ${campoTexto({ nombre: 'fiadorTelefono', etiqueta: 'Teléfono del fiador', valor: fi.telefono || '', tipo: 'tel' })}
          ${campoTexto({ nombre: 'fiadorCedula', etiqueta: 'Cédula del fiador', valor: fi.cedula || '' })}
          ${campoArea({ nombre: 'notas', etiqueta: 'Notas', valor: c?.notas || '' })}
        </div></details>
        ${boton('Guardar', { tipo: 'submit', bloque: true })}
      </form>`,
  }, (el, cerrar) => {
    const form = $('form', el);
    alEnviar(form, async (v) => {
      const nombre = String(v.nombre || '').trim();
      if (!nombre) { mostrarErrores(form, { nombre: 'Escribe el nombre del cliente' }); return; }
      const campos = {
        nombre,
        trato: v.trato || '',
        telefono: String(v.telefono || '').replace(/\D/g, ''),
        cedula: v.cedula || '',
        direccion: v.direccion || '',
        fiador: v.fiadorNombre || v.fiadorTelefono || v.fiadorCedula
          ? { nombre: v.fiadorNombre || '', telefono: String(v.fiadorTelefono || '').replace(/\D/g, ''), cedula: v.fiadorCedula || '' } : null,
        notas: v.notas || '',
        calificacion: v.calificacion || null,
      };
      const r = c ? await store.actualizar('clientes', c.id, campos) : await store.crear('clientes', campos);
      toast(c ? 'Cliente actualizado' : 'Cliente creado', { tipo: 'ok' });
      cerrar(r.id);
    });
  });
}
