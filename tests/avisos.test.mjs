import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { abrirApp } from './harness.mjs';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');

test('Avisos: el selector de sonido se llena, el globito pone el número en el título y el tono se recuerda', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'avisos.js') });
    const r = await page.evaluate(() => {
      document.title = 'Stock Scanner';
      Avisos.badge(3);
      const t3 = document.title;
      Avisos.badge(0);
      const t0 = document.title;
      msgElegirTono('gota');
      const guardado = localStorage.getItem('ss_msgTono');
      const sel = document.getElementById('msgTonoSel');
      return { t3, t0, guardado, opciones: sel ? sel.options.length : -1, actual: Avisos._test.tonoActual(), globales: ['msgPedirPermiso', 'msgDiagnostico', 'msgReactivarAvisos', 'msgProbarAviso', 'msgProbarTono'].map(n => typeof window[n]) };
    });
    assert.equal(r.t3, '(3) Stock Scanner');
    assert.equal(r.t0, 'Stock Scanner');
    assert.equal(r.guardado, 'gota');
    assert.equal(r.actual, 'gota');
    assert.ok(r.opciones >= 4, 'el selector tiene los 4 sonidos');
    assert.deepEqual(r.globales, ['function', 'function', 'function', 'function', 'function']);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Avisos: sin permiso de notificaciones el registro devuelve falso y no rompe', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'avisos.js') });
    const r = await page.evaluate(async () => ({ push: await Avisos.registrarPush(), quitar: await Avisos.quitarPushToken() }));
    assert.equal(r.push, false);
    assert.equal(r.quitar, undefined);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
