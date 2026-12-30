import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { abrirApp } from './harness.mjs';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');

// Firebase falso: lo escrito queda en window.__escrito; window.__snaps guarda los listeners para dispararlos a mano.
async function preparar(page, { estacion = true } = {}) {
  await page.addScriptTag({ path: resolve(raiz, 'planilla.js') });
  await page.evaluate((estacion) => {
    window.__escrito = {}; window.__snaps = [];
    let n = 0;
    window._fb = {
      db: {}, doc: (db, col, id) => (col === undefined ? db + '/auto' + (++n) : col + '/' + id), collection: (db, c) => c,
      query: (...a) => a, where: (...a) => a, serverTimestamp: () => Date.now(), onAuthStateChanged: () => () => {},
      onSnapshot: (ref, ok) => { window.__snaps.push({ ref, ok }); return () => { window.__snaps = window.__snaps.filter(s => s.ok !== ok); }; },
      setDoc: async (ref, data, o) => { const d = JSON.parse(JSON.stringify(data)); window.__escrito[ref] = o && o.merge ? { ...(window.__escrito[ref] || {}), ...d } : d; },
    };
    currentUser = { uid: 'U1', getIdToken: async () => 'TK' };
    if (estacion) localStorage.setItem('ss_estacion_zebra', '1'); else localStorage.removeItem('ss_estacion_zebra');
    iniciarPlanilla();
  }, estacion);
}

