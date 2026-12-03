import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { abrirApp } from './harness.mjs';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');
async function abrirDep(opc = {}) {
  const app = await abrirApp(opc);
  await app.page.addScriptTag({ path: resolve(raiz, 'deposito.js') });
  await app.page.evaluate(() => { iniciarDeposito(); Deposito._test.exponer(); });
  return app;
}


const datos = JSON.parse(readFileSync(resolve(raiz, 'deposito-datos.json'), 'utf8'));

test('Depósito: SKU, código interno, nombre y duplicados', async () => {
  const { page, errores, cerrar } = await abrirDep({});
  try {
    const r = await page.evaluate((D) => {
      depDatos = D;
      catalog = { 'HKA1162011BWHT10': { name: 'x', sku: 'HKA1162011BWHT10', barcode: '', canonical: 'HKA1162011BWHT10' } };
      const out = {};
      out.sku = depSkuDe('HKA', '1162011BWHT', '10M');
      out.skuBarra = depSkuDe('hka', '12 34', '35/38');
      out.bc = depBarcodeInterno(59426);
      out.tipo = depTipoDeCat('Calzado / Zapatillas');
      out.tipo2 = depTipoDeCat('Indumentaria / Shorts');
      out.marcaOdoo = depCodigoMarca('Hoka'); out.marcaNueva = depCodigoMarca('Marca Nueva');
      const f = Object.assign(depFormNuevo(), { cat: 'Calzado / Zapatillas', tipoNom: 'Zapatilla', marca: 'Hoka', codMarca: 'HKA', genero: 'Hombre', modelo: 'Bondi 9', colorNom: 'Negra Blanca', cod: '1162011BWHT', talles: { '10': { qty: 2, barcode: '' }, '9': { qty: 1, barcode: '197634739397' } } });
      out.nombre = depNombreDe(f);
      const a = depArmarVariantes(f, 59425);
      out.vars = a.variantes.map(v => [v.talle, v.sku, v.barcode, v.interno, v.qty]); out.prox = a.proxBarcode;
      out.probs = depProblemas(f, a.variantes);
      out.dup = depDuplicado('HKA1162011BWHT10', '');
      out.probsVacio = depProblemas(depFormNuevo(), []).length;
      return out;
    }, datos);
    assert.equal(r.sku, 'HKA1162011BWHT10M');
    assert.equal(r.skuBarra, 'HKA123435' + '38');
    assert.equal(r.bc, '0000000059426');
    assert.equal(r.tipo, 'Zapatilla'); assert.equal(r.tipo2, 'Short');
    assert.equal(r.marcaOdoo, 'HKA'); assert.equal(r.marcaNueva, 'MAR');
    assert.equal(r.nombre, 'Zapatilla Hoka Hombre Bondi 9 Negra Blanca');
    assert.deepEqual(r.vars, [['9', 'HKA1162011BWHT9', '197634739397', false, 1], ['10', 'HKA1162011BWHT10', '0000000059426', true, 2]]);
    assert.equal(r.prox, 59426);
    assert.ok(r.probs.some(p => p.includes('HKA1162011BWHT10 ya existe')), 'detecta SKU que ya está en el catálogo');
    assert.equal(r.dup.sku, true);
    assert.ok(r.probsVacio >= 5);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Depósito: el apartado es solo para admin y no toca stock ni catálogo', async () => {
  const { page, errores, cerrar } = await abrirDep({});
  try {
    const r = await page.evaluate(() => {
      const out = {};
      out.tabOculta = document.getElementById('tabDeposito').style.display === 'none';
      isAdmin = false; switchTab('deposito');
      out.activaSinAdmin = document.getElementById('page-deposito').classList.contains('active');
      isAdmin = true; stockDB = { dep_a: { '1': 3 } }; catalog = {};
      depDatos = null; depPruebaCargada = true;
      out.sinDatos = (renderDeposito(), document.getElementById('depContent').textContent.includes('Cargando'));
      return out;
    });
    assert.equal(r.tabOculta, true);
    assert.equal(r.activaSinAdmin, false, 'sin modo admin no se abre');
    assert.equal(r.sinDatos, true);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Escanear/Consulta: el SKU escrito en minúsculas encuentra el producto', async () => {
  const { page, errores, cerrar } = await abrirDep({});
  try {
    const r = await page.evaluate(async () => {
      catalog = { 'SKE129202WHT5': { name: 'Zapatilla Skechers', sku: 'SKE129202WHT5', barcode: '199025534642', talle: '5', canonical: '199025534642' } };
      depositos = { dep_a: { nombre: 'Soler' } }; stockDB = { dep_a: {} }; depActivo = 'dep_a'; sectorMapDB = {};
      setModo('consulta');
      await processCode('ske129202wht5', false);
      return document.getElementById('srh').textContent;
    });
    assert.ok(!/no encontrado/i.test(r), 'encontró el producto: ' + r);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Escanear/Consulta: un SKU base sin talle muestra los talles disponibles', async () => {
  const { page, errores, cerrar } = await abrirDep({});
  try {
    const r = await page.evaluate(async () => {
      const mk = (t) => ({ name: 'Zapatilla Skechers', sku: 'SKE129202WHT' + t, barcode: '1990' + t, talle: t, canonical: '1990' + t });
      catalog = {}; for (const t of ['10', '5', '6']) { const e = mk(t); catalog[e.canonical] = e; catalog[e.sku] = e; }
      depositos = { dep_a: { nombre: 'Soler' } }; stockDB = { dep_a: { '19905': 3 } }; depActivo = 'dep_a'; sectorMapDB = {};
      setModo('consulta');
      await processCode('ske129202wht', false);
      const botones = [...document.querySelectorAll('#srb button')].map(b => b.textContent.trim());
      return { head: document.getElementById('srh').textContent, botones };
    });
    assert.match(r.head, /SKU base/);
    assert.deepEqual(r.botones, ['5 · stock 3', '6 · stock 0', '10 · stock 0']);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Depósito: si no se pueden cargar las listas, no reintenta en bucle', async () => {
  const { page, errores, cerrar } = await abrirDep({});
  try {
    const r = await page.evaluate(async () => {
      isAdmin = true; depDatos = null; depPruebaCargada = true;
      let n = 0; const f = window.fetch; window.fetch = (u, o) => { if (String(u).includes('deposito-datos')) { n++; return Promise.reject(new Error('sin red')); } return f(u, o); };
      renderDeposito();
      await new Promise(r => setTimeout(r, 800));
      window.fetch = f;
      return { n, texto: document.getElementById('depContent').textContent };
    });
    assert.equal(r.n, 1, 'un solo intento de carga');
    assert.match(r.texto, /No se pudieron cargar/);
    assert.deepEqual(errores.filter(e => !/sin red/.test(e)), []);
  } finally { await cerrar(); }
});

test('Depósito: con − / + en el primer depósito el otro recibe lo que sobra', async () => {
  const { page, errores, cerrar } = await abrirDep({});
  try {
    const r = await page.evaluate(() => {
      depositos = { dep_a: { id: 'dep_a', nombre: 'Soler' }, dep_b: { id: 'dep_b', nombre: 'Local' } };
      const x = { qty: 12, barcode: '' };
      const out = {};
      out.inicial = depRepartoDe(x, 12);
      depForm = Object.assign(depFormNuevo(), { talles: { '9': x } });
      for (let i = 0; i < 4; i++) depRep('9', -1);
      out.tras4 = depRepartoDe(x, 12);
      depRep('9', 1);
      out.tras1mas = depRepartoDe(x, 12);
      for (let i = 0; i < 20; i++) depRep('9', -1);
      out.piso = depRepartoDe(x, 12);
      for (let i = 0; i < 20; i++) depRep('9', 1);
      out.techo = depRepartoDe(x, 12);
      out.sinTocar = depRepartoDe({ qty: 5 }, 5);
      out.achica = depRepartoDe({ reparto: 8 }, 5); // bajar el total recorta lo del primero
      return out;
    });
    assert.deepEqual(r.inicial, { dep_a: 12, dep_b: 0 });
    assert.deepEqual(r.tras4, { dep_a: 8, dep_b: 4 });
    assert.deepEqual(r.tras1mas, { dep_a: 9, dep_b: 3 });
    assert.deepEqual(r.piso, { dep_a: 0, dep_b: 12 });
    assert.deepEqual(r.techo, { dep_a: 12, dep_b: 0 });
    assert.deepEqual(r.sinTocar, { dep_a: 5, dep_b: 0 });
    assert.deepEqual(r.achica, { dep_a: 5, dep_b: 0 });
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Depósito: "Características" queda abierta después de elegir un valor', async () => {
  const { page, errores, cerrar } = await abrirDep({});
  try {
    const r = await page.evaluate(async () => {
      isAdmin = true; depDatos = { marcas: {}, genero: [], color: ['Negro'], matp: [], suela: [], inter: [], origen: [], disc: [], talle: ['9'], cats: [] };
      depPruebaCargada = true; depositos = { dep_a: { id: 'dep_a', nombre: 'Soler' } }; depForm = depFormNuevo();
      renderDeposito();
      const d = () => document.querySelector('#depContent details');
      const out = { inicio: d().open };
      d().open = true; await new Promise(r => setTimeout(r, 50));
      depSet('color', 'Negro'); // dispara un redibujado completo
      out.trasElegir = d().open;
      out.guardado = localStorage.getItem('ss_dep_carac');
      d().open = false; await new Promise(r => setTimeout(r, 50));
      depSet('color', ''); out.trasCerrar = d().open;
      return out;
    });
    assert.equal(r.inicio, false);
    assert.equal(r.trasElegir, true);
    assert.equal(r.guardado, '1');
    assert.equal(r.trasCerrar, false);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Depósito: borrador de publicación de MeLi', async () => {
  const { page, errores, cerrar } = await abrirDep({});
  try {
    const r = await page.evaluate(() => {
      depDatos = { marcas: { Hoka: 'HKA' }, genero: [], color: [], matp: [], suela: [], inter: [], origen: [], disc: [], talle: ['9', '10'], cats: [] };
      const f = Object.assign(depFormNuevo(), { cat: 'Calzado / Zapatillas', tipoNom: 'Zapatilla', marca: 'Hoka', codMarca: 'HKA', genero: 'Hombre', modelo: 'Bondi 9', colorNom: 'Negra Blanca', cod: '1162011BWHT', precio: '150000', talles: { '9': { qty: 2, barcode: '197634739397' }, '10': { qty: 1, barcode: '' } } });
      const v = depArmarVariantes(f, 59425).variantes;
      const b = depBorradorMeli(f, v);
      return { title: b.title, price: b.price, total: b.available_quantity, nvar: b.variations.length, gtin9: b.variations[0].attributes.map(a => a.id), gtin10: b.variations[1].attributes.map(a => a.id), probs: depProblemasMeli(b), largo: depBorradorMeli(Object.assign({}, f, { titulo: 'x'.repeat(80) }), v).title.length };
    });
    assert.equal(r.title, 'Zapatilla Hoka Hombre Bondi 9 Negra Blanca');
    assert.equal(r.price, 150000); assert.equal(r.total, 3); assert.equal(r.nvar, 2);
    assert.deepEqual(r.gtin9, ['SELLER_SKU', 'GTIN']);
    assert.deepEqual(r.gtin10, ['SELLER_SKU'], 'el código interno no se manda como GTIN');
    assert.ok(r.probs.some(p => p.includes('sin código de barras del fabricante')));
    assert.equal(r.largo, 60);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Modo Único: manda al sector de únicos solo los de 1 unidad y no toca el stock', async () => {
  const { page, errores, cerrar } = await abrirDep({});
  try {
    const r = await page.evaluate(async () => {
      const mk = (k) => ({ name: 'Zapatilla ' + k, sku: 'SKU' + k, barcode: k, talle: '9', canonical: k });
      catalog = { A1: mk('A1'), A2: mk('A2') };
      depositos = { dep_a: { id: 'dep_a', nombre: 'Soler' } }; depActivo = 'dep_a';
      stockDB = { dep_a: { A1: 1, A2: 3 } };
      sectoresDB = { dep_a: { s1: { id: 's1', nombre: 'Rack 1', codigo: 'SEC-1' }, su: { id: 'su', nombre: 'Únicos', codigo: 'SEC-U' } } };
      sectorMapDB = { dep_a: { A1: 's1', A2: 's1' } };
      const out = {};
      setModo('unico');
      await processCode('A1', false);
      out.sinConfig = document.getElementById('srh').textContent;
      sectorUnicoDB = { dep_a: 'su' };
      setModo('unico');
      out.desc = document.getElementById('modoDesc').textContent;
      await processCode('A1', false);
      out.uno = { sector: sectorMapDB.dep_a.A1, stock: stockDB.dep_a.A1, head: document.getElementById('srh').textContent };
      await processCode('A2', false);
      out.varios = { sector: sectorMapDB.dep_a.A2, stock: stockDB.dep_a.A2, head: document.getElementById('srh').textContent };
      enviarAUnicoIgual();
      out.forzado = { sector: sectorMapDB.dep_a.A2, stock: stockDB.dep_a.A2 };
      return out;
    });
    assert.match(r.sinConfig, /Falta el sector de únicos/);
    assert.match(r.desc, /Únicos/);
    assert.deepEqual(r.uno, { sector: 'su', stock: 1, head: '⭐ Enviado a únicos' });
    assert.deepEqual(r.varios, { sector: 's1', stock: 3, head: '⚠️ No es un único' });
    assert.deepEqual(r.forzado, { sector: 'su', stock: 3 });
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Depósito: color y título arrancan cada palabra con mayúscula', async () => {
  const { page, errores, cerrar } = await abrirDep({});
  try {
    const r = await page.evaluate((D) => {
      depDatos = D; depPruebaCargada = true; isAdmin = true;
      depForm = depFormNuevo(); renderDeposito();
      const out = {};
      const color = document.querySelector('input[placeholder="Negra Blanca"]');
      color.value = 'negro con blanco'; color.dispatchEvent(new Event('input', { bubbles: true }));
      out.color = color.value; out.form = depForm.colorNom;
      const tit = [...document.querySelectorAll('input')].find(i => i.getAttribute('oninput') && i.getAttribute('oninput').includes("'titulo'"));
      tit.value = 'zapatilla hoka  bondi 9'; tit.dispatchEvent(new Event('input', { bubbles: true }));
      out.titulo = tit.value; out.formTit = depForm.titulo;
      out.mix = depMayus('ñandú azul-rojo ÁGIL');
      return out;
    }, datos);
    assert.equal(r.color, 'Negro Con Blanco'); assert.equal(r.form, 'Negro Con Blanco');
    assert.equal(r.titulo, 'Zapatilla Hoka  Bondi 9'); assert.equal(r.formTit, 'Zapatilla Hoka  Bondi 9');
    assert.equal(r.mix, 'Ñandú Azul-rojo ÁGIL');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Depósito: marca con código de fábrica distinto por talle', async () => {
  const { page, errores, cerrar } = await abrirDep({});
  try {
    const r = await page.evaluate((D) => {
      depDatos = D; catalog = {};
      const f = Object.assign(depFormNuevo(), { cat: 'Calzado / Zapatillas', tipoNom: 'Zapatilla', marca: 'Nike', codMarca: 'NIK', genero: 'Hombre', modelo: 'Pegasus', colorNom: 'Negra', codTalle: true, talles: { '9': { qty: 1, barcode: '195244000019' }, '10': { qty: 1, barcode: '' } } });
      const a = depArmarVariantes(f, 100);
      const sinCod = depProblemas(f, a.variantes);
      f.talles['10'].barcode = '195244000026';
      const b = depArmarVariantes(f, 100);
      return { skus: b.variantes.map(v => v.sku), sinCod, ok: depProblemas(f, b.variantes) };
    }, datos);
    assert.deepEqual(r.skus, ['NIK195244000019', 'NIK195244000026']);
    assert.ok(r.sinCod.some(p => /código de barras de algún talle/.test(p)));
    assert.ok(!r.ok.some(p => /código de barras de algún talle/.test(p)));
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Depósito: los talles se ordenan 7, 7M, 8, 8M… y las letras de XS a XXL', async () => {
  const { page, errores, cerrar } = await abrirDep({});
  try {
    const r = await page.evaluate(() => ({
      num: ['9M', '8', '7M', '10', '7', '9', '8M', '10M'].sort(depTalleCmp),
      mix: ['XL', 'S', '35/38', 'C10', '38', 'M', 'XXL', '37.5', 'XS', 'C8', 'Unico'].sort(depTalleCmp)
    }));
    assert.deepEqual(r.num, ['7', '7M', '8', '8M', '9', '9M', '10', '10M']);
    assert.deepEqual(r.mix, ['37.5', '38', '35/38', 'XS', 'S', 'M', 'XL', 'XXL', 'C8', 'C10', 'Unico']);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Planilla: orden por sector y la impresión puede ignorar el filtro de depósito', async () => {
  const { page, errores, cerrar } = await abrirDep({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'planilla.js') });
    await page.evaluate(() => iniciarPlanilla());
    const r = await page.evaluate(() => {
      Planilla._test.data = [
        { sku: 'A', titulo: 'Zeta', unidades: 1, deposito: 'Soler (5)', sector: '3H-PA-M2B-E3', depIds: ['dep_a'] },
        { sku: 'B', titulo: 'Beta', unidades: 1, deposito: 'Local (1)', sector: '—', depIds: ['dep_b'] },
        { sku: 'C', titulo: 'Alfa', unidades: 1, deposito: 'Soler (2)', sector: '2H-PA-M1A-E2', depIds: ['dep_a'] },
        { sku: 'D', titulo: 'Mu', unidades: 1, deposito: 'Soler (2)', sector: '10H-PA-M1A-E2', depIds: ['dep_a'] }
      ];
      renderPlanilla();
      document.getElementById('planillaOrden').value = 'sector';
      document.getElementById('planillaDepFilter').innerHTML += '<option value="dep_a">Soler</option>';
      document.getElementById('planillaDepFilter').value = 'dep_a';
      return { sector: Planilla._test.filtradas().map(x => x.sku), todo: Planilla._test.filtradas(true).map(x => x.sku) };
    });
    assert.deepEqual(r.sector, ['C', 'A', 'D']);
    assert.deepEqual(r.todo, ['C', 'A', 'D', 'B'], 'sin sector va al final y el filtro de depósito se ignora');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
