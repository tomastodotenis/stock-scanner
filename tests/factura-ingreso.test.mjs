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
      const buscar = c => { const e = cat[c]; return e ? { nombre: e.name, talle: e.talle, key: e.canonical, sku: e.sku } : null; };
      const a = FacturaIngreso.analizar(renglones, buscar, []);
      const b = FacturaIngreso.analizar(renglones, buscar, ['Deportiva Sur']); // si el proveedor ya está en la lista, se usa ese nombre
      return { a, provConocido: b.proveedor };
    });
    assert.equal(r.a.factura, '00003-00012345');
    assert.equal(r.a.fecha, '2026-12-15');
    assert.equal(r.a.proveedor, 'DISTRIBUIDORA DEPORTIVA SUR S.A.');
    assert.equal(r.provConocido, 'Deportiva Sur');
    assert.deepEqual(r.a.items, [{ nombre: 'Zapatilla Hoka Hombre Bondi 9 Gris Celeste', talles: [
      { talle: '10', key: 'B10', sku: 'HKA1162011FDNV10', esperado: 3 },
      { talle: '9', key: 'B9', sku: 'HKA1162011FDNV9', esperado: 1 }] }]);
    assert.equal(r.a.sinReconocer.length, 1);
    assert.match(r.a.sinReconocer[0], /Medias deportivas/);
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
      const cat = { '7790000000010': { name: 'Zapatilla X', talle: '10', canonical: 'E10', sku: 'X10' }, '7790000000009': { name: 'Zapatilla X', talle: '9', canonical: 'E9', sku: 'X9' } };
      // la lectura del PDF se simula (acá no hay lector de PDF)
      const leerReal = FacturaIngreso.leer;
      FacturaIngreso.leer = async (file, buscar) => FacturaIngreso.analizar(['Punto de Venta: 00002 Comp. Nro: 00000077', 'Fecha de Emisión: 01/12/2026', 'Razón Social: PROV SA', '7790000000010  Zapa  2,00  u  10,00  20,00', '7790000000009  Zapa  1,00  u  10,00  10,00'], buscar, []);
      document.body.insertAdjacentHTML('beforeend', '<div id="ingContent"></div>');
      Ingresos.iniciar({ fb: () => fb, esc: s => String(s == null ? '' : s), toast: () => {}, nombre: () => 'Tomi', isAdmin: () => false,
        depositos: () => ({ d1: { nombre: 'Soler' } }), catalog: () => cat, stockEn: () => 0, user: () => ({ uid: 'U' }), worker: () => '', puede: () => true });
      const F = Ingresos._factura;
      F.nuevo();
      await F.elegirArchivo(new File([new Uint8Array([37, 80, 68, 70])], 'fac.pdf', { type: 'application/pdf' }));
      const resumen = document.getElementById('ingContent').textContent.replace(/\s+/g, ' ');
      F.aplicarLectura();
      const a = F.actual;
      const antes = { factura: a.factura, proveedor: a.proveedor, fecha: a.fecha, items: a.items.map(it => [it.nombre, it.talles.map(t => [t.talle, t.esperado])]) };
      document.querySelector('[data-ia="guardar"]').click();
      await new Promise(res => setTimeout(res, 300));
      const ing = Object.entries(docs).find(([k]) => k.startsWith('ingresos/'));
      FacturaIngreso.leer = leerReal;
      return { resumen, antes, guardado: ing && ing[1], archivos: Object.keys(docs).filter(k => k.startsWith('ingresos_archivos/')).length };
    });
    assert.match(r.resumen, /Leí la factura/);
    assert.match(r.resumen, /Reconocí 1 producto \(3 unidades\)/);
    assert.deepEqual(r.antes, { factura: '00002-00000077', proveedor: 'PROV SA', fecha: '2026-12-01', items: [['Zapatilla X', [['9', 1], ['10', 2]]]] });
    assert.ok(r.guardado, 'se guardó el ingreso');
    assert.equal(r.guardado.archivo.nombre, 'fac.pdf');
    assert.equal(r.archivos, 2, 'el archivo quedó guardado (datos + 1 pedazo)');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
