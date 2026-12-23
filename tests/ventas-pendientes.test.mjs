import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { abrirApp } from './harness.mjs';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');

test('Cargar stock de algo que MeLi ya vendió sin descontar: avisa y deja descontarlo', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'ventas-pendientes.js') });
    const r = await page.evaluate(async () => {
      const ahora = new Date().toISOString(), ayer = new Date(Date.now() - 864e5).toISOString();
      const base = {
        '2000016502334969': { orderId: '2000016502334969', fecha: ayer, aplicado: true, depId: 'dep_a', items: [{ sku: 'HKA1162011FDNV11M', qty: 1, estado: 'sin_stock_en_app' }] },
        '1111': { orderId: '1111', fecha: ayer, aplicado: true, depId: 'dep_a', items: [{ sku: 'HKA1162011FDNV11M', qty: 1, estado: 'ok' }] },        // esta sí se descontó
        '2222': { orderId: '2222', fecha: ayer, aplicado: true, depId: 'dep_a', revertida: true, items: [{ sku: 'HKA1162011FDNV11M', qty: 1, estado: 'sin_stock_en_app' }] }, // cancelada
        '3333': { orderId: '3333', fecha: ayer, aplicado: true, depId: 'dep_a', items: [{ sku: 'OTRO9', qty: 1, estado: 'sin_stock_en_app' }] },
      };
      const escrito = {};
      const snap = docs => ({ docs: docs.map(([id, d]) => ({ id, data: () => d })) });
      const fb = { db: {}, collection: (d, c) => c, where: () => 0, query: c => c, doc: (db, c, id) => id,
        getDocs: async () => snap(Object.entries(base)), onSnapshot: () => () => {},
        getDoc: async id => ({ id, exists: () => !!base[id], data: () => ({ ...base[id], ...(escrito[id] || {}) }) }),
        setDoc: async (id, d) => { escrito[id] = { ...(escrito[id] || {}), ...d }; base[id] = { ...base[id], ...d }; } };
      localStorage.removeItem('ss_vpend1');
      const descuentos = []; let stock = 1;
      VentasPend.iniciar({ fb: () => fb, nombreYo: () => 'Tomi', toast: () => {}, esc: s => String(s), catalog: () => ({ HKA1162011FDNV11M: { sku: 'HKA1162011FDNV11M', canonical: '198605841064' } }),
        beep: () => {}, stockEn: () => stock, descontar: (k, e, d, n, l) => { descuentos.push([k, d, n, l.map(v => v.orden).join()]); stock -= n; } });
      await VentasPend._test.cargando();
      const caja = document.createElement('div'); document.body.appendChild(caja);
      const entry = { sku: 'HKA1162011FDNV11M', name: 'Bondi', canonical: '198605841064' };
      await VentasPend.revisar(entry, '198605841064', 'dep_a', caja);
      const aviso = caja.textContent.replace(/\s+/g, ' ');
      // en el Local no avisa (las ventas de MeLi salen de Soler)
      const caja2 = document.createElement('div'); await VentasPend.revisar(entry, '198605841064', 'dep_b', caja2);
      caja.querySelector('[data-vp="descontar"]').click();
      await new Promise(r => setTimeout(r, 50));
      const despues = caja.textContent.replace(/\s+/g, ' ');
      // otra entrada del mismo producto: ya no avisa
      const caja3 = document.createElement('div'); await VentasPend.revisar(entry, '198605841064', 'dep_a', caja3);
      return { aviso, local: caja2.textContent, descuentos, despues, otraVez: caja3.textContent, marcado: escrito['2000016502334969'] && escrito['2000016502334969'].resueltos.HKA1162011FDNV11M.accion };
    });
    assert.match(r.aviso, /Ojo: hay 1 venta de MeLi de este producto que no se descontó/);
    assert.match(r.aviso, /orden 2000016502334969/);
    assert.doesNotMatch(r.aviso, /1111|2222|3333/, 'ni las descontadas, ni las canceladas, ni otros productos');
    assert.equal(r.local, '');
    assert.deepEqual(r.descuentos, [['198605841064', 'dep_a', 1, '2000016502334969']]);
    assert.match(r.despues, /Ventas descontadas del stock/);
    assert.equal(r.otraVez, '');
    assert.equal(r.marcado, 'descontada');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
