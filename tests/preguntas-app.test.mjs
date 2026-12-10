import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp } from './harness.mjs';

test('Ventas MeLi › Preguntas (para todos): se ven las sin responder con sugerencia y se responden desde la app', async () => {
  const { page, errores, cerrar } = await abrirApp();
  try {
    const r = await page.evaluate(async () => {
      const llamadas = [];
      window.fetch = async (u, opts) => {
        u = String(u); llamadas.push([u.replace(/^.*workers\.dev/, ''), opts && opts.method || 'GET', opts && opts.headers && opts.headers.authorization, opts && opts.body]);
        if (u.includes('/preguntas/app/anteriores')) return { json: async () => ({ ok: true, anteriores: [{ id: 5, fecha: '2026-11-01T10:00:00Z', texto: 'Hay talle 42?', respuesta: 'Si, hay.', titulo: 'Zapatilla Uno', item_id: 'MLA1' }] }) };
        if (u.includes('/preguntas/app/eliminar')) return { json: async () => ({ ok: true }) };
        if (u.includes('/preguntas/app/responder')) return { json: async () => ({ ok: true }) };
        if (u.includes('/preguntas/app')) return { ok: true, json: async () => ({ preguntas: [
          { id: 11, fecha: new Date(Date.now() - 5 * 60000).toISOString(), item_id: 'MLA1', from_id: 777, titulo: 'Zapatilla Uno', sku: 'K1', foto: '', link: '', texto: 'Son originales?', sugerencia: 'Hola! Todos nuestros productos son 100% originales.', categoria: 'originalidad', motivo: '', tallesConStock: [40, 41] },
          { id: 12, fecha: new Date(Date.now() - 3 * 3600000).toISOString(), item_id: 'MLA2', titulo: 'Remera Dos', sku: 'K2', texto: 'Tienen en azul?', sugerencia: '', categoria: 'manual', motivo: 'tema: color', tallesConStock: [] },
        ] }) };
        return { ok: true, json: async () => ({}) };
      };
      currentUser = { getIdToken: async () => 'TOKEN' };
      window.confirm = () => true;
      isAdmin = false;
      const sinAdmin = getComputedStyle(document.getElementById('stabPreg')).display;
      switchTab('planilla');
      vmSub('preguntas');
      await new Promise(r => setTimeout(r, 200));
      const tarjetas = () => [...document.querySelectorAll('#pregList [data-preg]')];
      const antes = tarjetas().map(t => [t.dataset.preg, t.querySelector('textarea').value, t.textContent.includes('Respuesta sugerida'), t.textContent.includes('Sin sugerencia')]);
      const rotulo = document.getElementById('stabPreg').textContent;
      const visibles = { preg: getComputedStyle(document.getElementById('sub-preguntas')).display, ventas: getComputedStyle(document.getElementById('sub-ventas')).display };
      await pregVerAnteriores(11);
      const ant = document.querySelector('[data-preg="11"]').textContent;
      // se edita la respuesta de la 12 y se responde la 11
      const ta = document.querySelector('[data-preg="12"] textarea'); ta.value = 'Hola, sí tenemos en azul.'; ta.dispatchEvent(new Event('input'));
      const sel = document.querySelector('[data-preg="12"] select'); sel.value = '2'; sel.dispatchEvent(new Event('change'));
      const conPlantilla = document.querySelector('[data-preg="12"] textarea').value;
      const ta2 = document.querySelector('[data-preg="12"] textarea'); ta2.value = 'Hola, sí tenemos en azul.'; ta2.dispatchEvent(new Event('input'));
      await pregResponder(11);
      const despues = tarjetas().map(t => t.dataset.preg);
      const borrador = document.querySelector('[data-preg="12"] textarea').value;
      const envio = llamadas.find(c => c[0].includes('/responder'));
      const rotulo2 = document.getElementById('stabPreg').textContent;
      const antesElim = tarjetas().length;
      await pregEliminar(12);
      const trasElim = tarjetas().length;
      const elimCall = llamadas.find(c => c[0].includes('/eliminar'));
      return { ant, antesElim, trasElim, elimCall, conPlantilla, sinAdmin, antes, rotulo, visibles, despues, borrador, envio, rotulo2, auth: llamadas[0][2] };
    });
    assert.notEqual(r.sinAdmin, 'none', 'se ve sin ser administrador');
    assert.deepEqual(r.antes, [['11', 'Hola! Todos nuestros productos son 100% originales.', true, false], ['12', '', false, true]]);
    assert.match(r.conPlantilla, /original/);
    assert.equal(r.rotulo, '❓ Preguntas (2)');
    assert.deepEqual(r.visibles, { preg: 'block', ventas: 'none' });
    assert.deepEqual(r.despues, ['12']);
    assert.equal(r.borrador, 'Hola, sí tenemos en azul.', 'el borrador escrito se conserva');
    assert.equal(r.envio[1], 'POST');
    assert.equal(r.envio[2], 'Bearer TOKEN');
    assert.deepEqual(JSON.parse(r.envio[3]), { question_id: 11, text: 'Hola! Todos nuestros productos son 100% originales.' });
    assert.match(r.ant, /Hay talle 42\?/);
    assert.match(r.ant, /Si, hay\./);
    assert.equal(r.antesElim, 1);
    assert.equal(r.trasElim, 0);
    assert.deepEqual(JSON.parse(r.elimCall[3]), { question_id: 12 });
    assert.equal(r.rotulo2, '❓ Preguntas (1)');
    assert.equal(r.auth, 'Bearer TOKEN');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
