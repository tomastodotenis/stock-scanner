// Restaura UNA colección desde un backup. Por seguridad no escribe nada si no se pasa --aplicar.
// Uso:  node tools/restaurar-firestore.mjs <carpeta-backup> <coleccion> [--aplicar]
// Ej.:  node tools/restaurar-firestore.mjs backup config          (muestra qué haría)
//       node tools/restaurar-firestore.mjs backup config --aplicar (lo hace)
import admin from 'firebase-admin';
import { readFileSync } from 'node:fs';
import { deJson, nombreArchivo } from './backup-lib.mjs';

const [carpeta, col, flag] = process.argv.slice(2);
if (!carpeta || !col) { console.error('Uso: node tools/restaurar-firestore.mjs <carpeta-backup> <coleccion> [--aplicar]'); process.exit(1); }
const cred = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}');
if (!cred.project_id) { console.error('Falta la variable FIREBASE_SERVICE_ACCOUNT (el JSON de la cuenta de servicio)'); process.exit(1); }
admin.initializeApp({ credential: admin.credential.cert(cred) });
const db = admin.firestore();
const filas = JSON.parse(readFileSync(`${carpeta}/${nombreArchivo(col)}`, 'utf8'));
console.log(`${filas.length} documentos en el backup de "${col}"`);
if (flag !== '--aplicar') { console.log('Modo prueba: no se escribió nada. Agregá --aplicar para restaurar.'); process.exit(0); }
let n = 0, lote = db.batch();
for (const f of filas) {
  lote.set(db.collection(col).doc(f.id), deJson(f.data, db, admin.firestore.Timestamp));
  if (++n % 400 === 0) { await lote.commit(); lote = db.batch(); }
}
await lote.commit();
console.log(`Restaurados ${n} documentos en "${col}"`);
