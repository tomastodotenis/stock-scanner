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

test('Stock: los productos que quedaron en 0 se ven marcados "Sin stock" (y se pueden filtrar)', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(() => {
      depositos = { dep_a: { id: 'dep_a', nombre: 'Soler' }, dep_b: { id: 'dep_b', nombre: 'Local' } };
      catalog = {
        Z1: { name: 'Zapatilla Uno', sku: 'Z1', canonical: 'Z1', talle: '40' },
        Z2: { name: 'Zapatilla Dos', sku: 'Z2', canonical: 'Z2', talle: '41' },
        Z3: { name: 'Zapatilla Tres', sku: 'Z3', canonical: 'Z3', talle: '42' },
      };
      // como llega de la base: la Tres se vendió toda en el Local (queda guardada con 0)
      aplicarStockServidor('dep_a', { stock: { Z1: 3 } });
      aplicarStockServidor('dep_b', { stock: { Z2: 2, Z3: 0, '195022096855': 0 } }); // el último no está en el catálogo: en 0 no se muestra
      sectorMapDB = { dep_a: {}, dep_b: {} }; sectoresDB = { dep_a: {}, dep_b: {} };
      filterDep = ''; filterSec = ''; searchQuery = '';
      const filas = () => [...document.querySelectorAll('#stockList .stbl-row')].map(f => f.querySelector('.rname').textContent + ':' + f.querySelector('.rqty').textContent + (f.classList.contains('stk-cero') ? ':cero' : '') + (/Sin stock/.test(f.textContent) ? ':marca' : ''));
      const res = {};
      renderStock(); res.todos = filas();
      const cf = document.getElementById('ceroFilter');
      cf.value = 'con'; cf.dispatchEvent(new Event('change')); res.con = filas();
      cf.value = 'sin'; cf.dispatchEvent(new Event('change')); res.sin = filas();
      cf.value = ''; cf.dispatchEvent(new Event('change'));
      filterDep = 'dep_a'; renderStock(); res.soler = filas();
      filterDep = 'dep_b'; renderStock(); res.local = filas();
      filterDep = ''; renderStock();
      return res;
    });
    assert.deepEqual(r.todos, ['Zapatilla Dos:2', 'Zapatilla Tres:0:cero:marca', 'Zapatilla Uno:3']);
    assert.deepEqual(r.con, ['Zapatilla Dos:2', 'Zapatilla Uno:3']);
    assert.deepEqual(r.sin, ['Zapatilla Tres:0:cero:marca']);
    assert.deepEqual(r.soler, ['Zapatilla Uno:3'], 'en Soler la Tres nunca estuvo: no aparece en 0');
    assert.deepEqual(r.local, ['Zapatilla Dos:2', 'Zapatilla Tres:0:cero:marca']);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
