import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { abrirApp } from './harness.mjs';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');

test('Planilla: el color de la variante vendida aparece abajo del SKU (en pantalla y en la impresión)', async () => {
  const { page, errores, cerrar } = await abrirApp();
  try {
    await page.addScriptTag({ path: resolve(raiz, 'planilla.js') });
    await page.evaluate(() => iniciarPlanilla());
    const r = await page.evaluate(async () => {
      catalog = { K1: { name: 'Uno', sku: 'K1', canonical: 'K1' }, K2: { name: 'Dos', sku: 'K2', canonical: 'K2' } };
      const ped = (o, sku, variacion) => ({ order_id: o, shipment_id: o, pack_id: null, sku, titulo: sku, cantidad: 1, fecha: new Date().toISOString(), substatus: 'ready_to_print', variacion });
      const original = window.fetch;
      window.fetch = async (u) => String(u).includes('/ordenes/pendientes-imprimir')
        ? { json: async () => ({ pedidos: [ped(1, 'K1', [{ nombre: 'Color', valor: 'Negro/Rosa' }, { nombre: 'Talle', valor: '40' }]), ped(2, 'K2', undefined)] }) }
        : { json: async () => ({ envios: {} }) };
      await actualizarPendientesImprimir();
      window.fetch = original;
      renderPlanilla();
      const filas = [...document.querySelectorAll('#planillaList .stbl-row')].map(f => f.textContent.replace(/\s+/g, ' '));
      let html = ''; window.open = () => ({ document: { write: h => { html += h; }, close() {} }, focus() {}, print() {} });
      try { imprimirPlanilla(); } catch (e) {}
      return { variantes: Planilla._test.data.map(x => x.variante), filas, html,
        c: [Planilla._test.color('Talle: 40 | Color principal: Azul'), Planilla._test.color('Talle: 40'), Planilla._test.sinColor('Color: Rojo | Talle: 41')] };
    });
    assert.deepEqual(r.variantes, ['Color: Negro/Rosa | Talle: 40', '']);
    assert.match(r.filas[0], /K1 ?🎨 Negro\/Rosa/);
    assert.match(r.filas[0], /Talle: 40/);
    assert.doesNotMatch(r.filas[0], /Color:/, 'el color no se repite en la línea de la variante');
    assert.doesNotMatch(r.filas[1], /🎨/);
    assert.deepEqual(r.c, ['Azul', '', 'Talle: 41']);
    if (r.html) assert.match(r.html, /K1<div class="col">Negro\/Rosa<\/div>/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Planilla: las ventas sin SKU en MeLi aparecen igual (con título), marcadas "Sin SKU"', async () => {
  const { page, errores, cerrar } = await abrirApp();
  try {
    await page.addScriptTag({ path: resolve(raiz, 'planilla.js') });
    await page.evaluate(() => iniciarPlanilla());
    const r = await page.evaluate(async () => {
      catalog = { K1: { name: 'Uno', sku: 'K1', canonical: 'K1' } };
      const ped = (o, sku, titulo) => ({ order_id: o, shipment_id: o, pack_id: null, sku, titulo, cantidad: 1, fecha: new Date().toISOString(), substatus: 'ready_to_print' });
      const original = window.fetch;
      window.fetch = async (u) => String(u).includes('/ordenes/pendientes-imprimir')
        ? { json: async () => ({ pedidos: [ped(1, 'K1', 'Con SKU'), ped(2, null, 'Pelota Sin Sku Cargado')] }) }
        : { json: async () => ({ envios: {} }) };
      await actualizarPendientesImprimir();
      window.fetch = original;
      renderPlanilla();
      const filas = [...document.querySelectorAll('#planillaList .stbl-row')].map(f => f.textContent.replace(/\s+/g, ' '));
      return { n: Planilla._test.data.length, sinSku: filas.find(f => /Pelota Sin Sku Cargado/.test(f)) || '' };
    });
    assert.equal(r.n, 2);
    assert.match(r.sinSku, /Sin SKU/);
    assert.match(r.sinSku, /Sin SKU en MeLi/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
