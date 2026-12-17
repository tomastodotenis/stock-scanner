import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { abrirApp } from './harness.mjs';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');

test('Stock: muestra la foto de MeLi de cada producto (se pide por SKU, de a tandas, y queda guardada)', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'fotos-stock.js') });
    const r = await page.evaluate(async () => {
      localStorage.removeItem('ss_fotos_sku3');
      const pedidos = [];
      window.fetch = async (u) => {
        u = String(u); pedidos.push(u);
        if (u.includes('/fotos/sku?')) return new Response(JSON.stringify({ fotos: {
          Z1: { foto: 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==', grande: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' },
          Z2: { foto: '', grande: '', sinPublicacion: true },
        } }));
        return new Response('{}');
      };
      depositos = { d1: { id: 'd1', nombre: 'Soler' } }; depActivo = 'd1';
      catalog = { A: { name: 'Zapatilla Uno', sku: 'Z1', canonical: 'A', talle: '40' }, B: { name: 'Remera Dos', sku: 'Z2', canonical: 'B', talle: 'M' } };
      stockDB = { d1: { A: 1, B: 2 } }; sectorMapDB = { d1: {} }; sectoresDB = { d1: {} };
      filterDep = ''; filterSec = ''; searchQuery = '';
      switchTab('stock');
      // sin sesión la app está oculta: se muestra para que las filas "se vean"
      for (let e = document.getElementById('stockList'); e && e !== document.body; e = e.parentElement) if (getComputedStyle(e).display === 'none') e.style.display = 'block';
      renderStock();
      const antes = document.querySelectorAll('#stockList .sf-pend').length;
      await new Promise(res => setTimeout(res, 900));
      const img = document.querySelector('#stockList img.sf');
      const vacias = document.querySelectorAll('#stockList .sf-vacia:not(.sf-pend)').length;
      // la segunda vez no se vuelve a pedir: sale del aparato
      const n = pedidos.length;
      renderStock(); await new Promise(res => setTimeout(res, 400));
      img && img.click();
      const ov = [...document.querySelectorAll('body > div')].find(d => d.style.position === 'fixed' && d.querySelector('img'));
      return { antes, pedidos, src: img && img.getAttribute('src'), vacias, otraVez: pedidos.length - n, grande: ov && ov.querySelector('img').src, guardado: Object.keys(window.FotosStock._test.cache).sort() };
    });
    assert.equal(r.antes, 2);
    assert.equal(r.pedidos.filter(u => u.includes('/fotos/sku?')).length, 1, 'una sola tanda');
    assert.match(r.pedidos[0], /skus=(Z1,Z2|Z2,Z1)$/);
    assert.equal(r.src, 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==');
    assert.equal(r.vacias, 1, 'la que no tiene foto queda con la caja');
    assert.equal(r.otraVez, 0);
    assert.equal(r.grande, 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7');
    assert.deepEqual(r.guardado, ['Z1', 'Z2']);
    assert.deepEqual(errores.filter(e => !/z1-I\.jpg|ERR_NAME|net::/.test(e)), []);
  } finally { await cerrar(); }
});

