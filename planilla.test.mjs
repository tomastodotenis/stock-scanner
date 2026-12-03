import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { abrirApp } from './harness.mjs';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');

test('Planilla: los cuadritos y los chips de día filtran la lista y las cuentas siguen al filtro', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'planilla.js') });
    await page.evaluate(() => iniciarPlanilla());
    const r = await page.evaluate(() => {
      const hoy = new Date(Date.now() + 36e5).toISOString(), man = new Date(Date.now() + 26 * 36e5).toISOString(), ayer = new Date(Date.now() - 5 * 36e5).toISOString();
      Planilla._test.data = [
        { id: 'a', sku: 'A', titulo: 'A', unidades: 2, deposito: 'Soler', sector: 'S1', sinUbicar: false, depIds: ['dep_a'], checked: false, despacho: { expected_date: hoy, logistic_type: 'cross_docking' } },
        { id: 'b', sku: 'B', titulo: 'B', unidades: 1, deposito: '—', sector: '—', sinUbicar: true, depIds: [], checked: false, despacho: { expected_date: man, logistic_type: 'self_service' } },
        { id: 'c', sku: 'C', titulo: 'C', unidades: 1, deposito: 'Soler', sector: 'S2', sinUbicar: false, depIds: ['dep_a'], checked: true, despacho: { expected_date: ayer, logistic_type: 'cross_docking' } },
        { id: 'd', sku: 'D', titulo: 'D', unidades: 3, deposito: '—', sector: '—', sinUbicar: true, depIds: [], checked: false },
      ];
      const out = {};
      const ids = () => Planilla._test.filtradas().map(x => x.sku).sort().join('');
      const num = id => document.getElementById(id).textContent;
      renderPlanilla();
      out.todos = ids(); out.chips = [...document.querySelectorAll('#planillaDias button')].map(b => b.textContent);
      planillaFiltroDia('hoy'); out.hoy = ids(); out.unidHoy = num('planillaTotalUnid'); out.ventasHoy = num('planillaTotalFilas');
      planillaFiltroDia('manana'); out.manana = ids();
      [...document.querySelectorAll('#planillaDias button')].find(b => b.textContent.startsWith('Mañana')).click(); out.clickChip = ids();
      document.getElementById('planillaTileSin').click(); out.clickTile = ids(); document.getElementById('planillaTileUnid').click();
      planillaFiltroDia('todos'); planillaFiltroEstado('sinubicar'); out.sin = ids(); out.outline = document.getElementById('planillaTileSin').style.outline !== '';
      planillaFiltroEstado('sinubicar'); out.sinOff = ids();
      planillaFiltroEstado('juntadas'); out.junt = ids(); planillaFiltroEstado('todos'); out.reset = ids();
      planillaFiltroDia('sin'); out.sinFecha = ids(); planillaFiltroDia('todos');
      planillaFiltroTipo('flex'); out.flex = ids(); planillaFiltroTipo('colecta'); out.colecta = ids(); planillaFiltroDia('hoy'); out.colHoy = ids();
      out.chipsTipo = [...document.querySelectorAll('#planillaDias button')].map(b => b.textContent).filter(x => /Colecta|Flex|Otros|Todos los/.test(x));
      planillaFiltroTipo('todos'); planillaFiltroDia('todos');
      return out;
    });
    assert.equal(r.todos, 'ABCD');
    assert.deepEqual(r.chips, ['Todos (4)', 'Para hoy (2)', 'Mañana (1)', 'Sin fecha (1)', 'Todos los envíos (4)', '🚚 Colecta (2)', '⚡ Flex (1)', '📦 Otros (1)']);
    assert.equal(r.hoy, 'AC', 'lo demorado cuenta como "para hoy"');
    assert.equal(r.unidHoy, '3'); assert.equal(r.ventasHoy, '2');
    assert.equal(r.manana, 'B');
    assert.equal(r.clickChip, 'B', 'el botón del chip funciona al tocarlo'); assert.equal(r.clickTile, 'B');
    assert.equal(r.sin, 'BD'); assert.ok(r.outline);
    assert.equal(r.sinOff, 'ABCD', 'tocar de nuevo el cuadrito saca el filtro');
    assert.equal(r.flex, 'B'); assert.equal(r.colecta, 'AC'); assert.equal(r.colHoy, 'AC');
    assert.deepEqual(r.chipsTipo, ['Todos los envíos (2)', '🚚 Colecta (2)'], 'los chips de tipo cuentan lo del día elegido');
    assert.equal(r.junt, 'C'); assert.equal(r.reset, 'ABCD'); assert.equal(r.sinFecha, 'D');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
