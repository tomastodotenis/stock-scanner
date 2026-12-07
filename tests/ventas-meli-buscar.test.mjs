import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp } from './harness.mjs';

test('Ventas MeLi › Listas para despachar y Despachadas: salen de lo que informa MeLi, con buscador', async () => {
  const { page, errores, cerrar } = await abrirApp();
  try {
    const r = await page.evaluate(() => {
      const ahora = new Date().toISOString();
      depositos = { dep_s: { nombre: 'Soler' } };
      sectoresDB = { dep_s: { s1: { id: 's1', nombre: '1A-E2', codigo: 'SEC-1AE2' } } };
      sectorMapDB = { dep_s: { K1: 's1' } };
      catalog = {
        K1: { name: 'Saucony Triumph 23 Gris', sku: 'SAU-T23', barcode: 'K1', talle: '42', canonical: 'K1' },
        K2: { name: 'Joma Set S2543 Marino', sku: 'JOM-S2543', barcode: 'K2', talle: 'M', canonical: 'K2' },
      };
      const fila = (id, sku, et, venta) => ({ id, unidades: 1, sku, titulo: sku, deposito: 'Soler', sector: 'x', etiqueta: et, ventaId: venta, fecha: ahora, checked: false, salidaHecha: false });
      Planilla._test.listas = [
        { ...fila('a', 'K1', 'impresa', '2000011112222'), despacho: { logistic_type: 'self_service', expected_date: new Date().toISOString() } },
        fila('b', 'K2', 'impresa', '2000033334444'),
      ];
      Planilla._test.data = [fila('c', 'K2', 'por_imprimir', '2000055556666')];
      Planilla._test.despachadas = [{ sku: 'K1', titulo: 'Saucony', unidades: 2, ventaId: '2000077778888', fecha: ahora }];
      switchTab('planilla');
      const antes = { planilla: getComputedStyle(document.getElementById('vmsub-planilla')).display, lista: getComputedStyle(document.getElementById('sub-ventas')).display };
      vmActualizarBadge();
      const rotulos = { tab: document.querySelector('.tab[data-tab="planilla"]').textContent, listas: document.getElementById('stabVentas').textContent, desp: document.getElementById('stabDesp').textContent };
      vmSub('ventas');
      const filas = () => [...document.querySelectorAll('#vmList > div')].filter(d => !d.classList.contains('empty')).length;
      const n = q => { document.getElementById('vmBuscar').value = q; vmRender(); return filas(); };
      const sinTilde = !document.querySelector('#vmList button');
      const listas = { todos: n(''), nombre: n('triumph gris'), sku: n('joma'), codigo: n('K1'), sector: n('1a-e2'), venta: n('33334444'), porImprimir: n('55556666'), nada: n('adidas') };
      const textoSector = (document.getElementById('vmBuscar').value = '', vmRender(), document.getElementById('vmList').textContent.includes('Sector 1A-E2'));
      const chips = () => [...document.querySelectorAll('#vmChips button')].map(b => b.textContent);
      const tipos = chips();
      const flexTxt = document.getElementById('vmList').textContent.includes('⚡ Flex');
      vmFiltroTipo('flex'); const soloFlex = filas();
      vmFiltroTipo('flex'); const otraVez = filas();
      const diasChips = chips();
      vmFiltroDia('hoy'); const soloHoy = filas();
      vmFiltroDia('sin'); const soloSin = filas();
      vmFiltroDia('sin');
      const optsDep = [...document.querySelectorAll('#vmDep option')].map(o => o.textContent);
      document.getElementById('vmDep').value = 'Soler'; vmRender(); const enSoler = filas();
      document.getElementById('vmDep').value = '__sin'; vmRender(); const sinSector = filas();
      document.getElementById('vmDep').value = ''; 
      document.getElementById('vmOrden').value = 'titulo'; vmRender();
      const porTitulo = [...document.querySelectorAll('#vmList .rname')].map(d => d.textContent);
      document.getElementById('vmOrden').value = ''; vmRender();
      vmSub('despachadas');
      const desp = { filas: n(''), venta: n('77778888'), nada: n('33334444') };
      document.getElementById('vmBuscar').value = ''; vmRender();
      vmSub('planilla');
      const vuelve = { planilla: getComputedStyle(document.getElementById('vmsub-planilla')).display, lista: getComputedStyle(document.getElementById('sub-ventas')).display };
      return { optsDep, enSoler, sinSector, porTitulo, diasChips, soloHoy, soloSin, tipos, flexTxt, soloFlex, otraVez, antes, rotulos, sinTilde, listas, textoSector, desp, vuelve };
    });
    assert.deepEqual(r.antes, { planilla: 'flex', lista: 'none' }, 'al entrar se ve la Planilla');
    assert.deepEqual(r.rotulos, { tab: '🛍️ Ventas MeLi (2)', listas: '🛒 Listas para despachar (2)', desp: '🚚 Despachadas (1)' });
    assert.deepEqual(r.tipos, ['Para hoy (1)', 'Sin fecha (1)', '⚡ Flex (1)']);
    assert.deepEqual(r.optsDep, ['Todos los depósitos', 'Soler', 'Sin sector asignado']);
    assert.equal(r.enSoler, 1);
    assert.equal(r.sinSector, 1);
    assert.deepEqual(r.porTitulo, ['Joma Set S2543 Marino', 'Saucony Triumph 23 Gris']);
    assert.equal(r.soloHoy, 1);
    assert.equal(r.soloSin, 1);
    assert.equal(r.flexTxt, true);
    assert.equal(r.soloFlex, 1);
    assert.equal(r.otraVez, 2);
    assert.equal(r.sinTilde, true, 'sin botón de preparado');
    assert.deepEqual(r.listas, { todos: 2, nombre: 1, sku: 1, codigo: 1, sector: 1, venta: 1, porImprimir: 0, nada: 0 });
    assert.equal(r.textoSector, true, 'muestra el sector');
    assert.deepEqual(r.desp, { filas: 1, venta: 1, nada: 0 });
    assert.deepEqual(r.vuelve, { planilla: 'flex', lista: 'none' });
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
