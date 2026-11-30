import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { abrirApp } from './harness.mjs';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');
const recuperados = JSON.parse(readFileSync(resolve(raiz, 'catalogo-recuperado.json'), 'utf8'));

test('Catálogo propio: el archivo de recuperados es válido', () => {
  assert.ok(recuperados.length >= 300);
  for (const f of recuperados) { assert.equal(f.length, 4); assert.ok(f[0] && f[1], 'código y nombre'); }
});

test('Catálogo propio: la mezcla solo suma y no pierde ni vacía datos', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(() => {
      const base = {
        A1: { name: 'Zapatilla A', sku: 'SKA1', barcode: 'A1', talle: '10', canonical: 'A1' },
        SKA1: { name: 'Zapatilla A', sku: 'SKA1', barcode: 'A1', talle: '10', canonical: 'A1' },
        B2: { name: 'Zapatilla B', sku: '', barcode: 'B2', talle: '9', canonical: 'B2' },
      };
      // Odoo trae A1 sin SKU, un producto nuevo y no trae B2
      const nuevo = { A1: { name: 'Zapatilla A nueva', sku: '', barcode: 'A1', talle: '10', canonical: 'A1' }, C3: { name: 'C', sku: '', barcode: 'C3', talle: '', canonical: 'C3' } };
      const m = mergeCatalogo(base, nuevo);
      return { keys: Object.keys(m).sort(), skuA: m.A1.sku, nombreA: m.A1.name, b: m.B2.name, base: Object.keys(base).length };
    });
    assert.deepEqual(r.keys, ['A1', 'B2', 'C3', 'SKA1']);
    assert.equal(r.skuA, 'SKA1', 'no pierde el SKU que ya tenía');
    assert.equal(r.nombreA, 'Zapatilla A nueva');
    assert.equal(r.b, 'Zapatilla B', 'lo que Odoo no trae se conserva');
    assert.equal(r.base, 3, 'no modifica el original');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Catálogo propio: la sincronización automática se frena si Odoo trae mucho menos', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(async () => {
      const grande = {};
      for (let i = 0; i < 2000; i++) grande['K' + i] = { name: 'P' + i, sku: '', barcode: 'K' + i, talle: '', canonical: 'K' + i };
      catalog = grande;
      const f = window.fetch;
      window.fetch = async (u) => {
        const url = String(u);
        if (url.includes('/count')) return { json: async () => ({ count: 3 }) };
        if (url.includes('/products')) return { json: async () => ({ results: [{ name: 'Solo', sku: 'S1', barcode: '', talle: '' }] }) };
        return f(u);
      };
      let subidas = 0; const up = uploadCatalogToCloud; uploadCatalogToCloud = async () => { subidas++; return true; };
      await syncCatalogFromOdoo(true);
      window.fetch = f; uploadCatalogToCloud = up;
      return { n: Object.keys(catalog).length, subidas };
    });
    assert.equal(r.n, 2000, 'no se tocó el catálogo');
    assert.equal(r.subidas, 0, 'no se subió nada');
    assert.deepEqual(errores.filter(e => !/Auto-sync/.test(e)), []);
  } finally { await cerrar(); }
});

test('Catálogo propio: cargar recuperados suma los que faltan y no pisa los que ya están', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(async (L) => {
      isAdmin = true;
      const ya = L[0];
      catalog = { [ya[0]]: { name: 'Ya estaba', sku: '', barcode: ya[0], talle: '', canonical: ya[0] } };
      const f = window.fetch; window.fetch = async (u) => String(u).includes('catalogo-recuperado') ? { ok: true, json: async () => L } : f(u);
      const c = window.confirm; window.confirm = () => true;
      let subido = 0; const up = uploadCatalogToCloud; uploadCatalogToCloud = async (n) => { subido = n; return true; };
      await catCargarRecuperados();
      window.fetch = f; window.confirm = c; uploadCatalogToCloud = up;
      const otro = L.find(x => x[3] && x[0] !== ya[0]);
      return { total: Object.keys(catalog).length, yaNombre: catalog[ya[0]].name, otroPorSku: catalog[otro[3]] && catalog[otro[3]].canonical, otroCod: otro[0], subido };
    }, recuperados);
    assert.equal(r.yaNombre, 'Ya estaba');
    assert.equal(r.otroPorSku, r.otroCod, 'se encuentra por SKU y por código');
    assert.ok(r.total > 300);
    assert.equal(r.subido, r.total);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Catálogo propio: lo que aparece en Odoo (búsqueda puntual) se guarda al instante', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(async () => {
      catalog = {};
      const f = window.fetch;
      window.fetch = async (u) => String(u).includes('/barcode/') ? { json: async () => ({ found: true, product: { name: 'Zapatilla Nueva', sku: 'NUE123', barcode: '999', talle: '9' } }) } : f(u);
      const e = await lookupOdoo('999');
      window.fetch = f;
      return { e: e && e.name, sku: catalog['NUE123'] && catalog['NUE123'].canonical, clave: catClaveNuevo('A.B/C[1]') };
    });
    assert.equal(r.e, 'Zapatilla Nueva');
    assert.equal(r.sku, '999');
    assert.equal(r.clave, 'A_B_C_1_');
    assert.deepEqual(errores.filter(e => !/guardado instantáneo|catalogo_nuevos/.test(e)), []);
  } finally { await cerrar(); }
});
