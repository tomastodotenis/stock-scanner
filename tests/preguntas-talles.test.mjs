import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp } from './harness.mjs';

test('Preguntas: muestra todos los talles del modelo con lo que hay a la venta en MeLi', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(async () => {
      catalog = {};
      [['M8', 'S8', 'B8'], ['M9', 'S9', 'B9'], ['M10', 'S10', 'B10'], ['M11', 'S11', 'B11']].forEach(([t, sku, bc]) => {
        const e = { name: 'Sueco Hey Dude Wally', talle: t, sku, barcode: bc, canonical: bc }; catalog[bc] = e; catalog[sku] = e; });
      depositos = { d1: { nombre: 'Soler' } }; stockDB = { d1: { B9: 2 } };
      const pedidos = [];
      window.fetch = async (u) => { pedidos.push(String(u)); return new Response(JSON.stringify({ fotos: {
        S8: { disponible: 0 }, S9: { disponible: 0 }, S10: { disponible: 3 }, S11: { sinPublicacion: true } } })); };
      pregData = [{ id: 1, sku: 'S10', texto: '25cms', titulo: 'Sueco', fecha: new Date().toISOString(), item_id: 'MLA1', from_id: 5 }];
      pregRender();
      const antes = document.getElementById('pregList').textContent.replace(/\s+/g, ' ');
      await new Promise(res => setTimeout(res, 200));
      const chips = [...document.querySelectorAll('#pregList [title]')].filter(e => /MeLi/.test(e.title)).map(e => ({ t: e.textContent.trim(), tachado: e.style.textDecoration.includes('line-through') }));
      const n = pedidos.length; pregRender(); await new Promise(res => setTimeout(res, 100));
      return { antes, chips, pedidos: n, otraVez: pedidos.length - n };
    });
    assert.match(r.antes, /Talles del modelo:/);
    assert.deepEqual(r.chips, [
      { t: 'M8', tachado: true },        // publicado pero sin unidades
      { t: 'M9', tachado: true },        // en la app hay 2, pero en MeLi 0: manda MeLi
      { t: 'M10 (3)', tachado: false },  // el de la pregunta
      { t: 'M11', tachado: true },       // sin publicación y sin stock en la app
    ]);
    assert.equal(r.pedidos, 1); assert.equal(r.otraVez, 0, 'no se vuelve a pedir en cada dibujo');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
