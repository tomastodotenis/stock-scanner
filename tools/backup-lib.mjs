// Funciones del backup de Firestore (separadas para poder probarlas sin conectarse a la base).

// Convierte los valores propios de Firestore (fechas, referencias, bytes) en JSON común y reversible.
export function aJson(v) {
  if (v === null || v === undefined) return v ?? null;
  if (Array.isArray(v)) return v.map(aJson);
  if (typeof v === 'object') {
    if (typeof v.toDate === 'function' && 'seconds' in v) return { __ts: v.toDate().toISOString() };      // Timestamp
    if (typeof v.path === 'string' && typeof v.firestore === 'object') return { __ref: v.path };            // DocumentReference
    if (typeof v.latitude === 'number' && typeof v.longitude === 'number' && Object.keys(v).length <= 4) return { __geo: [v.latitude, v.longitude] };
    if (typeof Buffer !== 'undefined' && Buffer.isBuffer(v)) return { __bytes: v.toString('base64') };
    const o = {};
    for (const k of Object.keys(v)) o[k] = aJson(v[k]);
    return o;
  }
  return v;
}

// Operación inversa, para restaurar. `db` es la instancia de firebase-admin y `Timestamp` su clase.
export function deJson(v, db, Timestamp) {
  if (Array.isArray(v)) return v.map(x => deJson(x, db, Timestamp));
  if (v && typeof v === 'object') {
    if ('__ts' in v) return Timestamp.fromDate(new Date(v.__ts));
    if ('__ref' in v) return db.doc(v.__ref);
    if ('__bytes' in v) return Buffer.from(v.__bytes, 'base64');
    const o = {};
    for (const k of Object.keys(v)) o[k] = deJson(v[k], db, Timestamp);
    return o;
  }
  return v;
}

// Colecciones que no vale la pena respaldar (datos efímeros) y las que tienen subcolecciones a incluir.
export const OMITIR = new Set(['llamadas']);
export const SUBCOLECCIONES = { chats: ['mensajes'] };

export function nombreArchivo(col, sub) { return (sub ? col + '__' + sub : col) + '.json'; }
