// Backup completo de Firestore a archivos JSON. Se usa desde GitHub Actions (ver .github/workflows/backup.yml).
// Variables de entorno: FIREBASE_SERVICE_ACCOUNT (JSON de la cuenta de servicio), BACKUP_DIR (carpeta de salida).
import admin from 'firebase-admin';
import { mkdirSync, writeFileSync } from 'node:fs';
import { aJson, OMITIR, SUBCOLECCIONES, nombreArchivo } from './backup-lib.mjs';

const cred = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}');
if (!cred.project_id) { console.error('Falta el secreto FIREBASE_SERVICE_ACCOUNT'); process.exit(1); }
admin.initializeApp({ credential: admin.credential.cert(cred) });
const db = admin.firestore();
const salida = process.env.BACKUP_DIR || 'backup';
mkdirSync(salida, { recursive: true });

let docs = 0, bytes = 0;
const resumen = {};
function guardar(archivo, filas) {
  const txt = JSON.stringify(filas);
  writeFileSync(`${salida}/${archivo}`, txt);
  docs += filas.length; bytes += txt.length; resumen[archivo] = filas.length;
}

const cols = await db.listCollections();
for (const c of cols) {
  if (OMITIR.has(c.id)) continue;
  const snap = await c.get();
  guardar(nombreArchivo(c.id), snap.docs.map(d => ({ id: d.id, data: aJson(d.data()) })));
  for (const sub of SUBCOLECCIONES[c.id] || []) {
    const filas = [];
    for (const d of snap.docs) {
      const ss = await d.ref.collection(sub).get();
      ss.docs.forEach(x => filas.push({ id: x.id, padre: d.id, data: aJson(x.data()) }));
    }
    guardar(nombreArchivo(c.id, sub), filas);
  }
}
writeFileSync(`${salida}/_resumen.json`, JSON.stringify({ fecha: new Date().toISOString(), docs, bytes, colecciones: resumen }, null, 2));

// Deja constancia para el panel de salud de la app.
await db.doc('config/backups').set({ upd: new Date().toISOString(), docs, bytes, colecciones: Object.keys(resumen).length }, { merge: true });
console.log(`Backup listo: ${docs} documentos en ${Object.keys(resumen).length} archivos`);
