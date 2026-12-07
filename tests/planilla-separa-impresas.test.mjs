import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { abrirApp } from './harness.mjs';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');

test('Planilla: al actualizar desde MeLi, las de etiqueta impresa salen de la Planilla y pasan a Listas para despachar', async () => {
  const { page, errores, cerrar } = await abrirApp();
  try {
    await page.addScriptTag({ path: resolve(raiz, 'planilla.js') });
    await page.evaluate(() => iniciarPlanilla());
    const r = await page.evaluate(async () => {
      catalog = { K1: { name: 'Uno', sku: 'K1', canonical: 'K1' }, K2: { name: 'Dos', sku: 'K2', canonical: 'K2' }, K3: { name: 'Tres', sku: 'K3', canonical: 'K3' } };
      const ped = (o, sku, sub) => ({ order_id: o, shipment_id: o, pack_id: null, sku, titulo: sku, cantidad: 1, fecha: new Date().toISOString(), substatus: sub });
      const original = window.fetch;
      window.fetch = async (u) => String(u).includes('/ordenes/pendientes-imprimir')
        ? { json: async () => ({ pedidos: [ped(1, 'K1', 'ready_to_print'), ped(2, 'K2', 'printed'), ped(3, 'K3', 'shipped')] }) }
        : { json: async () => ({ envios: {} }) };
      await actualizarPendientesImprimir();
      window.fetch = original;
      return { planilla: Planilla._test.data.map(x => x.sku), listas: Planilla.listas().map(x => x.sku), despachadas: Planilla.despachadas().map(x => x.sku) };
    });
    assert.deepEqual(r, { planilla: ['K1'], listas: ['K2'], despachadas: ['K3'] });
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