test('Etiquetas: con Zebra Browser Print se manda el ZPL de MeLi directo a la Zebra', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await preparar(page);
    const r = await page.evaluate(async () => {
      const pedidos = [];
      window.fetch = async (u, o) => {
        u = String(u); pedidos.push({ u, body: o && o.body });
        if (u.includes('/etiquetas?')) return new Response('^XA^FDETIQ^XZ');
        if (u.endsWith('/default?type=printer')) return new Response(JSON.stringify({ uid: 'Z1', name: 'ZD230' }));
        if (u.endsWith('/write')) return new Response('');
        return new Response('{}');
      };
      const toasts = []; window.showToast = (m, t) => toasts.push([m, t]);
      Planilla._test.guardarCon(async () => {});
      const base = { unidades: 1, deposito: 'Soler', sector: 'S1', sinUbicar: false, depIds: ['d'], checked: false, ventaId: '1', etiqueta: 'por_imprimir' };
      Planilla._test.data = [
        { ...base, id: 'a', sku: 'A', titulo: 'Uno', shipmentId: '111111' },
        { ...base, id: 'b', sku: 'B', titulo: 'Dos (mismo envío)', shipmentId: '111111' },
        { ...base, id: 'c', sku: 'C', titulo: 'Tres', shipmentId: '222222' },
        { ...base, id: 'd', sku: 'D', titulo: 'Sin envío', shipmentId: null },
      ];
      renderPlanilla();
      const botones = document.querySelectorAll('#planillaList .pl-etiq').length;
      const lote = document.getElementById('planillaBtnEtiquetas');
      const loteTxt = lote ? lote.textContent : null;
      await Planilla._test.etiquetas(['111111', '222222', '111111']);
      return { botones, loteTxt, pedidos, toasts };
    });
    assert.equal(r.botones, 3, 'botón 🏷️ solo en las ventas con envío');
    if (r.loteTxt !== null) assert.match(r.loteTxt, /\(2\)/);
    const et = r.pedidos.find(p => p.u.includes('/etiquetas?'));
    assert.match(et.u, /ids=111111,222222$/);
    const w = r.pedidos.find(p => p.u.endsWith('/write'));
    assert.ok(w, 'se mandó a la impresora');
    assert.deepEqual(JSON.parse(w.body), { device: { uid: 'Z1', name: 'ZD230' }, data: '^XA^FDETIQ^XZ' });
    assert.match(r.toasts.at(-1)[0], /2 etiquetas enviadas a ZD230/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Etiquetas: si Browser Print no tiene predeterminada, usa la Zebra que encuentre', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await preparar(page);
    const r = await page.evaluate(async () => {
      let escrito = null;
      window.fetch = async (u, o) => {
        u = String(u);
        if (u.includes('/etiquetas?')) return new Response('^XA^XZ');
        if (u.endsWith('/default?type=printer')) return new Response('');
        if (u.endsWith('/available')) return new Response(JSON.stringify({ printer: [{ uid: 'Z9', name: 'ZD230 compartida' }] }));
        if (u.endsWith('/write')) { escrito = JSON.parse(o.body); return new Response(''); }
        return new Response('{}');
      };
      const toasts = []; window.showToast = (m, t) => toasts.push([m, t]);
      await Planilla._test.etiquetas(['555555']);
      return { escrito, toasts };
    });
    assert.equal(r.escrito.device.uid, 'Z9');
    assert.match(r.toasts[0][0], /enviada a ZD230 compartida/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Etiquetas: si la Zebra no toma la impresión se descarga el archivo .zpl; si MeLi falla, se avisa', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await preparar(page);
    const r = await page.evaluate(async () => {
      let falla = false;
      window.fetch = async (u) => {
        u = String(u);
        if (u.includes('/etiquetas?')) return falla ? new Response(JSON.stringify({ error: 'Unable to print labels' }), { status: 502 }) : new Response('^XA^XZ');
        if (u.includes('/default?type=printer')) return new Response(JSON.stringify({ uid: 'Z1', name: 'ZD230' }));
        if (u.endsWith('/write')) return new Response('error', { status: 500 });
        return new Response('{}');
      };
      const toasts = []; window.showToast = (m, t) => toasts.push([m, t]);
      const descargas = []; const orig = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () { descargas.push(this.download); };
      await Planilla._test.etiquetas(['333333']);
      falla = true;
      await Planilla._test.etiquetas(['444444']);
      HTMLAnchorElement.prototype.click = orig;
      return { toasts, descargas };
    });
    assert.equal(r.descargas.length, 1);
    assert.match(r.descargas[0], /^etiquetas-meli-.*\.zpl$/);
    assert.match(r.toasts[0][0], /la Zebra no tomó la impresión: se descargó el archivo/i);
    assert.match(r.toasts[1][0], /MeLi no dio las etiquetas: Unable to print labels/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Impresión a distancia: desde el celu queda el pedido y la PC de la Zebra lo imprime', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    // 1) Aparato sin Zebra: el botón deja el pedido en Firestore
    await preparar(page, { estacion: false });
    const r = await page.evaluate(async () => {
      const pedidos = []; window.fetch = async (u) => { pedidos.push(String(u)); return new Response('{}'); };
      const toasts = []; window.showToast = (m, t) => toasts.push([m, t]);
      Planilla._test.escucharEstacion();
      // la PC de la Zebra avisó hace 1 minuto que está prendida
      window.__snaps.find(s => s.ref === 'config/impresoras').ok({ exists: () => true, data: () => ({ porEquipo: { pcA: { nombre: 'Yamil', visto: Date.now() - 60e3, conZebra: false }, pcB: { nombre: 'Local', visto: Date.now() - 60e3, conZebra: true } } }) });
      const estado = document.getElementById('planillaZebraEstado').textContent;
      await Planilla._test.etiquetas(['777777', '888888']);
      const id = Object.keys(window.__escrito).find(k => k.startsWith('impresiones/'));
      const pedido = window.__escrito[id];
      // la PC de la Zebra responde que imprimió
      window.__snaps.find(s => s.ref === id).ok({ data: () => ({ ...pedido, estado: 'impresa' }) });
      return { estado, pedido, pedidos, toasts };
    });
    assert.match(r.estado, /Zebra de Local/);
    assert.deepEqual(r.pedido.ships, ['777777', '888888']);
    assert.equal(r.pedido.estado, 'pendiente');
    assert.equal(r.pedido.porUid, 'U1');
    assert.equal(r.pedidos.filter(u => u.includes('/etiquetas')).length, 0, 'el celu no pide las etiquetas a MeLi');
    assert.match(r.toasts[0][0], /2 etiquetas mandadas a la Zebra del Local/);
    assert.match(r.toasts[1][0], /Impresas en la Zebra/);

    // 2) La PC de la Zebra procesa la cola: imprime lo pendiente y descarta lo viejo
    const s = await page.evaluate(async () => {
      localStorage.setItem('ss_estacion_zebra', '1');
      window.__escrito = {};
      const escritos = [];
      window.fetch = async (u, o) => {
        u = String(u);
        if (u.includes('/etiquetas?')) return new Response('^XA^FDOK^XZ');
        if (u.endsWith('/default?type=printer')) return new Response(JSON.stringify({ uid: 'Z1', name: 'ZD230' }));
        if (u.endsWith('/write')) { escritos.push(JSON.parse(o.body).data); return new Response(''); }
        return new Response('{}');
      };
      const toasts = []; window.showToast = (m, t) => toasts.push([m, t]);
      await Planilla._test.procesarCola([
        { id: 'J1', ships: ['111'], estado: 'pendiente', creado: Date.now() - 30e3, por: 'Tomi' },
        { id: 'J0', ships: ['000'], estado: 'pendiente', creado: Date.now() - 5 * 3600e3, por: 'Viejo' },
      ]);
      return { escrito: window.__escrito, escritos, toasts };
    });
    assert.equal(s.escrito['impresiones/J1'].estado, 'impresa');
    assert.equal(s.escrito['impresiones/J1'].impresora, 'ZD230');
    assert.equal(s.escrito['impresiones/J0'].estado, 'vencida');
    assert.deepEqual(s.escritos, ['^XA^FDOK^XZ']);
    assert.match(s.toasts[0][0], /1 etiqueta de Tomi a la Zebra/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Etiquetas: se pueden marcar varias (como en MeLi) e imprimir solo esas', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await preparar(page);
    const r = await page.evaluate(async () => {
      const pedidos = [];
      window.fetch = async (u, o) => {
        u = String(u); pedidos.push(u);
        if (u.includes('/etiquetas?')) return new Response('^XA^XZ');
        if (u.endsWith('/default?type=printer')) return new Response(JSON.stringify({ uid: 'Z1', name: 'ZD230' }));
        return new Response('');
      };
      window.showToast = () => {}; window.confirm = () => true;
      Planilla._test.guardarCon(async () => {});
      const base = { unidades: 1, deposito: 'Soler', sector: 'S1', sinUbicar: false, depIds: ['d'], checked: false, ventaId: '1', etiqueta: 'por_imprimir' };
      Planilla._test.data = [
        { ...base, id: 'a', sku: 'A', titulo: 'Uno', shipmentId: '111111' },
        { ...base, id: 'b', sku: 'B', titulo: 'Uno bis (mismo envío)', shipmentId: '111111' },
        { ...base, id: 'c', sku: 'C', titulo: 'Dos', shipmentId: '222222' },
        { ...base, id: 'e', sku: 'E', titulo: 'Tres', shipmentId: '333333' },
      ];
      renderPlanilla();
      const lote = document.getElementById('planillaBtnEtiquetas');
      const marcar = document.getElementById('planillaBtnEtiqMarcar');
      const antes = [lote.textContent, marcar.textContent];
      const cb = document.querySelector('#planillaList input[data-envio="111111"]');
      cb.checked = true; cb.dispatchEvent(new Event('change'));
      const gemela = document.querySelectorAll('#planillaList input[data-envio="111111"]')[1].checked;
      const cb3 = document.querySelector('#planillaList input[data-envio="333333"]');
      cb3.checked = true; cb3.dispatchEvent(new Event('change'));
      const marcadas = lote.textContent;
      await planillaEtiquetasLote(lote);
      const pedido = pedidos.find(u => u.includes('/etiquetas?'));
      const despues = Planilla._test.seleccion.length;
      planillaEtiqMarcarTodas();
      const todas = Planilla._test.seleccion.slice().sort();
      planillaEtiqMarcarTodas();
      return { antes, gemela, marcadas, pedido, despues, todas, final: Planilla._test.seleccion.length, marcadaClase: true };
    });
    assert.deepEqual(r.antes, ['🏷️ Etiquetas Zebra (3)', '☑ Marcar las 3']);
    assert.equal(r.gemela, true, 'las dos filas del mismo envío se marcan juntas');
    assert.equal(r.marcadas, '🏷️ Imprimir marcadas (2)');
    assert.match(r.pedido, /ids=111111,333333$/);
    assert.equal(r.despues, 0, 'después de imprimir se desmarcan');
    assert.deepEqual(r.todas, ['111111', '222222', '333333']);
    assert.equal(r.final, 0);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Planilla: si el login llega antes de armar la Planilla, igual se engancha (y aparece la línea de la impresora)', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'planilla.js') });
    const r = await page.evaluate(() => {
      const refs = [];
      window._fb = { db: {}, doc: (db, c, i) => c + '/' + i, onSnapshot: (ref, ok) => { refs.push(ref); ok({ exists: () => false, data: () => ({}) }); return () => {}; }, setDoc: async () => {} };
      currentUser = { uid: 'U1' };
      Planilla.escuchar(); // llega el login primero
      const antes = refs.length;
      iniciarPlanilla();   // recién ahora se arma
      const lineaEmpleado = document.getElementById('planillaZebraEstado').textContent;
      isAdmin = true; Planilla.pintarEstacion(); // con el PIN de admin aparece el botón
      return { antes, refs, lineaEmpleado, linea: document.getElementById('planillaZebraEstado').textContent };
    });
    assert.equal(r.antes, 0);
    assert.deepEqual(r.refs.sort(), ['config/impresoras', 'config/planilla']);
    assert.match(r.linea, /Usar esta PC como impresora/);
    assert.doesNotMatch(r.lineaEmpleado, /Usar esta PC como impresora/, 'sin ser admin no se puede elegir la PC');
    assert.match(r.lineaEmpleado, /impresora de etiquetas/, 'pero sí ve el estado');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Impresión a distancia con 2 PC: imprime la que tiene la Zebra; la otra deja pasar los pedidos', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await preparar(page, { estacion: true });
    const r = await page.evaluate(async () => {
      let zebraAca = false; const escritos = [];
      window.fetch = async (u, o) => {
        u = String(u);
        if (u.includes('/etiquetas?')) return new Response('^XA^XZ');
        if (u.includes('/default?type=printer')) return new Response(zebraAca ? JSON.stringify({ uid: 'Z', name: 'ZD230' }) : '');
        if (u.includes('/available')) return new Response(JSON.stringify({ printer: zebraAca ? [{ uid: 'Z', name: 'ZD230' }] : [] }));
        if (u.endsWith('/write')) { escritos.push(1); return new Response(''); }
        return new Response('{}');
      };
      window.showToast = () => {};
      const pedido = [{ id: 'J1', ships: ['1'], estado: 'pendiente', creado: Date.now(), por: 'Tomi' }];
      // 1) esta PC no tiene la Zebra: no toca el pedido
      await Planilla._test.procesarCola(pedido);
      const sinZebra = { estado: (window.__escrito['impresiones/J1'] || {}).estado || 'sin tocar', impresas: escritos.length };
      // 2) le pasan el cable a esta PC: lo imprime
      zebraAca = true;
      await Planilla._test.procesarCola(pedido);
      const equipo = Object.values((window.__escrito['config/impresoras'] || {}).porEquipo || {})[0];
      return { sinZebra, conZebra: window.__escrito['impresiones/J1'].estado, impresas: escritos.length, avisa: equipo && equipo.conZebra };
    });
    assert.deepEqual(r.sinZebra, { estado: 'sin tocar', impresas: 0 });
    assert.equal(r.conZebra, 'impresa');
    assert.equal(r.impresas, 1);
    assert.equal(r.avisa, true, 'avisa a los demás que ahora la Zebra está en esta PC');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Etiquetas: si esta PC es impresora pero la Zebra está en otra PC, el pedido se manda a la que la tiene', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await preparar(page, { estacion: true });
    const r = await page.evaluate(async () => {
      const pedidos = [];
      window.fetch = async (u) => { u = String(u); pedidos.push(u);
        if (u.includes('/default?type=printer')) return new Response('');
        if (u.includes('/available')) return new Response(JSON.stringify({ printer: [] }));
        return new Response('{}'); };
      window.showToast = () => {};
      const descargas = []; const orig = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () { descargas.push(this.download); };
      await Planilla._test.etiquetas(['999999']);
      HTMLAnchorElement.prototype.click = orig;
      const id = Object.keys(window.__escrito).find(k => k.startsWith('impresiones/'));
      return { pedido: id && window.__escrito[id], descargas, pidioMeli: pedidos.some(u => u.includes('/etiquetas?')) };
    });
    assert.equal(r.pedido && r.pedido.estado, 'pendiente');
    assert.deepEqual(r.pedido.ships, ['999999']);
    assert.deepEqual(r.descargas, [], 'no descarga el archivo');
    assert.equal(r.pidioMeli, false, 'las etiquetas las trae la PC que imprime');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Etiquetas en lote: si un envío no se puede imprimir, salen las demás (de a tandas) y se avisa cuál falló', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await preparar(page);
    const r = await page.evaluate(async () => {
      const ships = Array.from({ length: 12 }, (_, i) => String(500000 + i)); // el 500003 no tiene etiqueta
      Planilla._test.data = ships.map((sh, i) => ({ id: 'r' + i, ventaId: '20000' + i, shipmentId: sh, sku: 'S' + i, titulo: 'T', unidades: 1, deposito: 'Soler', depIds: ['d'], etiqueta: 'por_imprimir' }));
      const pedidosMeli = [], escritos = [];
      window.fetch = async (u, o) => {
        u = String(u);
        if (u.includes('/etiquetas?')) {
          const ids = new URL(u).searchParams.get('ids').split(','); pedidosMeli.push(ids.length);
          if (ids.includes('500003')) return new Response(JSON.stringify({ error: 'Unable to print labels' }), { status: 502 });
          return new Response(ids.map(i => `^XA^FD${i}^XZ`).join('\n'));
        }
        if (u.includes('/default?type=printer')) return new Response(JSON.stringify({ uid: 'Z1', name: 'ZD230' }));
        if (u.endsWith('/write')) { escritos.push(JSON.parse(o.body).data); return new Response(''); }
        return new Response('{}');
      };
      const toasts = []; window.showToast = (m, t) => toasts.push([m, t]);
      await Planilla._test.etiquetas(ships);
      const impresas = Planilla._test.data.filter(x => x.etiqImpresa).map(x => x.shipmentId);
      return { pedidosMeli, escritos: escritos.map(e => (e.match(/\^FD(\d+)/g) || []).length), toasts, impresas };
    });
    assert.deepEqual(r.pedidosMeli, [10, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2], 'tanda de 10 rechazada → de a una; después la tanda de 2');
    assert.deepEqual(r.escritos, [9, 2], 'a la Zebra en 2 envíos: las 9 buenas de la primera tanda y las 2 de la segunda');
    assert.equal(r.impresas.length, 11);
    assert.ok(!r.impresas.includes('500003'), 'la que falló no queda como impresa');
    assert.match(r.toasts[0][0], /11 etiquetas enviadas a ZD230 · 1 no salió \(venta 200003\): Unable to print labels/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Impresión a distancia con una que falla: la PC de la Zebra imprime las demás y el celu marca solo esas', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    // PC de la Zebra
    await preparar(page);
    const s = await page.evaluate(async () => {
      window.__escrito = {};
      window.fetch = async (u, o) => {
        u = String(u);
        if (u.includes('/etiquetas?')) { const ids = new URL(u).searchParams.get('ids').split(','); return ids.includes('222') ? new Response(JSON.stringify({ error: 'Unable to print labels' }), { status: 502 }) : new Response(ids.map(i => `^XA^FD${i}^XZ`).join('\n')); }
        if (u.endsWith('/default?type=printer')) return new Response(JSON.stringify({ uid: 'Z1', name: 'ZD230' }));
        if (u.endsWith('/write')) return new Response('');
        return new Response('{}');
      };
      const toasts = []; window.showToast = (m, t) => toasts.push([m, t]);
      await Planilla._test.procesarCola([{ id: 'J9', ships: ['111', '222', '333'], estado: 'pendiente', creado: Date.now() - 10e3, por: 'Vero' }]);
      return { doc: window.__escrito['impresiones/J9'], toasts };
    });
    assert.equal(s.doc.estado, 'impresa');
    assert.deepEqual(s.doc.impresas, ['111', '333']);
    assert.deepEqual(s.doc.errores, ['222: Unable to print labels']);
    assert.match(s.toasts[0][0], /2 etiquetas de Vero a la Zebra · 1 no salió/);
    // El celu que lo pidió: recibe la respuesta y marca solo las que salieron
    const c = await page.evaluate(async (doc) => {
      localStorage.removeItem('ss_estacion_zebra');
      Planilla._test.guardarCon(async () => {});
      Planilla._test.data = ['111', '222', '333'].map((sh, i) => ({ id: 'x' + i, ventaId: 'V' + i, shipmentId: sh, sku: 'S' + i, titulo: 'T', unidades: 1, deposito: 'Soler', depIds: ['d'], etiqueta: 'por_imprimir' }));
      const toasts = []; window.showToast = (m, t) => toasts.push([m, t]);
      const antes = window.__snaps.length;
      await Planilla._test.etiquetas(['111', '222', '333']);
      const snap = window.__snaps.slice(antes).find(x => typeof x.ref === 'string' && x.ref.startsWith('impresiones/'));
      snap.ok({ data: () => doc });
      return { marcadas: Planilla._test.data.filter(x => x.etiqImpresa).map(x => x.shipmentId), toast: toasts[toasts.length - 1] };
    }, s.doc);
    assert.deepEqual(c.marcadas, ['111', '333']);
    assert.match(c.toast[0], /Impresas en la Zebra: 2 · 1 no salió: Unable to print labels/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Etiquetas: si la Zebra se corta a la mitad, quedan impresas las que salieron y el resto se descarga', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await preparar(page);
    const r = await page.evaluate(async () => {
      const ships = Array.from({ length: 25 }, (_, i) => String(700000 + i));
      Planilla._test.guardarCon(async () => {});
      Planilla._test.data = ships.map((sh, i) => ({ id: 'r' + i, ventaId: 'V' + i, shipmentId: sh, sku: 'S' + i, titulo: 'T', unidades: 1, deposito: 'Soler', depIds: ['d'], etiqueta: 'por_imprimir' }));
      let writes = 0; const descargas = [];
      window.fetch = async (u, o) => {
        u = String(u);
        if (u.includes('/etiquetas?')) return new Response(new URL(u).searchParams.get('ids').split(',').map(i => `^XA^FD${i}^XZ`).join('\n'));
        if (u.endsWith('/default?type=printer')) return new Response(JSON.stringify({ uid: 'Z1', name: 'ZD230' }));
        if (u.endsWith('/write')) { writes++; return writes === 2 ? new Response('error', { status: 500 }) : new Response(''); }
        return new Response('{}');
      };
      const toasts = []; window.showToast = (m, t) => toasts.push([m, t]);
      const origClick = HTMLAnchorElement.prototype.click, origURL = URL.createObjectURL; let blob = null;
      URL.createObjectURL = b => { blob = b; return 'blob:x'; };
      HTMLAnchorElement.prototype.click = function () { descargas.push(this.download); };
      await Planilla._test.etiquetas(ships);
      HTMLAnchorElement.prototype.click = origClick; URL.createObjectURL = origURL;
      const txt = blob ? await blob.text() : '';
      return { writes, descargas: descargas.length, enArchivo: (txt.match(/\^FD(\d+)/g) || []).length, impresas: Planilla._test.data.filter(x => x.etiqImpresa).length, toast: toasts[0][0] };
    });
    assert.equal(r.writes, 2, 'para en la tanda que falla');
    assert.equal(r.descargas, 1);
    assert.equal(r.enArchivo, 15, 'en el archivo van las 15 que no salieron (no las 10 ya impresas)');
    assert.equal(r.impresas, 25, 'las impresas + las descargadas (MeLi las da por impresas al bajarlas)');
    assert.match(r.toast, /Se imprimieron 10; la Zebra no tomó la impresión/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Flex: al imprimir la etiqueta se le manda el mensaje al comprador una sola vez (no a los que no son Flex)', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await preparar(page);
    const r = await page.evaluate(async () => {
      const mensajes = [];
      window.fetch = async (u, o) => {
        u = String(u);
        if (u.includes('/etiquetas?')) return new Response('^XA^XZ');
        if (u.endsWith('/default?type=printer')) return new Response(JSON.stringify({ uid: 'Z1', name: 'ZD230' }));
        if (u.endsWith('/write')) return new Response('');
        if (u.endsWith('/flex/mensaje')) {
          const v = JSON.parse(o.body).venta; mensajes.push(v);
          if (v === '300') return new Response(JSON.stringify({ ok: false, pack_id: '300', definitivo: true, error: 'moderado: duplicado' }));
          return new Response(JSON.stringify({ ok: true, pack_id: v }));
        }
        return new Response('{}');
      };
      const toasts = []; window.showToast = (m, t) => toasts.push([m, t]);
      const guardados = []; Planilla._test.guardarCon(async () => { guardados.push(1); });
      const base = { unidades: 1, deposito: 'Soler', sector: 'S1', sinUbicar: false, depIds: ['d'], checked: false, etiqueta: 'por_imprimir' };
      const flex = { logistic_type: 'self_service', destino: null };
      Planilla._test.data = [
        { ...base, id: 'a', sku: 'A', titulo: 'Flex 1', shipmentId: '111', ventaId: '100', despacho: flex },
        { ...base, id: 'b', sku: 'B', titulo: 'Flex 1 (misma venta)', shipmentId: '111', ventaId: '100', despacho: flex },
        { ...base, id: 'c', sku: 'C', titulo: 'Colecta', shipmentId: '222', ventaId: '200', despacho: { logistic_type: 'cross_docking' } },
        { ...base, id: 'e', sku: 'E', titulo: 'Flex moderado', shipmentId: '333', ventaId: '300', despacho: flex },
      ];
      renderPlanilla();
      await Planilla._test.etiquetas(['111', '222', '333']);
      await new Promise(res => setTimeout(res, 50));
      const primera = mensajes.slice();
      await Planilla._test.etiquetas(['111', '333']); // reimpresión
      await new Promise(res => setTimeout(res, 50));
      return { primera, total: mensajes.length, toasts: toasts.map(t => t[0]), estados: Planilla._test.data.map(r => r.msgFlex || null) };
    });
    assert.deepEqual(r.primera, ['100', '300'], 'una vez por venta Flex; la colecta no');
    assert.equal(r.total, 2, 'al reimprimir no se vuelve a mandar');
    assert.ok(r.toasts.some(t => /Se le avisó al comprador/.test(t)));
    assert.ok(r.toasts.some(t => /No se pudo mandar el mensaje Flex: moderado/.test(t)));
    assert.deepEqual(r.estados, ['enviado', 'enviado', null, 'rechazado']);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
