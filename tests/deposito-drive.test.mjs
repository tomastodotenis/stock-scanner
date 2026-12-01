import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { abrirApp } from './harness.mjs';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');
const datos = JSON.parse(readFileSync(resolve(raiz, 'deposito-datos.json'), 'utf8'));

// Árbol de ejemplo con la misma forma que "FOTOS PUBLICACIONES": categoría / marca / género / producto
const ARBOL = {
  ROOT: [['c1', 'CALZADO'], ['c2', 'INDUMENTARIA'], ['c3', 'PARA ORDENAR']],
  c1: [['m1', 'MERRELL'], ['m2', 'HOKA']],
  m1: [['g1', 'HOMBRE'], ['g2', 'MUJER']],
  g1: [['p1', 'Zapatilla Merrel Hombre Moab 3 Gris Rojo'], ['p2', 'Zapatilla Merrell Hombre Hikeday Wp Marrón'], ['p3', 'Merrell Hombre Imeri Low Marron'], ['p4', 'Sandalia Merrell Hombre Shade Marron']],
  g2: [['p5', 'Zapatilla Merrell Mujer Moab 3 Gris Rojo']],
  p1: { img: ['10.jpg', '2.jpg', '1.jpg'] }
};

test('Fotos de Drive: la coincidencia ignora mayúsculas, acentos y errores de tipeo', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'deposito-drive.js') });
    const r = await page.evaluate(() => {
      const t = DepDrive._test, q = 'Zapatilla Merrell Hombre Moab 3 Gris Rojo';
      return {
        igual: t.puntaje(q, 'ZAPATILLA MERRELL HOMBRE MOAB 3 GRIS ROJO'),
        tipeo: t.puntaje(q, 'Zapatilla Merrel Hombre Moab 3 Gris Rojo'),
        sinTipo: t.puntaje('Zapatilla Merrell Hombre Imeri Low Marron', 'Merrell Hombre Imeri Low Marron'),
        otro: t.puntaje(q, 'Zapatilla Merrell Hombre Hikeday Wp Marrón'),
        otroGenero: t.puntaje(q, 'Zapatilla Merrell Mujer Moab 3 Gris Rojo'),
        acento: t.puntaje('Zapatilla Merrell Hombre Hikeday Wp Marron', 'Zapatilla Merrell Hombre Hikeday Wp Marrón')
      };
    });
    assert.equal(r.igual, 1); assert.equal(r.acento, 1);
    assert.ok(r.tipeo >= 0.95, 'un error de tipeo casi no resta: ' + r.tipeo);
    assert.ok(r.sinTipo >= 0.85, 'sin la palabra "Zapatilla" sigue coincidiendo: ' + r.sinTipo);
    assert.ok(r.otro < 0.5 && r.otroGenero < 0.9, 'otros productos no coinciden');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Fotos de Drive: encuentra la carpeta por categoría, marca y género y elige sola si es clara', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'deposito-drive.js') });
    const r = await page.evaluate(async (A) => {
      const llamadas = [];
      DepDrive._test.setHijos(async (id, modo) => {
        llamadas.push(id);
        const l = A[id === '19la5aOcSJB0w_9fGLDOIR5m9e-9FXhVT' ? 'ROOT' : id] || [];
        return Array.isArray(l) ? l.map(([i, n]) => ({ id: i, name: n })) : [];
      });
      const f = { cat: 'Calzado / Zapatillas', marca: 'Merrell', genero: 'Hombre', tipoNom: 'Zapatilla', modelo: 'Moab 3', colorNom: 'Gris Rojo' };
      depDatos = depDatos || {};
      const c = await DepDrive._test.buscarCandidatas(f);
      const dudoso = await DepDrive._test.buscarCandidatas(Object.assign({}, f, { modelo: 'Algo Raro', colorNom: 'Verde' }));
      return { top: c[0] && c[0].name, auto: DepDrive._test.elegirAuto(c), ruta: c[0] && c[0].ruta, mujerIncluida: c.some(x => x.name.includes('Mujer')), nDudoso: dudoso.length, autoDudoso: DepDrive._test.elegirAuto(dudoso), llamadas: llamadas.length };
    }, ARBOL);
    assert.equal(r.top, 'Zapatilla Merrel Hombre Moab 3 Gris Rojo');
    assert.deepEqual(r.ruta, ['CALZADO', 'MERRELL', 'HOMBRE']);
    assert.equal(r.auto, true);
    assert.equal(r.mujerIncluida, false, 'no mira la carpeta del otro género');
    assert.equal(r.autoDudoso, false, 'si no está claro, no elige sola');
    assert.ok(r.llamadas <= 12, 'pocas consultas a Drive: ' + r.llamadas);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Fotos de Drive: el botón carga el módulo, trae las fotos en orden y quedan en el borrador', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(async ({ D, A }) => {
      depDatos = D; depPruebaCargada = true; isAdmin = true;
      depForm = Object.assign(depFormNuevo(), { cat: 'Calzado / Zapatillas', tipoNom: 'Zapatilla', marca: 'Merrell', genero: 'Hombre', modelo: 'Moab 3', colorNom: 'Gris Rojo', cod: 'J1', talles: { '9': { qty: 1, barcode: '' } } });
      renderDeposito();
      const antes = document.getElementById('depFotosBox').textContent;
      await depDriveCargar();
      DepDrive._test.setHijos(async (id, modo) => {
        if (modo === 'imagenes') return A.p1.img.map((n, i) => ({ id: 'f' + i, name: n, thumbnailLink: '' }));
        const l = A[id === '19la5aOcSJB0w_9fGLDOIR5m9e-9FXhVT' ? 'ROOT' : id] || [];
        return Array.isArray(l) ? l.map(([i, n]) => ({ id: i, name: n })) : [];
      });
      const f = window.prompt; window.prompt = () => null;
      await DepDrive.buscar();
      window.prompt = f;
      const fo = depForm.fotos;
      const prev = depArmarVariantes(depForm, 59425);
      const b = depBorradorMeli(depForm, prev.variantes);
      return { antes, carpeta: fo && fo.carpeta, orden: fo && fo.items.map(x => x.name), pics: b.pictures.length, probs: depProblemasMeli(b).filter(x => /foto/i.test(x)), caja: document.getElementById('depFotosBox').textContent };
    }, { D: datos, A: ARBOL });
    assert.match(r.antes, /Buscar fotos en Drive/);
    assert.equal(r.carpeta, 'Zapatilla Merrel Hombre Moab 3 Gris Rojo');
    assert.deepEqual(r.orden, ['1.jpg', '2.jpg', '10.jpg'], 'orden natural, no alfabético');
    assert.equal(r.pics, 3);
    assert.ok(r.probs.length === 1 && /3 desde Drive/.test(r.probs[0]));
    assert.match(r.caja, /3 foto\(s\)/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
