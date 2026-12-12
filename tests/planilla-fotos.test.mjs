import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { abrirApp } from './harness.mjs';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');

test('Planilla: muestra la foto de la variante vendida, la agranda al tocarla y la guarda en la fila', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'planilla.js') });
    await page.evaluate(() => iniciarPlanilla());
    const r = await page.evaluate(async () => {
      const pedidos = [];
      window.fetch = async u => {
        pedidos.push(String(u));
        return new Response(JSON.stringify({ fotos: {
          MLA1: { foto: 'https://f/item1-I.jpg', grande: 'https://f/item1-O.jpg', variantes: { 11: { foto: 'https://f/var11-I.jpg', grande: 'https://f/var11-O.jpg' } } },
          MLA2: { foto: '', grande: '', variantes: {} },
        } }));
      };
      let guardados = 0;
      Planilla._test.guardarCon(async () => { guardados++; });
      const base = { unidades: 1, deposito: 'Soler', sector: 'S1', sinUbicar: false, depIds: ['d'], checked: false };
      Planilla._test.data = [
        { ...base, id: 'a', sku: 'A41', titulo: 'Zapatilla A', itemId: 'MLA1', variationId: '11' },
        { ...base, id: 'b', sku: 'A42', titulo: 'Zapatilla A', itemId: 'MLA1', variationId: '99' },
        { ...base, id: 'c', sku: 'C', titulo: 'Sin foto en MeLi', itemId: 'MLA2' },
        { ...base, id: 'd', sku: 'D', titulo: 'Desde Excel' },
        { ...base, id: 'e', sku: 'E', titulo: 'MeLi falló', itemId: 'MLA3' },
        { ...base, id: 'f', sku: 'F', titulo: 'Vacía de antes (error viejo)', itemId: 'MLA1', foto: '' },
      ];
      await Planilla._test.cargarFotos();
      const filas = Planilla._test.data.map(x => [x.id, x.foto, x.fotoGrande, !!x.fotoSin]);
      renderPlanilla();
      const imgs = [...document.querySelectorAll('#planillaList img.pl-foto')].map(i => i.getAttribute('src'));
      const vacias = document.querySelectorAll('#planillaList .pl-foto-vacia').length;
      document.querySelector('#planillaList img.pl-foto').click();
      const ov = [...document.body.children].find(e => e.style && e.style.position === 'fixed' && e.querySelector('img'));
      const grande = ov && ov.querySelector('img').getAttribute('src');
      const texto = ov && ov.textContent;
      ov && ov.click();
      const cerrado = ![...document.body.children].includes(ov);
      // Una segunda carga no vuelve a pedir nada (ya quedaron guardadas en la fila)
      const antes = pedidos.length; await Planilla._test.cargarFotos();
      // Si la miniatura no carga, prueba con la grande y después deja la cajita
      const img = document.querySelector('#planillaList img.pl-foto');
      planillaFotoError(img, 'a'); const reintento = img.getAttribute('src');
      planillaFotoError(img, 'a'); const quedoCaja = !document.body.contains(img);
      return { pedidos, filas, imgs, vacias, grande, texto, cerrado, repetidos: pedidos.length - antes, guardados, reintento, quedoCaja };
    });
    assert.equal(r.pedidos.length - r.repetidos, 1, 'una sola consulta para todas las publicaciones');
    assert.match(r.pedidos[0], /\/items\/fotos\?ids=MLA1,MLA2,MLA3$/);
    assert.deepEqual(r.filas, [
      ['a', 'https://f/var11-I.jpg', 'https://f/var11-O.jpg', false],
      ['b', 'https://f/item1-I.jpg', 'https://f/item1-O.jpg', false],
      ['c', '', '', true],
      ['d', undefined, undefined, false],
      ['e', undefined, undefined, false],
      ['f', 'https://f/item1-I.jpg', 'https://f/item1-O.jpg', false],
    ], 'usa la foto de la variante; si no, la de la publicación; si MeLi falló, queda para reintentar');
    assert.deepEqual(r.imgs, ['https://f/var11-I.jpg', 'https://f/item1-I.jpg', 'https://f/item1-I.jpg']);
    assert.equal(r.vacias, 3);
    assert.equal(r.grande, 'https://f/var11-O.jpg');
    assert.match(r.texto, /Zapatilla A · A41 · S1/);
    assert.equal(r.cerrado, true);
    assert.equal(r.repetidos, 1, 'solo vuelve a pedir la que MeLi no devolvió');
    assert.match(r.pedidos[1], /ids=MLA3$/);
    assert.equal(r.guardados, 1, 'se guarda para los demás aparatos');
    assert.equal(r.reintento, 'https://f/var11-O.jpg');
    assert.equal(r.quedoCaja, true);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
