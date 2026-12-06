import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp } from './harness.mjs';

test('Stock: sin selectores de depósito/sector, cada producto muestra su sector (en cada depósito) y escanear un sector filtra con "Quitar"', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(() => {
      const out = { sinSelectores: !document.getElementById('depFilter') && !document.getElementById('secFilter') };
      depositos = { d1: { id: 'd1', nombre: 'Soler' }, d2: { id: 'd2', nombre: 'Salón' } };
      depActivo = 'd1';
      sectoresDB = { d1: { s1: { id: 's1', nombre: 'A1-01', codigo: 'SEC-A101' }, s2: { id: 's2', nombre: 'B2-03', codigo: 'SEC-B203' } }, d2: { s9: { id: 's9', nombre: 'VIDRIERA', codigo: 'SEC-VID' } } };
      catalog = {
        K1: { name: 'Zapatilla Saucony Triumph 23 Hombre', sku: 'SAU42', talle: '42', canonical: 'K1' },
        K2: { name: 'Zapatilla Asics Novablast Mujer', sku: 'ASI38', talle: '38', canonical: 'K2' },
        K3: { name: 'Remera Puma Kids', sku: 'PUM', talle: 'M', canonical: 'K3' },
      };
      stockDB = { d1: { K1: 2, K2: 1 }, d2: { K1: 1, K3: 4 } };
      sectorMapDB = { d1: { K1: 's1', K2: 's2' }, d2: { K1: 's9', K3: 's9' } };
      switchTab('stock');
      const filas = () => [...document.querySelectorAll('#stockList .stbl-row')].map(x => ({ n: x.querySelector('.rname').textContent, sec: x.querySelector('.rsec').textContent.trim(), det: x.querySelector('.rsku').textContent }));
      const chip = () => { const c = document.getElementById('pasChip'); return c.style.display === 'none' ? null : document.getElementById('pasChipTxt').textContent; };
      renderStock();
      out.todos = filas(); out.chip0 = chip();
      document.getElementById('searchInput').value = 'puma'; document.getElementById('searchInput').dispatchEvent(new Event('input'));
      out.buscar = filas();
      document.getElementById('searchInput').value = ''; document.getElementById('searchInput').dispatchEvent(new Event('input'));
      stockScanSector('SEC-B203');
      out.sector = { filas: filas().map(f => f.n), chip: chip() };
      document.querySelector('#pasChip button').click();
      out.quitado = { filas: filas().length, chip: chip() };
      stockScanSector('SEC-VID');
      out.otroDep = { filas: filas().map(f => f.n).sort(), chip: chip() };
      pasLimpiar(true);
      verSector('s1'); out.ver = { filas: filas().map(f => f.n), chip: chip() };
      return out;
    });
    assert.ok(r.sinSelectores);
    const k1 = r.todos.find(f => /Saucony/.test(f.n)), k3 = r.todos.find(f => /Puma/.test(f.n));
    assert.match(k1.sec, /^A1-01/, 'sector en el depósito activo');
    assert.match(k1.det, /Soler: 2 · 📍A1-01/); assert.match(k1.det, /Salón: 1 · 📍VIDRIERA/);
    assert.match(k3.sec, /^VIDRIERA/, 'si no está en el depósito activo, muestra el sector donde sí está');
    assert.equal(r.chip0, null);
    assert.equal(r.buscar.length, 1); assert.match(r.buscar[0].sec, /VIDRIERA/);
    assert.deepEqual(r.sector.filas, ['Zapatilla Asics Novablast Mujer']); assert.match(r.sector.chip, /Sector B2-03 · Soler/);
    assert.deepEqual(r.quitado, { filas: 3, chip: null });
    assert.deepEqual(r.otroDep.filas, ['Remera Puma Kids', 'Zapatilla Saucony Triumph 23 Hombre']); assert.match(r.otroDep.chip, /VIDRIERA · Salón/);
    assert.deepEqual(r.ver.filas, ['Zapatilla Saucony Triumph 23 Hombre']); assert.match(r.ver.chip, /A1-01/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
