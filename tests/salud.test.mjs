import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { abrirApp } from './harness.mjs';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');

test('Salud: evalúa controles y agrupa errores repetidos', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'salud.js') });
    const r = await page.evaluate(() => {
      const ahora = Date.parse('2026-12-02T12:00:00Z');
      const hace = h => new Date(ahora - h * 36e5).toISOString();
      const bien = Salud._test.evaluar({
        catMeta: { upd: hace(5), count: 97989 }, stock: { dep_a: { upd: hace(1) } }, bkMeta: { slots: [{ upd: hace(48) }] },
        backups: { upd: hace(10), docs: 1000 }, meli: { upd: hace(100) }, perfiles: [{ pushTokens: ['t'] }], errores: [], llamadas: 'activa'
      }, ahora);
      const mal = Salud._test.evaluar({
        catMeta: { upd: hace(24 * 9), count: 5 }, stock: {}, bkMeta: null, backups: null, meli: null, perfiles: [], llamadas: 'error: permission-denied',
        errores: Array.from({ length: 7 }, (_, i) => ({ tipo: 'js', mensaje: 'x is not defined', fecha: hace(i + 1), build: '1', usuario: 'a@b' })).concat([{ tipo: 'promesa', mensaje: 'otra', fecha: hace(2) }])
      }, ahora);
      const est = res => Object.fromEntries(res.controles.map(c => [c.nombre, c.estado]));
      return { bien: est(bien), mal: est(mal), agrup: mal.errores.map(e => [e.tipo, e.veces]) };
    });
    assert.ok(Object.values(r.bien).every(e => e === 'ok'), JSON.stringify(r.bien));
    assert.equal(r.mal['Catálogo en la nube'], 'error');
    assert.equal(r.mal['Backup completo diario'], 'aviso');
    assert.equal(r.mal['Errores de las últimas 24 h'], 'error');
    assert.equal(r.mal['Llamadas en este aparato'], 'aviso');
    assert.deepEqual(r.agrup.sort(), [['js', 7], ['promesa', 1]]);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
