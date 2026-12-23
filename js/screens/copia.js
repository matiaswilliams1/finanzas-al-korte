// La copia de los datos en un archivo, y cuántos días lleva algo sin guardarse fuera del aparato.
import * as store from '../data/store.js';
import { toast } from '../ui/ui.js';
import { descargarArchivo } from '../ui/descargar.js';
import { diasEntre, hoy } from '../core/fechas.js';
import { FECHA_FABRICA } from '../data/esquema.js';

export function guardarCopia() {
  descargarArchivo(`finanzas-al-korte-copia-${hoy()}.json`, JSON.stringify(store.exportarCopia()), 'application/json');
  localStorage.setItem('finanzas-al-korte.copia', new Date().toISOString());
  toast('Copia guardada en tus descargas', { tipo: 'ok' });
}

/** Días que lleva lo más viejo sin guardarse fuera del aparato: en una copia o, con cuenta de Google, en Drive. */
export function diasSinGuardar() {
  const google = localStorage.getItem('finanzas-al-korte.modo') === 'google';
  const ultima = localStorage.getItem(google ? 'finanzas-al-korte.ultimaSync' : 'finanzas-al-korte.copia') || '';
  // Lo sembrado de fábrica (año 2000) no es de la persona: no cuenta.
  const primero = Object.values(store.documento().colecciones).flat().map((r) => r.updatedAt || '').filter((t) => t > ultima && t > FECHA_FABRICA).sort()[0];
  return primero ? diasEntre(hoy(new Date(primero)), hoy()) : 0;
}
