import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { abrirApp } from './harness.mjs';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');

test('Factura: del texto de una factura electrónica saca número, fecha, proveedor y productos del catálogo', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'factura-ingreso.js') });
    const r = await page.evaluate(() => {
      const renglones = [
        'DISTRIBUIDORA DEPORTIVA SUR S.A.  FACTURA A',
        'Razón Social: DISTRIBUIDORA DEPORTIVA SUR S.A.  Punto de Venta: 00003   Comp. Nro: 00012345',
        'CUIT: 30-71234567-8  Fecha de Emisión: 15/12/2026',
        'Código  Producto / Servicio  Cantidad  U. Medida  Precio Unit.  Subtotal',
        '198605841095  Zapatilla Bondi 9 Gris Celeste T10  2,00  unidades  150.000,00  300.000,00',
        '198605841033  Zapatilla Bondi 9 Gris Celeste T9  1,00  unidades  150.000,00  150.000,00',
        'HKA1162011FDNV10  Zapatilla Bondi 9 Gris Celeste T10  1,00  unidades  150.000,00  150.000,00',
        'XX-999  Medias deportivas pack x3  6,00  unidades  8.000,00  48.000,00',
        'Subtotal: $ 648.000,00', 'IVA 21%: $ 136.080,00', 'Importe Total: $ 784.080,00',
      ];
      const cat = {
        '198605841095': { name: 'Zapatilla Hoka Hombre Bondi 9 Gris Celeste', talle: '10', canonical: 'B10', sku: 'HKA1162011FDNV10' },
        'HKA1162011FDNV10': { name: 'Zapatilla Hoka Hombre Bondi 9 Gris Celeste', talle: '10', canonical: 'B10', sku: 'HKA1162011FDNV10' },
        '198605841033': { name: 'Zapatilla Hoka Hombre Bondi 9 Gris Celeste', talle: '9', canonical: 'B9', sku: 'HKA1162011FDNV9' },
      };
      const a = FacturaIngreso.analizar(renglones, cat, []);
      const b = FacturaIngreso.analizar(renglones, cat, ['Deportiva Sur']); // si el proveedor ya está en la lista, se usa ese nombre
      return { a, provConocido: b.proveedor };
    });
    assert.equal(r.a.factura, '00003-00012345');
    assert.equal(r.a.fecha, '2026-12-15');
    assert.equal(r.a.proveedor, 'DISTRIBUIDORA DEPORTIVA SUR S.A.');
    assert.equal(r.provConocido, 'Deportiva Sur');
    assert.deepEqual(r.a.items, [{ nombre: 'Zapatilla Hoka Hombre Bondi 9 Gris Celeste', talles: [
      { talle: '10', key: 'B10', sku: 'HKA1162011FDNV10', esperado: 3 },
      { talle: '9', key: 'B9', sku: 'HKA1162011FDNV9', esperado: 1 }] }]);
    assert.equal(r.a.nuevos.length, 1);                     // lo que no está en el catálogo queda como ingreso nuevo
    assert.match(r.a.nuevos[0].nombre, /Medias Deportivas/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Factura: el archivo se guarda en pedazos en Firestore y se recupera igual', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'factura-ingreso.js') });
    const r = await page.evaluate(async () => {
      const docs = {};
      const fb = { db: {}, doc: (db, ...p) => p.join('/'), setDoc: async (k, d) => { docs[k] = JSON.parse(JSON.stringify(d)); },
        getDoc: async k => ({ exists: () => k in docs, data: () => docs[k] }), deleteDoc: async k => { delete docs[k]; } };
      const datos = new Uint8Array(1700 * 1024); for (let i = 0; i < datos.length; i++) datos[i] = (i * 31) % 256; // ~1,7 MB
      const file = new File([datos], 'factura.pdf', { type: 'application/pdf' });
      const meta = await FacturaIngreso.subir(fb, 'arch1', 'ing1', file, 'Tomi');
      const partes = Object.keys(docs).filter(k => k.startsWith('ingresos_archivos/arch1/partes/')).length;
      const blob = await FacturaIngreso.bajar(fb, 'arch1');
      const vuelta = new Uint8Array(await blob.arrayBuffer());
      const igual = vuelta.length === datos.length && vuelta.every((v, i) => v === datos[i]);
      await FacturaIngreso.borrar(fb, 'arch1');
      return { meta, partes, igual, tipo: blob.type, quedan: Object.keys(docs).length };
    });
    assert.equal(r.meta.nombre, 'factura.pdf');
    assert.ok(r.partes >= 3, 'se partió en varios documentos');
    assert.equal(r.igual, true);
    assert.equal(r.tipo, 'application/pdf');
    assert.equal(r.quedan, 0, 'al borrar no queda nada');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Ingresos: adjuntar la factura, completar el ingreso con lo leído y guardarlo con el archivo', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'factura-ingreso.js') });
    await page.addScriptTag({ path: resolve(raiz, 'ingresos.js') });
    const r = await page.evaluate(async () => {
      const docs = {};
      const fb = { db: {}, doc: (db, ...p) => p.join('/'), setDoc: async (k, d) => { docs[k] = JSON.parse(JSON.stringify(d)); },
        getDoc: async k => ({ exists: () => k in docs, data: () => docs[k] }), deleteDoc: async k => { delete docs[k]; },
        collection: (db, c) => c, query: (...a) => a, where: () => 0, orderBy: () => 0, limit: () => 0, onSnapshot: () => () => {}, serverTimestamp: () => 0, arrayUnion: (...v) => v };
      const cat = { '7790000000010': { name: 'Zapatilla X', talle: '10', canonical: 'E10', sku: 'X10', barcode: '7790000000010' }, '7790000000009': { name: 'Zapatilla X', talle: '9', canonical: 'E9', sku: 'X9', barcode: '7790000000009' } };
      // la lectura del PDF se simula (acá no hay lector de PDF)
      const leerReal = FacturaIngreso.leer;
      FacturaIngreso.leer = async (file, c) => FacturaIngreso.analizar(['Punto de Venta: 00002 Comp. Nro: 00000077', 'Fecha de Emisión: 01/12/2026', 'Razón Social: PROV SA', '7790000000010  Zapa  2,00  u  10,00  20,00', '7790000000009  Zapa  1,00  u  10,00  10,00', '6  UN  TPOLW2615C37  ZAP. TENIS POINT LADY 37 EU  1,00  108.747,00  Dto:  10,00  %  293.616,90'], c, []);
      window.FORZAR_PRUEBA = true; // la función está solo en Prueba
      document.body.insertAdjacentHTML('beforeend', '<div id="ingContent"></div>');
      Ingresos.iniciar({ fb: () => fb, esc: s => String(s == null ? '' : s), toast: () => {}, nombre: () => 'Tomi', isAdmin: () => false,
        depositos: () => ({ d1: { nombre: 'Soler' } }), catalog: () => cat, stockEn: () => 0, user: () => ({ uid: 'U' }), worker: () => '', puede: () => true });
      const F = Ingresos._factura;
      F.nuevo();
      await F.elegirArchivo(new File([new Uint8Array([37, 80, 68, 70])], 'fac.pdf', { type: 'application/pdf' }));
      const resumen = document.getElementById('ingContent').textContent.replace(/\s+/g, ' ');
      F.aplicarLectura();
      const a = F.actual;
      const antes = { factura: a.factura, proveedor: a.proveedor, fecha: a.fecha, items: a.items.map(it => [it.tipo, it.nombre, it.talles.map(t => [t.talle, t.esperado])]) };
      document.querySelector('[data-ia="guardar"]').click();
      await new Promise(res => setTimeout(res, 300));
      const ing = Object.entries(docs).find(([k]) => k.startsWith('ingresos/'));
      FacturaIngreso.leer = leerReal;
      return { resumen, antes, guardado: ing && ing[1], archivos: Object.keys(docs).filter(k => k.startsWith('ingresos_archivos/')).length };
    });
    assert.match(r.resumen, /Leí la factura/);
    assert.match(r.resumen, /Reconocí 1 producto \(3 unidades\)/);
    assert.deepEqual(r.antes, { factura: '00002-00000077', proveedor: 'PROV SA', fecha: '2026-12-01', items: [['repo', 'Zapatilla X', [['9', 1], ['10', 2]]], ['nuevo', 'Zapatilla Tenis Point Lady (cód. TPOLW2615C)', [['37 EU', 6]]]] });
    assert.match(r.resumen, /1 producto que todavía no está en el catálogo \(6 unidades\)/);
    assert.ok(r.guardado, 'se guardó el ingreso');
    assert.equal(r.guardado.archivo.nombre, 'fac.pdf');
    assert.equal(r.archivos, 2, 'el archivo quedó guardado (datos + 1 pedazo)');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Ingresos: en la app real (no Prueba) también está lo de adjuntar la factura', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'factura-ingreso.js') });
    await page.addScriptTag({ path: resolve(raiz, 'ingresos.js') });
    const r = await page.evaluate(() => {
      window.FORZAR_PRUEBA = false;
      const fb = { db: {}, doc: (db, ...p) => p.join('/'), setDoc: async () => {}, getDoc: async () => ({ exists: () => false }), collection: (db, c) => c, query: (...a) => a, where: () => 0, orderBy: () => 0, limit: () => 0, onSnapshot: () => () => {} };
      document.body.insertAdjacentHTML('beforeend', '<div id="ingContent"></div>');
      Ingresos.iniciar({ fb: () => fb, esc: s => String(s == null ? '' : s), toast: () => {}, nombre: () => 'Tomi', isAdmin: () => false,
        depositos: () => ({ d1: { nombre: 'Soler' } }), catalog: () => ({}), stockEn: () => 0, user: () => ({ uid: 'U' }), worker: () => '', puede: () => true });
      Ingresos._factura.nuevo();
      return document.getElementById('ingContent').textContent;
    });
    assert.match(r, /Adjuntar factura/);
    assert.match(r, /Nuevo ingreso/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Factura: formatos reales de proveedores (Braku/Arena-Joma, Sports & Adventure/Hoka, Vlack)', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'factura-ingreso.js') });
    const r = await page.evaluate(() => {
      const cat = {};
      const add = (sku, name, talle, bc) => { const e = { name, sku, talle, canonical: bc || sku, barcode: bc || '' }; cat[sku] = e; if (bc) cat[bc] = e; };
      add('ARE1430545', 'Antiparra Arena The One 545 Ahumado Negro', '545', '0001');
      add('ARE2507110', 'Antiparra Arena Cobra Ultra Mirror Swipe Lima Esmeralda', '', '0002');
      ['7', '7M', '8', '8M', '9', '9M', '10', '10M', '11', '11M', '12'].forEach((t, i) => add('JOMTRAPW2511CA' + t, 'Zapatilla Joma Hombre Rapid W2511 Verde Fluo', t, 'J' + i));
      ['6', '6M', '7', '7M'].forEach((t, i) => add('HKA1162012RRCK' + t, 'Zapatilla Hoka Mujer Bondi 9 Gris Crema', t, 'H' + i));
      ['35', '36'].forEach((t, i) => add('VLA26B0900NEG' + t, 'Botin Hockey Vlack Rh01 Negro Blanco', t, 'V' + i));
      add('VLA26F0902NEG', 'Bolso Palero Vlack Compact Rhino Negro', '', '00052051'); add('VLA26F0902NEG ', 'x', '', 'VLA26F0902NEG'); delete cat['VLA26F0902NEG '];
      cat['VLA26F0902NEG'] = { name: 'Bolso Palero Vlack Compact Rhino Negro ', sku: 'VLA26F0902NEG', talle: '', canonical: '00052051', barcode: '00052051' };
      add('VLA26F0902MENTA', 'Bolso Palero Vlack Compact Rhino Menta', '', '00052052');
      const braku = ['Nº: 0020-00030891', 'BRAKU S.A.  A', 'Av. Dorrego 2239 Piso 3  Fecha: 03/12/2026', 'CUIT: 30-71081116-0', 'Señor (es): 524 - HARRIS IGNACIO ANDRES',
        '60  UN  001430545  ANT. THE ONE 545 AHUMADO/NEGRO  1,00  19.947,00  Dto:  10,00  %  1.077.138,00',
        '6  UN  ANT. COBRA ULTRA SWIPE MIRROR 110  1,00  68.368,00  Dto:  10,00  %  369.187,20', 'ESMERALDA/LIMA', '002507110',
        '4  UN  TRAPW2511C40  ZAP. TENIS RAPID W2511 VERDE FLUO 40EU  1,00  66.773,00  Dto:  10,00  %  240.382,80',
        '8  UN  TRAPW2511C435  ZAP. TENIS RAPID W2511 VERDE FLUO 43.5EU  1,00  66.773,00  Dto:  10,00  %  480.765,60',
        '3  UN  TPOLW2615C37  ZAP. TENIS POINT LADY W2615 VERDE AGUA 37 EU  1,00  108.747,00  Dto:  10,00  %  293.616,90',
        'SUBTOTAL SUBTOTAL I.V.A. 21,00% CABA 0,20 % TOTAL', '28.386.906,30 28.386.906,30 5.961.250,32 56.773,81 34.404.930,43'];
      const hoka = ['SPORTS & A FACTURA', 'ADVENTURE S. A. CODI GO', '001 A00015- 00028468', 'SPORTS & ADVENTURE S. A. Hoj a: 1', 'Mi guel et es 1646 1er Pi so Fecha: 24/ 08/ 2026', 'C. U. I . T. : 30- 70804602- 3',
        '24/ 1- 046803  W BONDI 9 1162012- RRCK- 06  * * *  3. 00  118. 40  169430. 40  508291. 20', 'Nr o. de Despacho: 26033ZFE1006544L Or i gen: VI ETNAM',
        '24/1-046804  W BONDI 9-1162012-RRCK-06.5  ***  6.00  118.40  169430.40  1016582.40', 'Cot i zaci on Dol ar al di a 1, 431. 0000 U$S:'];
      const vlack = ['FACTURA "A"', 'Cod.001 Nº00005-00008212', '24 / 02 / 2026', 'HARRIS IGNACIO ANDRES 20-27831842-8',
        '3.00  BOTIN RH01 2026  NEGRO 35 ARG 26B0900  83614.  250842.00', '5.00  BOTIN RH01 2026  NEGRO 36 ARG 26B0900  83614.  418070.00',
        '8.00  COMPACT RHINO  NEGRO  26F0902  95245.  761960.00', '6.00  COMPACT RHINO  MENTA  26F0902  95245.  571470.00', '06/03/2026  Descuentos:  5.00 %'];
      const f = x => ({ factura: x.factura, fecha: x.fecha, proveedor: x.proveedor, cuit: x.cuit, sin: x.sinReconocer.length,
        items: x.items.map(it => [it.nombre, it.talles.map(t => `${t.talle}x${t.esperado}${t.key ? '' : '?'}${t.revisar ? '!' : ''}`).join(' ')]) });
      return { b: f(FacturaIngreso.analizar(braku, cat, [])), h: f(FacturaIngreso.analizar(hoka, cat, [])), v: f(FacturaIngreso.analizar(vlack, cat, [])) };
    });
    assert.deepEqual(r.b, { factura: '0020-00030891', fecha: '2026-12-03', proveedor: 'BRAKU S.A.', cuit: '30-71081116-0', sin: 0, items: [
      ['Antiparra Arena The One 545 Ahumado Negro', '545x60'],
      ['Antiparra Arena Cobra Ultra Mirror Swipe Lima Esmeralda', '(sin talle)x6'],    // el código vino en el renglón de abajo
      ['Zapatilla Joma Hombre Rapid W2511 Verde Fluo', '7x4! 10x8!'],                   // talle EU pasado a US (marcado para revisar)
    ] });
    assert.deepEqual(r.h, { factura: '00015-00028468', fecha: '2026-08-24', proveedor: 'SPORTS & ADVENTURE S.A.', cuit: '30-70804602-3', sin: 0, items: [
      ['Zapatilla Hoka Mujer Bondi 9 Gris Crema', '6x3 6Mx6'] ] });
    assert.deepEqual(r.v, { factura: '00005-00008212', fecha: '2026-02-24', proveedor: '', cuit: '', sin: 0, items: [
      ['Botin Hockey Vlack Rh01 Negro Blanco', '35x3 36x5'], ['Bolso Palero Vlack Compact Rhino Negro', '(sin talle)x8'], ['Bolso Palero Vlack Compact Rhino Menta', '(sin talle)x6'] ] });
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Factura: productos que todavía no están en el catálogo se arman como ingreso nuevo', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'factura-ingreso.js') });
    const r = await page.evaluate(() => {
      const ls = ['Nº: 0020-00030891', 'BRAKU S.A.',
        '3  UN  TPOLW2615C37  ZAP. TENIS POINT LADY W2615 VERDE AGUA 37 EU  1,00  108.747,00  Dto:  10,00  %  293.616,90',
        '9  UN  TPOLW2615C38  ZAP. TENIS POINT LADY W2615 VERDE AGUA 38 EU  1,00  108.747,00  Dto:  10,00  %  880.850,70',
        '8  UN  006442886S  M BYWAYX RECYCLED SHORT 886 PETROLEO S  1,00  25.547,00  Dto:  10,00  %  183.938,40',
        '10  UN  006442886XL  M BYWAYX RECYCLED SHORT 886 PETROLEO XL  1,00  25.547,00  Dto:  10,00  %  229.923,00',
        '24/ 1- 039907  M  BONDI  9  1162011- BBLC- 08  * * *  2. 00  113. 85  162919. 35  325838. 70',
        '24/1-051104  W SPEEDGOAT 7 GTX-1176677-DMVB -06.5  ***  3.00  138.15  197692.65  593077.95',
        '1.00  BOTIN RH02  FRUTILLA 30  23B0002  39601.  39601.00', '2.00  BOTIN RH02  FRUTILLA 31  23B0002  39601.  79202.00',
        '8.00  COMPACT RHINO  NEGRO  26F0902  95245.  761960.00'];
      const x = FacturaIngreso.analizar(ls, {}, []);
      return { items: x.items.length, sin: x.sinReconocer, nuevos: x.nuevos.map(n => [n.nombre, n.codigo, n.talles.map(t => t.talle + 'x' + t.esperado).join(' ')]) };
    });
    assert.deepEqual(r, { items: 0, sin: [], nuevos: [
      ['Zapatilla Tenis Point Lady W2615 Verde Agua', 'TPOLW2615C', '37 EUx3 38 EUx9'],
      ['M Bywayx Recycled Short 886 Petroleo', '006442886', 'Sx8 XLx10'],
      ['Hombre Bondi 9 BBLC', '1162011-BBLC', '8x2'],
      ['Mujer Speedgoat 7 Gtx DMVB', '1176677-DMVB', '6Mx3'],
      ['Botin Rh02 Frutilla', '23B0002', '30x1 31x2'],
      ['Compact Rhino Negro', '26F0902', '(sin talle)x8'],
    ] });
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Factura: SKU cargado con un dígito mal en el catálogo, y colores con el mismo nombre', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'factura-ingreso.js') });
    const r = await page.evaluate(() => {
      const cat = {};
      const add = (sku, name, talle, bc) => { const e = { name, sku, talle, canonical: bc, barcode: bc }; cat[sku] = e; cat[bc] = e; };
      add('HKA116677DMVB7', 'Zapatilla Hoka Mujer Speedgoat 7 GTX Malva Negro', '7', 'b1');           // al SKU le falta un 7
      add('HKA1171928BHK8', 'Zapatilla Hoka Hombre Speedgoat 7', '8', 'b2');                            // mismo nombre, otro color
      add('HKA1171928VRL8', 'Zapatilla Hoka Hombre Speedgoat 7', '8', 'b3');
      add('SAL10491M', 'Medias X3 Hombre Salomon Chill Tripack M Black', 'M', 'b4');                    // no tiene que "pegarse" al 049107
      const x = FacturaIngreso.analizar([
        '24/1-051105  W SPEEDGOAT 7 GTX-1176677-DMVB -07  ***  6.00  138.15  197692.65  1186155.90',
        '24/1-049107  M SPEEDGOAT 7-1171928-BCKT-08  ***  1.00  114.17  163377.27  163377.27',
        '24/1-050007  M SPEEDGOAT 7-1171928-BHK-08  ***  2.00  114.17  163377.27  326754.54',
        '24/1-050107  M SPEEDGOAT 7-1171928-VRL-08  ***  4.00  114.17  163377.27  653509.08'], cat, []);
      return { items: x.items.map(it => [it.nombre, it.talles.map(t => t.talle + 'x' + t.esperado + (t.revisar ? ' (' + t.revisar + ')' : '')).join(' ')]), nuevos: x.nuevos.map(n => n.nombre) };
    });
    assert.deepEqual(r.items, [
      ['Zapatilla Hoka Mujer Speedgoat 7 GTX Malva Negro', '7x6 (en el catálogo el SKU es HKA116677DMVB7)'],
      ['Zapatilla Hoka Hombre Speedgoat 7 (HKA1171928BHK)', '8x2'],
      ['Zapatilla Hoka Hombre Speedgoat 7 (HKA1171928VRL)', '8x4'],
    ]);
    assert.deepEqual(r.nuevos, ['Hombre Speedgoat 7 BCKT'], 'el BCKT no está: producto nuevo, no las medias Salomon');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Ingresos: proveedor deducido por la marca y cambiar la factura reemplaza lo que puso la lectura anterior', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'factura-ingreso.js') });
    await page.addScriptTag({ path: resolve(raiz, 'ingresos.js') });
    const r = await page.evaluate(async () => {
      const snaps = [];
      const fb = { db: {}, doc: (db, ...p) => p.join('/'), setDoc: async () => {}, getDoc: async () => ({ exists: () => false, data: () => ({}) }), deleteDoc: async () => {},
        collection: (db, c) => c, query: (c) => c, where: () => 0, orderBy: () => 0, limit: () => 0,
        onSnapshot: (q, cb) => { if (q === 'ingresos') snaps.push(cb); return () => {}; }, serverTimestamp: () => 0, arrayUnion: (...v) => v };
      const cat = { VLA1: { name: 'Bocha Vlack', sku: 'VLA46H6400FUCSIA', talle: '', canonical: 'v1', barcode: 'v1' }, VLA46H6400FUCSIA: { name: 'Bocha Vlack', sku: 'VLA46H6400FUCSIA', talle: '', canonical: 'v1', barcode: 'v1' },
        HKA1: { name: 'Zapa Hoka', sku: 'HKA1162012RRCK6', talle: '6', canonical: 'h1', barcode: 'h1' }, HKA1162012RRCK6: { name: 'Zapa Hoka', sku: 'HKA1162012RRCK6', talle: '6', canonical: 'h1', barcode: 'h1' } };
      window.FORZAR_PRUEBA = true;
      document.body.insertAdjacentHTML('beforeend', '<div id="ingContent"></div>');
      Ingresos.iniciar({ fb: () => fb, esc: s => String(s == null ? '' : s), toast: () => {}, nombre: () => 'Tomi', isAdmin: () => true,
        depositos: () => ({ d1: { nombre: 'Soler' } }), catalog: () => cat, stockEn: () => 0, user: () => ({ uid: 'U' }), worker: () => '', puede: () => true });
      Ingresos._test.set({ lista: [{ id: 'x', proveedor: 'Vlack Hockey', items: [{ talles: [{ sku: 'VLA26F0902NEG', esperado: 3 }] }] }] });
      const F = Ingresos._factura, leerReal = FacturaIngreso.leer;
      F.nuevo();
      FacturaIngreso.leer = async (f, c) => FacturaIngreso.analizar(['A00015-00028686', 'SPORTS & ADVENTURE S.A.', '24/1-046803  W BONDI 9-1162012-RRCK-06  ***  3.00  118.40  169430.40  508291.20'], c, []);
      await F.elegirArchivo(new File([new Uint8Array([1])], 'a.pdf', { type: 'application/pdf' })); F.aplicarLectura();
      const a1 = { f: F.actual.factura, p: F.actual.proveedor };
      FacturaIngreso.leer = async (f, c) => FacturaIngreso.analizar(['Cod.001 Nº00005-00008212', '24 / 02 / 2026', '3.00  BOCHA LISA  FUCSIA  46H6400  2250.  6750.00'], c, []);
      await F.elegirArchivo(new File([new Uint8Array([1])], 'b.pdf', { type: 'application/pdf' }));
      const resumen = document.getElementById('ingContent').textContent.replace(/\s+/g, ' ');
      F.aplicarLectura();
      FacturaIngreso.leer = leerReal;
      return { a1, a2: { f: F.actual.factura, p: F.actual.proveedor, fecha: F.actual.fecha }, deducido: /por la marca de los productos/.test(resumen), hay: true };
    });
    assert.ok(r.hay, 'se simuló la lista de ingresos');
    assert.deepEqual(r.a1, { f: '00015-00028686', p: 'SPORTS & ADVENTURE S.A.' });
    assert.deepEqual(r.a2, { f: '00005-00008212', p: 'Vlack Hockey', fecha: '2026-02-24' });
    assert.ok(r.deducido);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Ingresos: la factura también se puede arrastrar y soltar en el recuadro', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'factura-ingreso.js') });
    await page.addScriptTag({ path: resolve(raiz, 'ingresos.js') });
    const r = await page.evaluate(async () => {
      const fb = { db: {}, doc: () => '', setDoc: async () => {}, getDoc: async () => ({ exists: () => false, data: () => ({}) }), collection: (d, c) => c, query: c => c, where: () => 0, orderBy: () => 0, limit: () => 0, onSnapshot: () => () => {}, serverTimestamp: () => 0 };
      window.FORZAR_PRUEBA = true;
      document.body.insertAdjacentHTML('beforeend', '<div id="ingContent"></div>');
      Ingresos.iniciar({ fb: () => fb, esc: s => String(s == null ? '' : s), toast: () => {}, nombre: () => 'Tomi', isAdmin: () => true,
        depositos: () => ({}), catalog: () => ({}), stockEn: () => 0, user: () => ({ uid: 'U' }), worker: () => '', puede: () => true });
      const leerReal = FacturaIngreso.leer;
      FacturaIngreso.leer = async () => FacturaIngreso.analizar(['Cod.001 Nº00005-00008212'], {}, []);
      Ingresos._factura.nuevo();
      const z = document.querySelector('[data-isoltar]');
      const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array([1])], 'soltada.pdf', { type: 'application/pdf' }));
      z.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
      await new Promise(res => setTimeout(res, 100));
      FacturaIngreso.leer = leerReal;
      return { txt: document.getElementById('ingContent').textContent.replace(/\s+/g, ' '), boton: !!document.querySelector('[data-iarch]') };
    });
    assert.ok(r.boton, 'sigue el botón de siempre');
    assert.match(r.txt, /soltada\.pdf/);
    assert.match(r.txt, /Factura 00005-00008212/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
