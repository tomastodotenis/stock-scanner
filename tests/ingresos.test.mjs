import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { abrirApp } from './harness.mjs';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');

// Prepara el módulo con un Firebase falso (guarda lo escrito en window.__escrito) y un catálogo/stock de ejemplo.
async function preparar(page) {
  await page.addScriptTag({ path: resolve(raiz, 'ingresos.js') });
  await page.evaluate(() => {
    window.__escrito = {}; window.__borrado = []; window.__abiertas = [];
    const fbFalso = {
      db: {}, doc: (db, col, id) => col + '/' + id, collection: (db, c) => c, query: (...a) => a, orderBy: () => 0, limit: () => 0, where: () => 0,
      getDoc: async ref => ({ exists: () => !!window.__escrito[ref], data: () => window.__escrito[ref] }),
      onSnapshot: (q, ok) => { ok({ docs: [], exists: () => false, data: () => ({}) }); return () => {}; },
      // setDoc con merge: se suma a lo que ya había
      setDoc: async (ref, data, o) => { const d = JSON.parse(JSON.stringify(data)); window.__escrito[ref] = o && o.merge ? { ...(window.__escrito[ref] || {}), ...d } : d; window.__merges = (window.__merges || []).concat(o && o.merge ? [[ref, d]] : []); },
      deleteDoc: async ref => { window.__borrado.push(ref); }, arrayUnion: (...v) => ({ union: v }), arrayRemove: (...v) => ({ remove: v }),
    };
    const cat = {
      '7790001': { name: 'Zapatilla Asics Gel Kayano 31 Negro', sku: 'ASI100140', barcode: '7790001', talle: '40', canonical: '7790001' },
      '7790002': { name: 'Zapatilla Asics Gel Kayano 31 Negro', sku: 'ASI100141', barcode: '7790002', talle: '41', canonical: '7790002' },
      '7790003': { name: 'Zapatilla Asics Gel Kayano 31 Negro', sku: 'ASI10014M', barcode: '7790003', talle: '40M', canonical: '7790003' },
      '7790009': { name: 'Remera Joma Combi Blanca', sku: 'JOM2', barcode: '7790009', talle: 'M', canonical: '7790009' },
    };
    cat.ASI100140 = cat['7790001'];
    const stock = { local: { '7790001': 1, '7790002': 2 }, soler: { '7790001': 3 } };
    document.getElementById('ingContent') || document.body.insertAdjacentHTML('beforeend', '<div id="ingContent"></div>');
    window.__admin = false;
    Ingresos.iniciar({ fb: () => fbFalso, esc: s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
      toast: (m, t) => { window.__toast = [m, t]; }, nombre: () => 'Compras Ana', isAdmin: () => window.__admin,
      depositos: () => ({ local: { id: 'local', nombre: 'Depósito Local' }, soler: { id: 'soler', nombre: 'Depósito Soler' } }),
      catalog: () => cat, stockEn: (d, k) => (stock[d] || {})[k] || 0,
      user: () => ({ uid: window.__uid || 'U_COMPRAS', getIdToken: async () => 'TK' }), worker: 'https://worker', puede: () => true });
    window.__avisos = []; window.fetch = async (u, o) => { window.__avisos.push([String(u), JSON.parse(o.body), o.headers.authorization]); return new Response('{}'); };
    window.open = () => { const w = { html: '', document: { open() {}, write(h) { w.html += h; }, close() {} } }; window.__abiertas.push(w); return w; };
  });
}
const clic = (page, sel) => page.evaluate(s => { const e = document.querySelector('#ingContent ' + s); if (!e) throw new Error('no está: ' + s); e.click(); }, sel);
const escribir = (page, sel, v) => page.evaluate(([s, v]) => { const e = document.querySelector('#ingContent ' + s); if (!e) throw new Error('no está: ' + s); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, [sel, v]);

test('Ingresos: talles, reparto y búsqueda de productos', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await preparar(page);
    const r = await page.evaluate(() => {
      const T = Ingresos._test;
      const t = { esperado: 6, recibido: null, reparto: { local: 2 } };
      const r1 = { ...T.repartir(t) };
      t.recibido = 1; const r2 = { ...T.repartir(t) }; // llegó menos de lo que estaba repartido: se recorta
      return {
        orden: ['42', '40M', 'XL', '40', 'S', '38/39'].sort(T.talleCmp),
        rango: T.parsearTalles('38-41 42,43 s'),
        r1, r2,
        porNombre: T.buscarProductos('kayano negro').map(g => [g.nombre, g.vars.length]),
        porSku: T.buscarProductos('asi100141').map(g => g.nombre),
        porBarras: T.buscarProductos('7790009').map(g => g.nombre),
        nada: T.buscarProductos('xyzw').length,
      };
    });
    assert.deepEqual(r.orden, ['40', '40M', '42', '38/39', 'S', 'XL']);
    assert.deepEqual(r.rango, ['38', '39', '40', '41', '42', '43', 'S']);
    assert.deepEqual(r.r1, { local: 2, soler: 4 }, 'el último depósito recibe lo que sobra');
    assert.deepEqual(r.r2, { local: 1, soler: 0 });
    assert.deepEqual(r.porNombre, [['Zapatilla Asics Gel Kayano 31 Negro', 3]], 'agrupa los talles del mismo producto');
    assert.deepEqual(r.porSku, ['Zapatilla Asics Gel Kayano 31 Negro']);
    assert.deepEqual(r.porBarras, ['Remera Joma Combi Blanca']);
    assert.equal(r.nada, 0);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Ingresos: Compras carga la factura, Depósito controla, y se imprimen las tres hojas', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await preparar(page);
    await page.evaluate(() => { window.confirm = () => true; Ingresos.render(); });
    // ── Compras: nuevo ingreso ──
    await clic(page, '[data-ia="nuevo"]');
    await clic(page, '[data-ia="guardar"]');
    assert.equal(await page.evaluate(() => window.__toast[0]), 'Falta el N° de factura', 'no deja guardar vacío');
    await escribir(page, '[data-ic="factura"]', 'A-0001-00012345');
    await escribir(page, '[data-ic="proveedor"]', 'Asics Argentina');
    await escribir(page, '[data-ic="transporte"]', 'Vía Cargo');
    // Reposición: buscar y elegir el producto → aparecen sus talles con el stock de cada depósito
    await clic(page, '[data-ia="agregar"][data-v="repo"]');
    await escribir(page, '[data-ib="0"]', 'kayano');
    await clic(page, '[data-ia="elegir"][data-i="0"][data-k="0"]');
    const grilla = await page.evaluate(() => [...document.querySelectorAll('#ingContent tr[data-row^="0-"]')].map(tr => [...tr.children].map(td => td.textContent.replace(/\s+/g, ' ').trim())));
    assert.deepEqual(grilla.map(f => f[0]), ['40 ✕', '40M ✕', '41 ✕']);
    assert.deepEqual(grilla[0].slice(2, 4), ['1', '3'], 'talle 40: hoy 1 en Local y 3 en Soler');
    await escribir(page, '[data-ii="0"][data-ij="0"][data-f="esp"]', '6');
    await escribir(page, '[data-ii="0"][data-ij="0"][data-f="rep:local"]', '4');
    await escribir(page, '[data-ii="0"][data-ij="2"][data-f="esp"]', '2');
    const fila = await page.evaluate(() => { const tr = document.querySelector('#ingContent tr[data-row="0-0"]'); return { soler: tr.querySelector('[data-o="rep:soler"]').textContent, quedaL: tr.querySelector('[data-o="queda:local"]').textContent, total: tr.querySelector('[data-o="total"]').textContent }; });
    assert.deepEqual(fila, { soler: '2', quedaL: 'queda 5', total: '10' }, 'se recalcula al escribir, sin redibujar');
    // Ingreso nuevo con talles escritos a mano
    await clic(page, '[data-ia="agregar"][data-v="nuevo"]');
    await escribir(page, '[data-ii="1"][data-f="nombre"]', 'Botín Puma Future Azul');
    await page.evaluate(() => { document.querySelector('#ingContent [data-it="1"]').value = '39-40'; });
    await clic(page, '[data-ia="talles"][data-i="1"]');
    await escribir(page, '[data-ii="1"][data-ij="0"][data-f="esp"]', '3');
    await clic(page, '[data-ia="todoA"][data-i="1"][data-v="local"]');
    await clic(page, '[data-ia="guardar"]');
    await page.waitForFunction(() => Object.keys(window.__escrito).some(k => k.startsWith('ingresos/')), null, { timeout: 5000 }).catch(async e => { console.log('TOAST', await page.evaluate(() => window.__toast), errores); throw e; });
    const g = await page.evaluate(() => { const k = Object.keys(window.__escrito).find(x => x.startsWith('ingresos/')); return { doc: window.__escrito[k], listas: window.__escrito['config/ingresos_listas'] }; });
    assert.equal(g.doc.estado, 'pendiente'); assert.equal(g.doc.creadoPor, 'Compras Ana'); assert.equal(g.doc.proveedor, 'Asics Argentina');
    assert.deepEqual(g.doc.items.map(i => [i.tipo, i.nombre, i.talles.map(t => [t.talle, t.esperado, t.reparto])]), [
      ['repo', 'Zapatilla Asics Gel Kayano 31 Negro', [['40', 6, { local: 4, soler: 2 }], ['41', 2, { local: 0, soler: 2 }]]],
      ['nuevo', 'Botín Puma Future Azul', [['39', 3, { local: 3, soler: 0 }]]],
    ], 'guarda solo los talles que llegan, con su reparto');
    assert.deepEqual(g.doc.totales, { esperado: 11, recibido: null });
    assert.ok(g.listas, 'el proveedor/transporte nuevo se suma a la lista');
    assert.equal(g.doc.creadoPorUid, 'U_COMPRAS');
    assert.deepEqual(await page.evaluate(() => window.__avisos.map(a => [a[0], a[1], a[2]])), [['https://worker/push/ingreso', { id: g.doc.id, tipo: 'nuevo' }, 'Bearer TK']], 'avisa a Depósito');
    await page.evaluate(() => { window.__uid = 'U_DEPO'; });
    // ── Depósito: controla ──
    await clic(page, '[data-ia="abrir"]');
    await clic(page, '[data-ia="confirmar"]');
    assert.match(await page.evaluate(() => window.__toast[0]), /Falta cargar lo que llegó/);
    await clic(page, '[data-ia="todoBien"]');
    await escribir(page, '[data-ii="0"][data-ij="0"][data-f="rec"]', '5'); // faltó 1
    const enCtrl = await page.evaluate(() => (window.__merges || []).filter(m => m[0].startsWith('ingresos/') && m[1].enControl).map(m => m[1].enControl.uid));
    assert.deepEqual(enCtrl, ['U_DEPO'], 'queda marcado "En control" una sola vez');
    const dif = await page.evaluate(() => document.querySelector('#ingContent tr[data-row="0-0"] [data-o="dif"]').textContent);
    assert.equal(dif, '⬇️ -1');
    // Imprimir la hoja de control y la de reparto antes de confirmar
    await clic(page, '[data-ia="imprimir"][data-v="control"]');
    await clic(page, '[data-ia="imprimir"][data-v="reparto"]');
    await escribir(page, '[data-ic="obsControl"]', 'Caja golpeada');
    await clic(page, '[data-ia="confirmar"]');
    await page.waitForFunction(() => { const k = Object.keys(window.__escrito).find(x => x.startsWith('ingresos/')); return window.__escrito[k].estado === 'controlado'; });
    const c = await page.evaluate(() => { const k = Object.keys(window.__escrito).find(x => x.startsWith('ingresos/')); return window.__escrito[k]; });
    assert.equal(c.conDif, true); assert.equal(c.control.por, 'Compras Ana'); assert.equal(c.control.obs, 'Caja golpeada');
    assert.equal(c.control.porUid, 'U_DEPO'); assert.equal(c.enControl, null);
    assert.deepEqual(await page.evaluate(() => window.__avisos.map(a => a[1].tipo)), ['nuevo', 'diferencias'], 'con diferencias le avisa a Compras');
    assert.deepEqual(c.items[0].talles[0].reparto, { local: 4, soler: 1 }, 'el reparto se ajusta a lo que llegó');
    assert.deepEqual(c.totales, { esperado: 11, recibido: 10 });
    await clic(page, '[data-ia="imprimir"][data-v="comprobante"]');
    const hojas = await page.evaluate(() => window.__abiertas.map(w => w.html));
    assert.equal(hojas.length, 3);
    assert.match(hojas[0], /Hoja de control de ingreso/); assert.match(hojas[0], /A-0001-00012345/); assert.match(hojas[0], /<th>Llegó<\/th>/);
    assert.match(hojas[1], /Reparto → Depósito Local/); assert.match(hojas[1], /Reparto → Depósito Soler/); assert.match(hojas[1], /class="salto"/);
    assert.match(hojas[1], /Total para Depósito Local: 7 unidades/); assert.match(hojas[1], /Total para Depósito Soler: 3 unidades/);
    assert.match(hojas[2], /Controlado con diferencias/); assert.match(hojas[2], /class="falta">-1/); assert.match(hojas[2], /Caja golpeada/);
    // Controlado: ya no se edita, y solo el admin puede reabrir
    const ver = await page.evaluate(() => ({ inputs: document.querySelectorAll('#ingContent input[data-ii]').length, reabrir: !!document.querySelector('#ingContent [data-ia="reabrir"]'), eliminar: !!document.querySelector('#ingContent [data-ia="eliminar"]') }));
    assert.deepEqual(ver, { inputs: 0, reabrir: false, eliminar: false });
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Ingresos: contador en la pestaña, lista de pendientes (más viejos arriba, en control) y elegir avisos', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await preparar(page);
    const r = await page.evaluate(async () => {
      if (!document.querySelector('.tab[data-tab="ingresos"]')) document.body.insertAdjacentHTML('beforeend', '<div class="tab" data-tab="ingresos">📥 Ingresos</div>');
      const tab = document.querySelector('.tab[data-tab="ingresos"]');
      const T = Ingresos._test;
      T.setPend([{ id: 'a' }, { id: 'b' }]); const conDos = tab.textContent;
      T.setPend([]); const sinNada = tab.textContent;
      const hace = h => new Date(Date.now() - h * 3600000).toISOString();
      Ingresos.render(); // arranca las escuchas (en la prueba llegan vacías) antes de cargar la lista de ejemplo
      T.set({ vista: 'lista', lista: [
        { id: 'nuevo', estado: 'pendiente', factura: 'F-NUEVA', proveedor: 'P', creado: hace(1), items: [] },
        { id: 'viejo', estado: 'pendiente', factura: 'F-VIEJA', proveedor: 'P', creado: hace(50), items: [], enControl: { por: 'Juan', uid: 'OTRO', desde: hace(2) } },
      ] });
      Ingresos.render();
      const filas = [...document.querySelectorAll('#ingContent [data-ia="abrir"]')].map(f => f.textContent.replace(/\s+/g, ' '));
      // Abrir el que está controlando otro: aparece el aviso
      document.querySelector('#ingContent [data-ia="abrir"][data-id="viejo"]').click();
      const aviso = document.getElementById('ingContent').textContent.includes('Lo está controlando Juan');
      document.querySelector('#ingContent [data-ia="volver"]').click();
      // Avisos: se guardan en el perfil de cada uno
      document.querySelector('#ingContent [data-ia="avisos"]').click();
      await new Promise(r => setTimeout(r, 50));
      const cb = document.querySelector('#ingContent [data-av="nuevos"]');
      cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 50));
      return { conDos, sinNada, filas, aviso, perfil: window.__escrito['perfiles/U_COMPRAS'] };
    });
    assert.equal(r.conDos, '📥 Ingresos (2)');
    assert.equal(r.sinNada, '📥 Ingresos');
    assert.match(r.filas[0], /F-VIEJA.*En control · Juan.*hace 2 días/, 'el más viejo arriba, con quién lo controla');
    assert.match(r.filas[1], /F-NUEVA.*Pendiente de control.*hace 1 h/);
    assert.ok(r.aviso);
    assert.deepEqual(r.perfil, { avisosIngresos: { nuevos: true, diferencias: false } });
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
