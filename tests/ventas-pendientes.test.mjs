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

test('Ventas sin descontar: el aviso queda como nota al seguir escaneando, y se resuelve después sin descontar de más', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'ventas-pendientes.js') });
    const r = await page.evaluate(async () => {
      const ayer = new Date(Date.now() - 864e5).toISOString();
      const base = {
        A1: { orderId: 'A1', fecha: ayer, aplicado: true, depId: 'dep_a', items: [{ sku: 'SKU-A', qty: 1, estado: 'sin_stock_en_app' }] },
        A2: { orderId: 'A2', fecha: ayer, aplicado: true, depId: 'dep_a', items: [{ sku: 'SKU-A', qty: 1, estado: 'sin_stock_en_app' }] },
        B1: { orderId: 'B1', fecha: ayer, aplicado: true, depId: 'dep_a', items: [{ sku: 'SKU-B', qty: 2, estado: 'sin_stock_en_app' }] },
        C1: { orderId: 'C1', fecha: ayer, aplicado: true, depId: 'dep_a', items: [{ sku: 'SKU-C', qty: 1, estado: 'sin_stock_en_app' }] },
      };
      const snap = docs => ({ docs: docs.map(([id, d]) => ({ id, data: () => d })) });
      const fb = { db: {}, collection: (d, c) => c, where: () => 0, query: c => c, doc: (db, c, id) => id,
        getDocs: async () => snap(Object.entries(base)), onSnapshot: () => () => {},
        getDoc: async id => ({ id, exists: () => !!base[id], data: () => base[id] }),
        setDoc: async (id, d) => { const b = base[id] || {}; base[id] = { ...b, ...d, resueltos: { ...(b.resueltos || {}), ...(d.resueltos || {}) } }; } };
      localStorage.removeItem('ss_vpend1'); localStorage.removeItem('ss_vpend_notas1');
      document.body.insertAdjacentHTML('beforeend', '<div id="vpNotasCard" style="display:none"><div id="vpNotasTit"></div><div id="vpNotas"></div></div>');
      const stock = { A: 5, B: 1, C: 3 }, descuentos = [];
      const cat = { 'SKU-A': { sku: 'SKU-A', canonical: 'A' }, 'SKU-B': { sku: 'SKU-B', canonical: 'B' }, 'SKU-C': { sku: 'SKU-C', canonical: 'C' } };
      VentasPend.iniciar({ fb: () => fb, nombreYo: () => 'Tomi', toast: () => {}, esc: s => String(s), catalog: () => cat, beep: () => {},
        stockEn: (d, k) => stock[k] || 0, descontar: (k, e, d, n) => { descuentos.push([k, n]); stock[k] -= n; } });
      await VentasPend._test.cargando();
      const caja = document.createElement('div'); document.body.appendChild(caja);
      // se escanean A, B y C seguido: el aviso del escaneo se borra con el siguiente, pero quedan las 3 notas
      for (const k of ['A', 'B', 'C']) { caja.innerHTML = ''; await VentasPend.revisar({ sku: 'SKU-' + k, name: 'Zapa ' + k, canonical: k }, k, 'dep_a', caja); }
      // A otra vez: no se duplica la nota
      caja.innerHTML = ''; await VentasPend.revisar({ sku: 'SKU-A', name: 'Zapa A', canonical: 'A' }, 'A', 'dep_a', caja);
      const card = document.getElementById('vpNotasCard');
      const res = { visible: card.style.display, titulo: document.getElementById('vpNotasTit').textContent, filas: document.querySelectorAll('#vpNotas .vpn-fila').length, notasA: VentasPend._test.notas.find(n => n.key === 'A').lista.length };
      // persiste en el aparato (por si se recarga la app)
      res.guardadas = JSON.parse(localStorage.getItem('ss_vpend_notas1')).length;
      const clic = async (k, acc) => { const i = VentasPend._test.notas.findIndex(n => n.key === k); document.querySelector(`#vpNotas .vpn-fila[data-i="${i}"] [data-vpn="${acc}"]`).click(); await new Promise(r => setTimeout(r, 30)); };
      // A: descontar → resta 2 una sola vez, aunque se toque dos veces seguidas
      const i = VentasPend._test.notas.findIndex(n => n.key === 'A');
      const btn = document.querySelector(`#vpNotas .vpn-fila[data-i="${i}"] [data-vpn="descontar"]`); btn.click(); btn.click();
      await new Promise(r => setTimeout(r, 30));
      // B: solo había 1 cargado → descuenta 1, no queda negativo
      await clic('B', 'descontar');
      // C: lo resolvieron desde otro aparato → no se toca el stock
      base.C1.resueltos = { 'SKU-C': { accion: 'ignorada', por: 'Vero' } };
      await clic('C', 'descontar');
      res.descuentos = descuentos; res.stock = stock;
      res.quedan = VentasPend._test.notas.length; res.visibleFin = card.style.display;
      res.marcadas = ['A1', 'A2', 'B1'].map(o => base[o].resueltos && Object.values(base[o].resueltos)[0].accion);
      // vuelven a escanear A: ya no avisa
      caja.innerHTML = ''; await VentasPend.revisar({ sku: 'SKU-A', name: 'Zapa A', canonical: 'A' }, 'A', 'dep_a', caja);
      res.avisoA = caja.textContent;
      return res;
    });
    assert.equal(r.visible, '');
    assert.match(r.titulo, /para revisar \(5\)/);
    assert.equal(r.filas, 3);
    assert.equal(r.notasA, 2, 'la nota de A no se duplica');
    assert.equal(r.guardadas, 3);
    assert.deepEqual(r.descuentos, [['A', 2], ['B', 1]], 'A una sola vez; B no pasa de lo que había; C no se toca');
    assert.deepEqual(r.stock, { A: 3, B: 0, C: 3 });
    assert.deepEqual(r.marcadas, ['descontada', 'descontada', 'descontada']);
    assert.equal(r.quedan, 0);
    assert.equal(r.visibleFin, 'none');
    assert.equal(r.avisoA, '');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
