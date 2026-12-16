import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { abrirApp } from './harness.mjs';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');

test('Aparato compartido: la llave y los botones cambian quién usa la app, y los movimientos salen a su nombre', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'operador.js') });
    const r = await page.evaluate(() => {
      const out = {};
      localStorage.setItem('ss_displayName', 'Cuenta Depósito');
      empleados = { e1: { id: 'e1', nombre: 'Ana', codigo: '111' }, e2: { id: 'e2', nombre: 'Luis', codigo: '222' } };
      iniciarOperador();
      out.pub = []; Operador.iniciar({ empleados: () => empleados, toast() {}, esc: x => x, esAdmin: () => isAdmin, refrescar: updateDisplayName, publicar: n => out.pub.push(n) });
      out.noCompartido = Operador.intentar('111') === false && getDisplayName() === 'Cuenta Depósito';
      isAdmin = true; Operador.setCompartido(true);
      out.botones = document.querySelectorAll('#opModal [data-op]').length;
      out.dejar = !!document.getElementById('opDejar');
      out.llaveMala = Operador.intentar('999') === false;
      out.llave = Operador.intentar('222') === true; out.nombreLlave = getDisplayName(); out.header = document.getElementById('hUN').textContent;
      document.querySelector('#opModal').classList.add('show'); document.querySelector('#opModal [data-op="Ana"]') || Operador.abrir();
      document.querySelector('#opModal [data-op="Ana"]').click(); out.nombreBoton = getDisplayName();
      out.mov = makeMov('K', { name: 'X', sku: 'K' }, 'salida', 1, 'prueba').usuario;
      Operador.alCerrarSesion(); out.trasSalir = getDisplayName();
      out.pubAntes = out.pub.slice();
      Operador.setCompartido(false); out.fin = getDisplayName(); out.llaveApagada = Operador.intentar('111') === false;
      return out;
    });
    assert.deepEqual(r.pubAntes, ['Luis', 'Ana', null], 'publica quién usa el aparato y al salir lo borra');
    assert.equal(r.pub[r.pub.length - 1], null);
    assert.ok(r.noCompartido, 'sin modo compartido la llave no hace nada');
    assert.equal(r.botones, 2); assert.ok(r.dejar);
    assert.ok(r.llaveMala); assert.ok(r.llave);
    assert.equal(r.nombreLlave, 'Luis'); assert.equal(r.header, 'Luis');
    assert.equal(r.nombreBoton, 'Ana'); assert.equal(r.mov, 'Ana');
    assert.equal(r.trasSalir, 'Cuenta Depósito'); assert.equal(r.fin, 'Cuenta Depósito'); assert.ok(r.llaveApagada);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Aparato compartido: además de los autorizados a traslados aparecen los demás usuarios de la app (sin repetir)', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'operador.js') });
    const r = await page.evaluate(() => {
      empleados = { e1: { id: 'e1', nombre: 'Vero', codigo: '111' }, e2: { id: 'e2', nombre: 'Luis', codigo: '222' } };
      iniciarOperador();
      Operador.iniciar({ empleados: () => empleados, toast() {}, esc: x => x, esAdmin: () => false, refrescar: updateDisplayName, publicar() {},
        usuariosApp: () => ['Veronica', 'Yamil', 'Depósito Soler', 'Yamil', 'Rocío'], miNombre: () => 'Depósito Soler' });
      localStorage.setItem('ss_compartido', '1'); localStorage.removeItem('ss_operador');
      Operador.abrir();
      const botones = [...document.querySelectorAll('#opModal [data-op]')].map(b => b.textContent.replace(/\s+/g, ' ').trim());
      document.querySelector('#opModal [data-op="Yamil"]').click();
      const elegido = getDisplayName();
      const llaveDeOtro = Operador.intentar('222');
      return { botones, elegido, llaveDeOtro, despues: getDisplayName() };
    });
    assert.deepEqual(r.botones, ['👤 Luis', '👤 Rocío (sin llave)', '👤 Vero', '👤 Yamil (sin llave)']);
    assert.equal(r.elegido, 'Yamil');
    assert.equal(r.llaveDeOtro, true); assert.equal(r.despues, 'Luis');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
