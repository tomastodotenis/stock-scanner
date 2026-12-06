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
      // Fechas fijas a mediodía de Buenos Aires (no dependen de la hora a la que corra la prueba)
      const dia = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
      const mediodia = new Date(dia + 'T12:00:00-03:00').getTime();
      const hoy = new Date(mediodia).toISOString(), man = new Date(mediodia + 864e5).toISOString(), ayer = new Date(mediodia - 864e5).toISOString();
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
      planillaFiltroDia('todos'); out.todosDespues = ids(); planillaFiltroDia('hoy'); out.hoy = ids(); planillaFiltroDia('hoy'); out.hoyOff = ids(); planillaFiltroDia('hoy'); out.unidHoy = num('planillaTotalUnid'); out.ventasHoy = num('planillaTotalFilas');
      planillaFiltroDia('manana'); out.manana = ids(); planillaFiltroDia('todos');
      [...document.querySelectorAll('#planillaDias button')].find(b => b.textContent.startsWith('Mañana')).click(); out.clickChip = ids();
      planillaFiltroDia('manana'); out.noFiltroEstado = typeof window.planillaFiltroEstado; out.tiles = ['planillaTileSin', 'planillaTileJunt'].map(i => { const e = document.getElementById(i); return !e || e.style.display === 'none'; });
      planillaFiltroDia('sin'); out.sinFecha = ids(); planillaFiltroDia('sin');
      planillaFiltroTipo('flex'); out.flex = ids(); planillaFiltroTipo('colecta'); out.colecta = ids(); planillaFiltroDia('hoy'); out.colHoy = ids();
      out.chipsTipo = [...document.querySelectorAll('#planillaDias button')].map(b => b.textContent).filter(x => /Colecta|Flex|Otros|Todos los/.test(x));
      planillaFiltroTipo('colecta'); planillaFiltroTipo('colecta'); out.tipoOff = ids(); planillaFiltroTipo('todos'); planillaFiltroDia('todos');
      out.orden = Planilla._test.filtradas().map(x => x.sku).join('');
      const dep = document.getElementById('planillaDepFilter'); depositos = { dep_a: { nombre: 'Soler' } }; renderPlanilla(); dep.value = 'dep_a'; renderPlanilla();
      out.cabeceras = [...document.querySelectorAll('#planillaList > div')].map(d => d.textContent.slice(0, 40)).filter(x => /venta/.test(x));
      out.btnImp = document.getElementById('planillaBtnImprimir').textContent; dep.value = '';
      return out;
    });
    assert.equal(r.todos, 'AC', 'abre en "Para hoy"'); assert.equal(r.todosDespues, 'ABCD');
    assert.ok(r.orden.endsWith('C'), 'lo juntado va al final'); assert.equal(r.tipoOff, 'AC', 'tocar de nuevo el tipo lo saca');
    assert.ok(r.cabeceras.length >= 2 && r.cabeceras.some(x => /Ya juntadas/.test(x)), 'con depósito agrupa por sector'); assert.match(r.btnImp, /Imprimir/);
    assert.deepEqual(r.chips, ['Todos (4)', 'Para hoy (2)', 'Mañana (1)', 'Sin fecha (1)', '🚚 Colecta (2)']);
    assert.equal(r.hoy, 'AC', 'lo demorado cuenta como "para hoy"'); assert.equal(r.hoyOff, 'ABCD', 'tocar de nuevo el día activo saca el filtro');
    assert.equal(r.unidHoy, '3'); assert.equal(r.ventasHoy, '2');
    assert.equal(r.manana, 'B');
    assert.equal(r.clickChip, 'B', 'el botón del chip funciona al tocarlo');
    assert.equal(r.noFiltroEstado, 'undefined'); assert.deepEqual(r.tiles, [true, true], 'ya no hay botones Sin ubicar / Juntadas');
    assert.equal(r.flex, 'B'); assert.equal(r.colecta, 'AC'); assert.equal(r.colHoy, 'AC');
    assert.deepEqual(r.chipsTipo, ['🚚 Colecta (2)'], 'los chips de tipo cuentan lo del día elegido');
    assert.equal(r.sinFecha, 'D');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
