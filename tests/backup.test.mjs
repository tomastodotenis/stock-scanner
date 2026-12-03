import test from 'node:test';
import assert from 'node:assert/strict';
import { aJson, deJson, nombreArchivo } from '../tools/backup-lib.mjs';

class Ts { constructor(s) { this.seconds = s; } toDate() { return new Date(this.seconds * 1000); } static fromDate(d) { return new Ts(d.getTime() / 1000); } }

test('Backup: fechas, referencias y anidados se pasan a JSON y vuelven iguales', () => {
  const ref = { path: 'config/meli', firestore: {} };
  const orig = { n: 1, texto: 'hola', nulo: null, lista: [1, { t: new Ts(1700000000) }], mapa: { a: { t: new Ts(5) } }, ref };
  const json = aJson(orig);
  assert.deepEqual(json.lista[1], { t: { __ts: '2023-11-14T22:13:20.000Z' } });
  assert.deepEqual(json.ref, { __ref: 'config/meli' });
  assert.equal(JSON.parse(JSON.stringify(json)).mapa.a.t.__ts, '1970-01-01T00:00:05.000Z');
  const db = { doc: p => ({ path: p, firestore: {} }) };
  const vuelta = deJson(JSON.parse(JSON.stringify(json)), db, Ts);
  assert.equal(vuelta.lista[1].t.seconds, 1700000000);
  assert.equal(vuelta.ref.path, 'config/meli');
  assert.equal(vuelta.mapa.a.t.seconds, 5);
});

test('Backup: nombres de archivo', () => {
  assert.equal(nombreArchivo('stock'), 'stock.json');
  assert.equal(nombreArchivo('chats', 'mensajes'), 'chats__mensajes.json');
});
