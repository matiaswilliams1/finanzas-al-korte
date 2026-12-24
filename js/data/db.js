// IndexedDB: una base por perfil. Almacenes: kv (doc, pendientes) y fotos (Blob JPEG por id).
export function nombreBase(perfil) {
  return perfil === 'local' ? 'finanzas-al-korte-local' : 'finanzas-al-korte-g-' + String(perfil).replace(/^g:/, '').toLowerCase();
}

const ESPERA_MS = 8000;

/** `existente`: si ya no está (otra pestaña la pasó a una cuenta), falla en vez de crear una vacía donde nadie mira. */
export function abrir(perfil, { existente = false } = {}) {
  return new Promise((ok, mal) => {
    let cerrado = false;
    const bloqueada = (m) => { if (cerrado) return; cerrado = true; clearTimeout(reloj); const e = new Error(m); e.name = 'BaseBloqueada'; mal(e); };
    const reloj = setTimeout(() => bloqueada('El almacenamiento no respondió: ¿está abierta en otra pestaña?'), ESPERA_MS);
    const r = indexedDB.open(nombreBase(perfil), 2); // 2: la primera versión de la app no tenía «fotos»
    r.onupgradeneeded = (ev) => {
      if (existente && !ev.oldVersion) { r.transaction.abort(); return; }
      for (const a of ['kv', 'fotos']) if (!r.result.objectStoreNames.contains(a)) r.result.createObjectStore(a);
    };
    r.onsuccess = () => {
      const db = r.result;
      if (cerrado) { db.close(); return; } // llegó tarde: ya avisamos
      cerrado = true; clearTimeout(reloj);
      db.onversionchange = () => { db.mudada = true; db.close(); }; // otra pestaña pasó estos datos a una cuenta: aquí ya no se guarda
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

export function claves(db, almacen) {
  return pedir(db.transaction(almacen, 'readonly').objectStore(almacen).getAllKeys());
}

// pares: [[clave, valor], ...] en una sola transacción (todo o nada).
export function escribir(db, almacen, pares) {
  return new Promise((ok, mal) => {
    const t = db.transaction(almacen, 'readwrite');
    const s = t.objectStore(almacen);
    for (const [k, v] of pares) s.put(v, k);
    t.oncomplete = () => ok();
    t.onerror = () => mal(t.error || new Error('No se pudo guardar en este celular o computador'));
    t.onabort = () => mal(t.error || new Error('No se pudo guardar en este celular o computador (¿sin espacio?)'));
  });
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

export function quitar(db, almacen, clave) {
  return pedir(db.transaction(almacen, 'readwrite').objectStore(almacen).delete(clave));
}

export function borrarBase(db, perfil) {
  db?.close();
  return new Promise((ok, mal) => {
    setTimeout(ok, 2000); // una pestaña dormida que la tenga abierta puede no contestar: se borra cuando despierte
    const r = indexedDB.deleteDatabase(nombreBase(perfil));
    r.onsuccess = () => ok();
    r.onerror = () => mal(r.error);
    r.onblocked = () => ok();
  });
}