test('Stock: tocar el título abre la publicación de MeLi', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'fotos-stock.js') });
    const r = await page.evaluate(async () => {
      localStorage.removeItem('ss_fotos_sku3');
      const abiertas = []; window.open = (u) => { const w = { location: { href: u }, close() { w.cerrada = true; } }; abiertas.push(w); return w; };
      const toasts = []; window.showToast = (m) => toasts.push(m);
      window.fetch = async (u) => new Response(JSON.stringify({ fotos: String(u).includes('Z1')
        ? { Z1: { foto: '', grande: '', link: 'https://articulo.mercadolibre.com.ar/MLA-1-zapa' } }
        : { Z9: { foto: '', grande: '', sinPublicacion: true } } }));
      depositos = { d1: { id: 'd1', nombre: 'Soler' } }; depActivo = 'd1';
      catalog = { A: { name: 'Zapatilla Uno', sku: 'Z1', canonical: 'A' }, B: { name: 'Remera', sku: 'Z9', canonical: 'B' } };
      stockDB = { d1: { A: 1, B: 1 } }; sectorMapDB = { d1: {} }; sectoresDB = { d1: {} };
      filterDep = ''; searchQuery = '';
      renderStock();
      const t = [...document.querySelectorAll('#stockList .rname-link')].find(e => e.textContent === 'Zapatilla Uno');
      t.click(); await new Promise(res => setTimeout(res, 200));
      const t2 = [...document.querySelectorAll('#stockList .rname-link')].find(e => e.textContent === 'Remera');
      t2.click(); await new Promise(res => setTimeout(res, 200));
      // la segunda vez ya sabe la dirección: abre directo
      t.click();
      return { abiertas: abiertas.map(w => [w.location.href, !!w.cerrada]), toasts };
    });
    assert.deepEqual(r.abiertas, [['https://articulo.mercadolibre.com.ar/MLA-1-zapa', false], ['', true], ['https://articulo.mercadolibre.com.ar/MLA-1-zapa', false]]);
    assert.match(r.toasts[0], /no tiene publicación/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Stock fotos: si MeLi no contesta se reintenta, y un talle sin publicación usa la foto de otro talle', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'fotos-stock.js') });
    const r = await page.evaluate(async () => {
      localStorage.removeItem('ss_fotos_sku3');
      const G = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==';
      let primera = true; const pedidos = [];
      window.fetch = async (u) => {
        const skus = decodeURIComponent(String(u).split('skus=')[1] || '').split(',');
        pedidos.push(skus.slice().sort().join(','));
        const fotos = {};
        for (const s of skus) {
          if (s === 'R1' && primera) { primera = false; continue; } // la primera vez MeLi no contesta por R1
          if (s === 'R1') fotos[s] = { foto: G, grande: G, link: 'L1' };
          if (s === 'T40') fotos[s] = { foto: '', grande: '', sinPublicacion: true }; // este talle no está publicado
          if (s === 'T41') fotos[s] = { foto: G, grande: G, link: 'L41' };
          if (s === 'N1' || s === 'N2') fotos[s] = { foto: '', grande: '', sinPublicacion: true }; // ni este talle ni su hermano
        }
        return new Response(JSON.stringify({ fotos }));
      };
      FotosStock.iniciar({ worker: () => 'https://w', esc: x => String(x), hermanos: s => (s === 'T40' ? ['T41', 'T42'] : s === 'T41' ? ['T40'] : s === 'N1' ? ['N2'] : s === 'N2' ? ['N1'] : []) });
      document.body.insertAdjacentHTML('beforeend', '<div id="fs">' + ['R1', 'T40', 'N1'].map(s => FotosStock.html(s)).join('') + '</div>');
      FotosStock.observar(document.getElementById('fs'));
      await new Promise(res => setTimeout(res, 4500));
      const c = FotosStock._test.cache;
      return { pend: document.querySelectorAll('#fs .sf-pend').length, n1: c.N1 && c.N1.f, n2: c.N2 && c.N2.f, pedidos, r1: !!(c.R1 && c.R1.f), t40: c.T40 && { f: !!c.T40.f, de: c.T40.de, l: c.T40.l }, imgs: document.querySelectorAll('#fs img.sf').length };
    });
    assert.equal(r.r1, true, 'R1 llegó en el reintento');
    assert.equal(r.n1, '', 'si ningún talle tiene publicación, queda sin foto (no se queda esperando)');
    assert.equal(r.n2, '');
    assert.equal(r.pend, 0, 'no queda nada esperando');
    assert.deepEqual(r.t40, { f: true, de: 'T41', l: 'L41' });
    assert.equal(r.imgs, 2);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
