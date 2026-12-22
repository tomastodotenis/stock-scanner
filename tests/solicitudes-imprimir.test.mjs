import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp } from './harness.mjs';

test('Solicitudes: se imprimen como lista para juntar (ordenada por sector, con lo que hay)', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(() => {
      depositos = { loc: { nombre: 'Local' }, sol: { nombre: 'Soler' } };
      depActivo = 'sol';
      catalog = { K1: { sku: 'SKU-1', canonical: 'K1' }, K2: { sku: 'SKU-2', canonical: 'K2' }, K3: { sku: 'SKU-3', canonical: 'K3' } };
      stockDB = { sol: { K1: 4, K2: 1 } };
      sectoresDB = { sol: { s1: { id: 's1', nombre: '2H-PB-M1A-E2' }, s2: { id: 's2', nombre: '1H-PA-M1A-E1' } } };
      sectorMapDB = { sol: { K1: 's1', K2: 's2' } };
      solDB = {
        a: { id: 'a', depPide: 'loc', depProvee: 'sol', estado: 'pendiente', creadoEn: '2026-12-22T10:00:00Z', creadoPor: 'Vero', nota: 'Para el finde',
          items: [{ key: 'K1', nombre: 'Zapa <Uno>', talle: '9', pedido: 2 }, { key: 'K2', nombre: 'Zapa Dos', talle: '10', pedido: 1 }, { key: 'K3', nombre: 'Zapa Tres', talle: '8', pedido: 3 }] },
        b: { id: 'b', depPide: 'loc', depProvee: 'sol', estado: 'enviada', creadoEn: '2026-12-20T10:00:00Z', items: [{ key: 'K1', nombre: 'Vieja', talle: '7', pedido: 1, aprobado: 1 }] },
      };
      let html = ''; window.open = () => ({ document: { write: h => { html += h; }, close() {} }, focus() {}, print() {} });
      solAbrir('a'); solImprimirUna();
      const una = html; html = '';
      solImprimirPendientes();
      const doc = new DOMParser().parseFromString(una, 'text/html');
      const filas = [...doc.querySelectorAll('tbody tr')].map(tr => [...tr.children].map(td => td.textContent.trim()));
      return { filas, nota: /Para el finde/.test(una), escapa: /Zapa &lt;Uno&gt;/.test(una), pendientes: (html.match(/<section>/g) || []).length, boton: !!document.querySelector('#solDetalleView [onclick="solImprimirUna()"]') };
    });
    assert.deepEqual(r.filas, [
      ['☐', '1H-PA-M1A-E1', 'Zapa Dos', '10', 'SKU-2', '1', '1', ''],
      ['☐', '2H-PB-M1A-E2', 'Zapa <Uno>', '9', 'SKU-1', '2', '4', ''],
      ['☐', '—', 'Zapa Tres', '8', 'SKU-3', '3', '0', ''],
    ]);
    assert.ok(r.nota && r.escapa && r.boton);
    assert.equal(r.pendientes, 1, 'en "Imprimir pendientes" va solo la que sigue activa');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
