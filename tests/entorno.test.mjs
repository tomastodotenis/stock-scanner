import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { abrirApp } from './harness.mjs';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');

test('Entorno de prueba: sin configurar se usan los datos reales', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(() => ({ prueba: window.ENTORNO_PRUEBA, cfg: window.FIREBASE_PRUEBA }));
    assert.equal(r.prueba, false);
    assert.equal(r.cfg, null);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Entorno de prueba: activado, bloquea lo que escribe en Mercado Libre y muestra el cartel', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const codigo = readFileSync(resolve(raiz, 'entorno.js'), 'utf8').replace('window.FIREBASE_PRUEBA = null;', 'window.FIREBASE_PRUEBA = { projectId: "x" };');
    await page.evaluate(() => localStorage.setItem('ss_entorno', 'prueba'));
    await page.addScriptTag({ content: codigo });
    const r = await page.evaluate(async () => {
      const post = await fetch('https://meli-proxy.tomastodotenis.workers.dev/stock/push?sku=A&qty=1', { method: 'POST' });
      const cuerpo = await post.json();
      document.dispatchEvent(new Event('DOMContentLoaded'));
      return { activo: window.ENTORNO_PRUEBA, status: post.status, error: cuerpo.error, cartel: document.body.innerText.includes('ENTORNO DE PRUEBA') };
    });
    assert.equal(r.activo, true);
    assert.equal(r.status, 403);
    assert.match(r.error, /entorno de prueba/);
    assert.ok(r.cartel);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
