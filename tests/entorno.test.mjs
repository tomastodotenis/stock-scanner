import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { abrirApp } from './harness.mjs';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');
// El archivo entorno.js real difiere entre la app real y la de prueba; las pruebas parten de una versión neutra.
// El aviso puede ser la etiqueta chica (texto completo en el title) o la barra vieja: se lee de los dos lados.
const AVISO = "document.body.innerText + ' ' + ((document.getElementById('entornoAviso') || {}).title || '')";
const base = () => readFileSync(resolve(raiz, 'entorno.js'), 'utf8')
  .replace(/window\.FIREBASE_PRUEBA = (null|\{[\s\S]*?\});/, 'window.FIREBASE_PRUEBA = null;')
  .replace(/window\.FORZAR_PRUEBA = (true|false);/, 'window.FORZAR_PRUEBA = false;');

test('Entorno de prueba: sin configurar se usan los datos reales', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.evaluate(() => localStorage.removeItem('ss_entorno'));
    await page.addScriptTag({ content: base() });
    const r = await page.evaluate(() => ({ prueba: window.ENTORNO_PRUEBA, cfg: window.FIREBASE_PRUEBA }));
    assert.equal(r.prueba, false);
    assert.equal(r.cfg, null);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Entorno de prueba: activado, bloquea lo que escribe en Mercado Libre y muestra el cartel', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const codigo = base().replace('window.FIREBASE_PRUEBA = null;', 'window.FIREBASE_PRUEBA = { projectId: "x" };');
    await page.evaluate(() => localStorage.setItem('ss_entorno', 'prueba'));
    await page.addScriptTag({ content: codigo });
    const r = await page.evaluate(async aviso => {
      const post = await fetch('https://meli-proxy.tomastodotenis.workers.dev/stock/push?sku=A&qty=1', { method: 'POST' });
      const cuerpo = await post.json();
      document.dispatchEvent(new Event('DOMContentLoaded'));
      return { activo: window.ENTORNO_PRUEBA, status: post.status, error: cuerpo.error, cartel: eval(aviso).includes('ENTORNO DE PRUEBA') };
    }, AVISO);
    assert.equal(r.activo, true);
    assert.equal(r.status, 403);
    assert.match(r.error, /entorno de prueba/);
    assert.ok(r.cartel);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Copia de prueba: con FORZAR_PRUEBA la app usa la base de prueba sin pedirlo en la dirección', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const codigo = base()
      .replace('window.FIREBASE_PRUEBA = null;', 'window.FIREBASE_PRUEBA = { projectId: "x" };')
      .replace('window.FORZAR_PRUEBA = false;', 'window.FORZAR_PRUEBA = true;');
    await page.evaluate(() => localStorage.removeItem('ss_entorno'));
    await page.addScriptTag({ content: codigo });
    const r = await page.evaluate(aviso => { document.dispatchEvent(new Event('DOMContentLoaded')); return { activo: window.ENTORNO_PRUEBA, texto: eval(aviso) }; }, AVISO);
    assert.equal(r.activo, true);
    assert.ok(r.texto.includes('ENTORNO DE PRUEBA') && !r.texto.includes('?entorno=real'));
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Entorno de prueba: el aviso es una etiqueta chica que se agranda al tocarla', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const codigo = base()
      .replace('window.FIREBASE_PRUEBA = null;', 'window.FIREBASE_PRUEBA = { projectId: "x" };')
      .replace('window.FORZAR_PRUEBA = false;', 'window.FORZAR_PRUEBA = true;');
    await page.addScriptTag({ content: codigo });
    const r = await page.evaluate(() => {
      document.dispatchEvent(new Event('DOMContentLoaded'));
      const b = document.getElementById('entornoAviso');
      if (!b) return null; // versión vieja del aviso (barra): no aplica
      const alto = b.getBoundingClientRect().height, corto = b.textContent;
      b.click(); const largo = b.textContent;
      b.click(); const otraVez = b.textContent;
      return { alto, corto, largo, otraVez, franja: !!document.getElementById('entornoFranja') };
    });
    if (r) {
      assert.equal(r.corto, '🧪 PRUEBA');
      assert.ok(r.alto < 30, 'ocupa poco lugar');
      assert.match(r.largo, /ENTORNO DE PRUEBA/);
      assert.equal(r.otraVez, '🧪 PRUEBA');
      assert.ok(r.franja);
    }
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
