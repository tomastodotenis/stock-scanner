import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp } from './harness.mjs';

test('Stock: filtros por género (sale del nombre) y por talle escrito', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(() => {
      const out = {};
      out.generos = ['Zapatilla Saucony Triumph 23 Hombre', 'ZAPATILLA ASICS NOVABLAST MUJER', 'Zapatilla Nike Dama Revolution', 'Zapatilla Adidas Niño Duramo',
        'Ojota Unisex Topper', 'Remera Puma Kids', 'Zapatilla Fila Hombre/Mujer', 'Medias Saucony', 'Zapatilla Hombreras'].map(generoDeNombre);
      depositos = { d1: { id: 'd1', nombre: 'Soler' } };
      catalog = {
        A42: { name: 'Zapatilla Saucony Triumph 23 Hombre', sku: 'SAU42', talle: '42', canonical: 'A42' },
        A40: { name: 'Zapatilla Saucony Triumph 23 Hombre', sku: 'SAU40', talle: '40', canonical: 'A40' },
        B38: { name: 'Zapatilla Asics Novablast Mujer', sku: 'ASI38', talle: '38', canonical: 'B38' },
        B40: { name: 'Zapatilla Asics Novablast Mujer', sku: 'ASI40', talle: '40', canonical: 'B40' },
        C1: { name: 'Remera Puma Kids', sku: 'PUM-M', talle: 'M', canonical: 'C1' },
        D1: { name: 'Medias Saucony', sku: 'MED', talle: '', canonical: 'D1' },
      };
      stockDB = { d1: { A42: 2, A40: 1, B38: 3, B40: 1, C1: 4, D1: 5 } };
      switchTab('stock');
      const filas = () => [...document.querySelectorAll('#stockList .stbl-row')].map(x => x.querySelector('.rname').textContent + ' ' + x.querySelector('.rtalle').textContent);
      const opcionesTalle = () => [...document.querySelectorAll('#talleOpciones option')].map(o => o.value);
      const escribir = v => { const i = document.getElementById('talleFilter'); i.value = v; i.dispatchEvent(new Event('input')); };
      const elegir = (id, v) => { const s = document.getElementById(id); s.value = v; s.dispatchEvent(new Event('change')); };
      renderStock();
      out.todos = filas().length; out.talles = opcionesTalle();
      elegir('genFilter', 'mujer'); out.mujer = filas(); out.tallesMujer = opcionesTalle(); out.sinAlarma = !document.getElementById('ctrlCuentas');
      escribir('40'); out.mujer40 = filas();
      elegir('genFilter', ''); out.todos40 = filas();
      elegir('genFilter', 'ninos'); out.ninos40 = filas(); out.sugeridosNinos = opcionesTalle();
      escribir(''); out.ninos = filas();
      elegir('genFilter', ''); escribir('m'); out.minuscula = filas(); // da igual mayúscula o minúscula
      catalog.B40.talle = '40,5'; escribir('40.5'); out.coma = filas(); // 40,5 = 40.5
      escribir('4'); out.parcial = filas().length; // a medio escribir no muestra el 40 ni el 42
      escribir('');
      elegir('genFilter', 'sin'); out.sin = filas();
      return out;
    });
    assert.deepEqual(r.generos, ['hombre', 'mujer', 'mujer', 'ninos', 'unisex', 'ninos', 'unisex', 'sin', 'sin']);
    assert.equal(r.todos, 6);
    assert.deepEqual(r.talles, ['38', '40', '42', 'M']);
    assert.deepEqual(r.mujer, ['Zapatilla Asics Novablast Mujer 38', 'Zapatilla Asics Novablast Mujer 40']);
    assert.deepEqual(r.tallesMujer, ['38', '40']);
    assert.ok(r.sinAlarma, 'con un filtro puesto no salta el control de cuentas');
    assert.deepEqual(r.mujer40, ['Zapatilla Asics Novablast Mujer 40']);
    assert.deepEqual(r.todos40, ['Zapatilla Asics Novablast Mujer 40', 'Zapatilla Saucony Triumph 23 Hombre 40']);
    assert.deepEqual(r.ninos40, []);
    assert.deepEqual(r.sugeridosNinos, ['M']);
    assert.deepEqual(r.minuscula, ['Remera Puma Kids M']);
    assert.deepEqual(r.coma, ['Zapatilla Asics Novablast Mujer 40,5']);
    assert.equal(r.parcial, 0);
    assert.deepEqual(r.ninos, ['Remera Puma Kids M']);
    assert.deepEqual(r.sin, ['Medias Saucony —']);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
