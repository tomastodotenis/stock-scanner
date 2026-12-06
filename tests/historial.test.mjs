import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp } from './harness.mjs';

// Historial dejó de ser una pestaña aparte: ahora es Stock › Movimientos.
test('Stock › Mi historial: cada usuario ve solo lo suyo y el admin ve todo, con filtros y traslados', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(() => {
      const out = {
        sinPestana: !document.querySelector('.tab[data-tab="historial"]') && !document.getElementById('page-historial'),
        adentroDeStock: !!document.querySelector('#page-stock #sub-movs #hGList') && !document.getElementById('movList'),
      };
      depositos = { d1: { id: 'd1', nombre: 'Soler' }, d2: { id: 'd2', nombre: 'Salón' } };
      movimientos = [
        { tipo: 'entrada', nombre: 'Zapatilla A', qty: 2, usuario: 'Ana', depositoId: 'd1', depositoNombre: 'Soler' },
        { tipo: 'salida', nombre: 'Zapatilla B', qty: 1, usuario: 'Tomi', depositoId: 'd2', depositoNombre: 'Salón' },
        { tipo: 'traslado', nombre: 'Zapatilla C', qty: 3, usuario: 'Ana', sectorOrigen: 'A1', sectorDestino: 'B2', depositoId: 'd1' },
      ];
      const filas = () => [...document.querySelectorAll('#hGList .mov .mv-name')].map(x => x.textContent);
      const visible = id => getComputedStyle(document.getElementById(id)).display !== 'none';
      switchTab('stock'); switchSub('movs');
      // usuario común
      isAdmin = false; getDisplayName = () => 'Ana';
      renderMovList();
      out.comun = { etiqueta: document.getElementById('stabMovs').textContent, filas: filas(), titulo: document.getElementById('historialTitle').textContent, filtros: visible('historialUserFilterRow'), dep: visible('hDepF') };
      // admin
      isAdmin = true; renderMovList();
      out.admin = { etiqueta: document.getElementById('stabMovs').textContent, filas: filas(), titulo: document.getElementById('historialTitle').textContent, filtros: visible('historialUserFilterRow'), usuarios: [...document.querySelectorAll('#hUserF option')].map(o => o.value) };
      document.getElementById('hUserF').value = 'Tomi'; renderHG(); out.soloTomi = filas();
      document.getElementById('hUserF').value = ''; document.getElementById('hTipoF').value = 'traslado'; renderHG(); out.traslados = filas();
      document.getElementById('hTipoF').value = ''; document.getElementById('hDepF').value = 'd2'; renderHG(); out.salon = filas();
      switchSub('saldo'); out.saldoOculta = !visible('sub-movs');
      return out;
    });
    assert.ok(r.sinPestana, 'ya no existe la pestaña Historial');
    assert.ok(r.adentroDeStock, 'el historial está dentro de Stock › Movimientos');
    assert.deepEqual(r.comun, { etiqueta: '📜 Mi historial', filas: ['Zapatilla A', 'Zapatilla C'], titulo: 'Mis movimientos', filtros: false, dep: false });
    assert.deepEqual(r.admin, { etiqueta: '📜 Historial (todos)', filas: ['Zapatilla A', 'Zapatilla B', 'Zapatilla C'], titulo: 'Últimos 100 movimientos', filtros: true, usuarios: ['', 'Ana', 'Tomi'] });
    assert.deepEqual(r.soloTomi, ['Zapatilla B']);
    assert.deepEqual(r.traslados, ['Zapatilla C']);
    assert.deepEqual(r.salon, ['Zapatilla B']);
    assert.ok(r.saldoOculta);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
