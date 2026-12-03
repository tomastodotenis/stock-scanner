import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp } from './harness.mjs';

test('Sectores de únicos: se pueden marcar varios y el modo Único pregunta a cuál va cuando hay más de uno', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(async () => {
      const mk = k => ({ name: 'Zapatilla ' + k, sku: 'SKU' + k, barcode: k, talle: '9', canonical: k });
      catalog = { A1: mk('A1'), A2: mk('A2'), A3: mk('A3') };
      depositos = { dep_a: { id: 'dep_a', nombre: 'Soler' } }; depActivo = 'dep_a'; isAdmin = true;
      stockDB = { dep_a: { A1: 1, A2: 1, A3: 1 } };
      sectoresDB = { dep_a: { s1: { id: 's1', nombre: 'Rack 1', codigo: 'SEC-1' }, u1: { id: 'u1', nombre: 'Únicos A', codigo: 'SEC-UA' }, u2: { id: 'u2', nombre: 'Únicos B', codigo: 'SEC-UB' } } };
      sectorMapDB = { dep_a: { A1: 's1', A2: 's1', A3: 's1' } };
      sectorUnicoDB = { dep_a: 'u1' }; // formato viejo: un solo sector
      const out = {};
      out.viejo = unicoIds('dep_a');
      await setSectorUnico('u2');
      out.dos = unicoIds('dep_a');
      out.estrellas = [...document.querySelectorAll('#secList .sec-row')].length >= 0;
      sectorActivo = null; setModo('unico');
      out.desc = document.getElementById('modoDesc').textContent;
      await processCode('A1', false);
      out.pregunta = { head: document.getElementById('srh').textContent, botones: document.querySelectorAll('#srb button[onclick^="elegirUnico"]').length, sector: sectorMapDB.dep_a.A1 };
      elegirUnico('u2');
      out.elegido = { sector: sectorMapDB.dep_a.A1, activo: sectorActivo, head: document.getElementById('srh').textContent };
      await processCode('A2', false);
      out.siguiente = { sector: sectorMapDB.dep_a.A2, head: document.getElementById('srh').textContent };
      sectorActivo = 'u1'; await processCode('A3', false);
      out.otro = sectorMapDB.dep_a.A3;
      await setSectorUnico('u1'); out.quitado = unicoIds('dep_a');
      return out;
    });
    assert.deepEqual(r.viejo, ['u1']);
    assert.deepEqual(r.dos, ['u1', 'u2']);
    assert.match(r.desc, /Únicos A, Únicos B/);
    assert.equal(r.pregunta.head, '⭐ ¿A qué sector de únicos va?'); assert.equal(r.pregunta.botones, 2); assert.equal(r.pregunta.sector, 's1', 'todavía no se movió');
    assert.deepEqual(r.elegido, { sector: 'u2', activo: 'u2', head: '⭐ Enviado a únicos' });
    assert.equal(r.siguiente.sector, 'u2', 'el siguiente va directo al sector activo');
    assert.equal(r.otro, 'u1');
    assert.deepEqual(r.quitado, ['u2']);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
