import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp } from './harness.mjs';

test('Stock: se puede filtrar por depósito (Local / Soler)', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(() => {
      depositos = { dep_a: { id: 'dep_a', nombre: 'Soler' }, dep_b: { id: 'dep_b', nombre: 'Local' } };
      catalog = {
        Z1: { name: 'Zapatilla Uno', sku: 'Z1', canonical: 'Z1', talle: '40' },
        Z2: { name: 'Zapatilla Dos', sku: 'Z2', canonical: 'Z2', talle: '41' },
      };
      stockDB = { dep_a: { Z1: 3, Z2: 1 }, dep_b: { Z1: 2 } };
      sectorMapDB = { dep_a: {}, dep_b: {} }; sectoresDB = { dep_a: {}, dep_b: {} };
      filterDep = ''; filterSec = ''; searchQuery = '';
      renderStock();
      const sel = document.getElementById('depFilter');
      const opciones = [...sel.options].map(o => o.textContent);
      const filas = () => [...document.querySelectorAll('#stockList .stbl-row, #stockList [data-can]')].length || document.getElementById('stockList').textContent;
      const txt = () => document.getElementById('stockList').textContent.replace(/\s+/g, ' ');
      const todos = txt();
      sel.value = 'dep_b'; sel.dispatchEvent(new Event('change'));
      const local = txt();
      const valor = sel.value;
      // "Quitar" desde otro lado deja el selector en Todos
      filterDep = ''; renderStock();
      return { opciones, todos, local, valor, despues: sel.value, filas: filas() };
    });
    assert.deepEqual(r.opciones, ['Todos los depósitos', 'Soler', 'Local']);
    assert.match(r.todos, /Zapatilla Uno/); assert.match(r.todos, /Zapatilla Dos/);
    assert.match(r.local, /Zapatilla Uno/); assert.doesNotMatch(r.local, /Zapatilla Dos/, 'en Local no hay de la Dos');
    assert.equal(r.valor, 'dep_b');
    assert.equal(r.despues, '');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
