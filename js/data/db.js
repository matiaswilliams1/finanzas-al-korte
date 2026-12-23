// IndexedDB: una base por perfil, con un solo almacén: kv (doc, pendientes).
export function nombreBase(perfil) {
  return perfil === 'local' ? 'finanzas-al-korte-local' : 'finanzas-al-korte-g-' + String(perfil).replace(/^g:/, '').toLowerCase();
}

const ESPERA_MS = 8000;

export function abrir(perfil) {
  return new Promise((ok, mal) => {
    let cerrado = false;
    const bloqueada = (m) => { if (cerrado) return; cerrado = true; clearTimeout(reloj); const e = new Error(m); e.name = 'BaseBloqueada'; mal(e); };
    const reloj = setTimeout(() => bloqueada('El almacenamiento no respondió: ¿está abierta en otra pestaña?'), ESPERA_MS);
    const r = indexedDB.open(nombreBase(perfil), 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); };
    r.onsuccess = () => {
      const db = r.result;
      if (cerrado) { db.close(); return; } // llegó tarde: ya avisamos
      cerrado = true; clearTimeout(reloj);
      db.onversionchange = () => db.close();
      ok(db);
    };
    r.onerror = () => { if (cerrado) return; cerrado = true; clearTimeout(reloj); mal(r.error || new Error('No se pudo abrir el almacenamiento del celular o computador')); };
    r.onblocked = () => bloqueada('El almacenamiento está bloqueado por otra pestaña');
  });
}

const pedir = (req) => new Promise((ok, mal) => { req.onsuccess = () => ok(req.result); req.onerror = () => mal(req.error); });

export function leer(db, almacen, clave) {
  return pedir(db.transaction(almacen, 'readonly').objectStore(almacen).get(clave));
}

// Lee y escribe 'kv' en UNA transacción: fn(doc guardado, pendientes guardados) → [[clave, valor], ...] a escribir.
// Así dos pestañas no se pisan: cada una une lo que encuentra guardado antes de escribir.
export function actualizarKv(db, fn) {
  return new Promise((ok, mal) => {
    const t = db.transaction('kv', 'readwrite');
    const s = t.objectStore('kv');
    let guardado, pendientes, salida;
    const rd = s.get('doc');
    rd.onsuccess = () => { guardado = rd.result; };
    const rp = s.get('pendientes');
    rp.onsuccess = () => {
      pendientes = rp.result;
      try { salida = fn(guardado, pendientes || {}); } catch (e) { t.abort(); mal(e); return; }
      for (const [k, v] of salida.pares) s.put(v, k);
    };
    t.oncomplete = () => ok(salida);
    t.onerror = () => mal(t.error || new Error('No se pudo guardar en este celular o computador'));
    t.onabort = () => mal(t.error || new Error('No se pudo guardar en este celular o computador (¿sin espacio?)'));
  });
}

export function borrarBase(db, perfil) {
  db?.close();
  return new Promise((ok, mal) => {
    const r = indexedDB.deleteDatabase(nombreBase(perfil));
    r.onsuccess = () => ok();
    r.onerror = () => mal(r.error);
    r.onblocked = () => ok();
  });
}
