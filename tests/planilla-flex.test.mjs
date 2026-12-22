import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { abrirApp } from './harness.mjs';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');

test('Planilla: los Flex muestran la dirección de entrega (solo los Flex, pedida con la sesión de la app)', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'planilla.js') });
    await page.evaluate(() => iniciarPlanilla());
    const r = await page.evaluate(async () => {
      currentUser = { getIdToken: async () => 'TOKEN' };
      const pedidos = [];
      window.fetch = async (u, o) => {
        pedidos.push({ u: String(u), auth: o && o.headers && o.headers.authorization });
        return new Response(JSON.stringify({ envios: {
          S1: { logistic_type: 'self_service', expected_date: null, destino: { calle: 'Av. Rivadavia 1234 <b>', barrio: 'Flores', ciudad: 'Capital Federal', provincia: 'Capital Federal', cp: '1406', referencia: 'Timbre 3B', recibe: 'Juan P', lat: -34.6, lon: -58.4 } },
          S2: { logistic_type: 'cross_docking', expected_date: null },
        } }));
      };
      let guardados = 0; Planilla._test.guardarCon(async () => { guardados++; });
      const base = { unidades: 1, deposito: 'Soler', sector: 'S1', sinUbicar: false, depIds: ['d'], checked: false, ventaId: '200' };
      Planilla._test.data = [
        { ...base, id: 'a', sku: 'A', titulo: 'Zapatilla Asics Gel Kayano (Flex sin dirección todavía)', shipmentId: 'S1', despacho: { logistic_type: 'self_service', expected_date: null } },
        { ...base, id: 'b', sku: 'B', titulo: 'Colecta', shipmentId: 'S2', despacho: { logistic_type: 'cross_docking', expected_date: null } },
      ];
      await Planilla._test.cargarDespachos();
      renderPlanilla();
      const bloques = [...document.querySelectorAll('#planillaList .pl-destino')];
      let copiado = null;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { copiado = t; } } });
      const btn = document.querySelector('#planillaList .pl-destino .pl-copiar');
      await planillaCopiarCalle('a', btn);
      const btnTxt = btn.textContent;
      const segunda = pedidos.length; await Planilla._test.cargarDespachos();
      // queda marcado (y guardado) como copiado; se puede volver a copiar
      renderPlanilla();
      const btn2 = document.querySelector('#planillaList .pl-destino .pl-copiar');
      const g0 = guardados; copiado = null; await planillaCopiarCalle('a', btn2);
      const marca = { despues: btn2.textContent, marcada: Planilla._test.data[0].copiado, recopia: !!copiado, guardaOtraVez: guardados - g0 };
      return { marca, copiado: copiado || null, btnTxt, pedidos, repite: pedidos.length - segunda, n: bloques.length, html: bloques[0] && bloques[0].innerHTML, texto: bloques[0] && bloques[0].textContent, link: bloques[0] && bloques[0].querySelector('a').href };
    });
    assert.equal(r.pedidos.length, 1);
    assert.match(r.pedidos[0].u, /\/envios\/despacho\?ids=S1$/, 'pide de nuevo solo el Flex que no tenía dirección');
    assert.equal(r.pedidos[0].auth, 'Bearer TOKEN', 'manda la sesión para que el Worker entregue la dirección');
    assert.equal(r.repite, 0, 'con la dirección ya guardada no la vuelve a pedir');
    assert.equal(r.n, 1, 'solo el Flex muestra dirección');
    assert.match(r.texto, /Av\. Rivadavia 1234 <b> · Flores, Capital Federal, CP 1406/);
    assert.match(r.texto, /Timbre 3B/); assert.match(r.texto, /Recibe: Juan P/);
    assert.match(r.html, /1234 &lt;b&gt;/, 'escapa lo que escribe el comprador');
    assert.equal(r.link, 'https://www.google.com/maps/search/?api=1&query=-34.6%2C-58.4');
    assert.equal(r.copiado, '📍 *Av. Rivadavia 1234 <b>* · Flores, Capital Federal, CP 1406\n📦 Producto: Zapatilla\n📝 Referencia: Timbre 3B\n👤 Recibe: Juan P', 'copia como se ve, con la calle en negrita para WhatsApp');
    assert.equal(r.btnTxt, '✅ Copiado');
    assert.deepEqual(r.marca, { despues: '✅ Copiado', marcada: true, recopia: true, guardaOtraVez: 0 });
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Planilla Flex: tipo de producto a partir del título de MeLi', async () => {
  const { page, errores, cerrar } = await abrirApp();
  try {
    await page.addScriptTag({ path: resolve(raiz, 'planilla.js') });
    await page.evaluate(() => iniciarPlanilla());
    const r = await page.evaluate(() => ['Zapatillas Nike Pegasus 41 Hombre', 'Botines Adidas Predator Club FxG', 'Pelota De Fútbol Penalty', 'Ojotas Havaianas Top', 'Tubo De Pelotas Wilson x3', 'Medias Nike Pack x3', 'Mochila Asics', 'Raqueta Babolat Pure Drive', 'Combo Zapatilla + Medias', 'Termo Stanley', 'Crocs Classic Clog', 'Malla Enteriza Speedo', 'Antiparras Speedo', ''].map(t => Planilla._test.tipo(t)));
    assert.deepEqual(r, ['Zapatilla', 'Botín', 'Pelota', 'Ojota', 'Pelota', 'Medias', 'Mochila', 'Raqueta', 'Zapatilla', 'Termo', 'Sueco', 'Malla', 'Antiparras', '']);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Planilla: etiquetas y planilla ya impresas pasan a "Reimprimir" (como en MeLi)', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'planilla.js') });
    await page.evaluate(() => iniciarPlanilla());
    const r = await page.evaluate(() => {
      let guardados = 0; Planilla._test.guardarCon(async () => { guardados++; });
      const base = { unidades: 1, deposito: 'Soler', sector: 'S1', sinUbicar: false, depIds: ['d'], checked: false, ventaId: '200', etiqueta: 'por_imprimir' };
      Planilla._test.data = [
        { ...base, id: 'a', sku: 'A', titulo: 'Zapa A', shipmentId: 'S1', etiqImpresa: true },
        { ...base, id: 'b', sku: 'B', titulo: 'Zapa B', shipmentId: 'S2' },
      ];
      renderPlanilla();
      const botones = () => [...document.querySelectorAll('#planillaList .pl-etiq')].map(b => b.textContent.trim());
      const imp = () => document.getElementById('planillaBtnImprimir').textContent;
      const antes = { filas: botones(), planilla: imp() };
      window.open = () => ({ document: { write() {}, close() {} }, focus() {}, print() {}, close() {} });
      imprimirPlanilla();
      renderPlanilla();
      return { antes, despues: imp(), marcadas: Planilla._test.data.map(x => !!x.impPlanilla), guardados };
    });
    assert.deepEqual(r.antes.filas, ['🏷️ Reimprimir', '🏷️ Imprimir']);
    assert.match(r.antes.planilla, /^🖨️ Imprimir/);
    assert.match(r.despues, /^🖨️ Reimprimir/);
    assert.deepEqual(r.marcadas, [true, true]);
    assert.ok(r.guardados >= 1, 'queda guardado para todos los aparatos');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Planilla: filtrar por horizontales/verticales y planta (PA/PB), y ordenar por módulos', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'planilla.js') });
    await page.evaluate(() => iniciarPlanilla());
    const r = await page.evaluate(() => {
      Planilla._test.guardarCon(async () => {});
      const base = { unidades: 1, deposito: 'Soler', sinUbicar: false, depIds: ['d'], checked: false };
      Planilla._test.data = [
        { ...base, id: 'a', sku: 'A', titulo: 'A', sector: '2H-PB-M1A-E2' },
        { ...base, id: 'b', sku: 'B', titulo: 'B', sector: '1V-PA-M2B-E1' },
        { ...base, id: 'c', sku: 'C', titulo: 'C', sector: '1H-PB-M3A-E3 + 4A-E2' },
        { ...base, id: 'd', sku: 'D', titulo: 'D', sector: '6H-PA-M1A-E1' },
        { ...base, id: 'f', sku: 'F', titulo: 'F', sector: '1H-PA-M1A-E1' },
        { ...base, id: 'e', sku: 'E', titulo: 'E', sector: '—' },
      ];
      renderPlanilla();
      const ops = id => [...document.getElementById(id).options].map(o => o.textContent);
      const ids = () => Planilla._test.filtradas().map(x => x.id).join('');
      const set = (id, v) => { document.getElementById(id).value = v; renderPlanilla(); };
      const res = { estantes: ops('planillaEstFilter'), plantas: ops('planillaPlantaFilter'), visibles: ['planillaEstFilter', 'planillaPlantaFilter'].map(id => document.getElementById(id).style.display) };
      set('planillaEstFilter', 'V'); res.v = ids();
      set('planillaEstFilter', 'H'); res.h = ids();
      set('planillaPlantaFilter', 'PB'); res.hpb = ids();
      res.boton = document.getElementById('planillaBtnImprimir').textContent;
      set('planillaEstFilter', ''); res.pb = ids();
      set('planillaPlantaFilter', 'PA'); res.pa = ids();
      set('planillaPlantaFilter', '');
      set('planillaOrden', 'modulos'); res.orden = ids();
      return res;
    });
    assert.deepEqual(r.estantes, ['Todos los estantes', 'Horizontales (H)', 'Verticales (V)']);
    assert.deepEqual(r.plantas, ['Todas las plantas', 'Planta Alta (PA)', 'Planta Baja (PB)']);
    assert.deepEqual(r.visibles, ['', '']);
    assert.equal(r.v, 'b');
    assert.equal(r.h, 'acdf');
    assert.equal(r.hpb, 'ac');
    assert.match(r.boton, /Horizontales · Planta Baja/);
    assert.equal(r.pb, 'ac');
    assert.equal(r.pa, 'bdf');
    assert.equal(r.orden, 'fcadbe', 'módulos: 1H (PA y PB), 2H, 6H, después 1V; sin sector al final');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
