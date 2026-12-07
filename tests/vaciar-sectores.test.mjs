import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp } from './harness.mjs';

test('Administrador: escanear sectores/pasillos y vaciar el stock o borrar los sectores', async () => {
  const { page, errores, cerrar } = await abrirApp();
  try {
    const r = await page.evaluate(async () => {
      isAdmin = true;
      depositos = { dS: { nombre: 'Soler' }, dL: { nombre: 'Local' } };
      depActivo = 'dS';
      sectoresDB = {
        dS: { a: { id: 'a', nombre: '1H-PA-A1', codigo: 'SEC-1HPAA1' }, b: { id: 'b', nombre: '2H-PA-B1', codigo: 'SEC-2HPAB1' }, c: { id: 'c', nombre: '1A-E1', codigo: 'SEC-1AE1' } },
        dL: { a2: { id: 'a2', nombre: '1H-PA-A1', codigo: 'SEC-1HPAA1' } },
      };
      sectorMapDB = { dS: { K1: 'a', K2: 'b', K3: 'c', K4: 'a' }, dL: { K1: 'a2' } };
      stockDB = { dS: { K1: 3, K2: 2, K3: 5 }, dL: { K1: 7 } };
      catalog = { K1: { name: 'Uno', sku: 'K1' }, K2: { name: 'Dos', sku: 'K2' }, K3: { name: 'Tres', sku: 'K3' } };
      const movs = [], pushed = []; let guardados = [];
      pushStockToMeli = (k, e, d) => { pushed.push(k + '@' + d); };
      fbAddMov = (m) => { movs.push(m); };
      fbSaveStock = async (d) => { guardados.push(d); };
      fbSaveSectores = async () => {};
      window.confirm = () => true;
      switchTab('sectores');
      const visible = document.getElementById('vsBloque') ? 'existe' : 'falta';
      document.getElementById('vsBloque').style.display = 'block';
      vsRender();
      document.getElementById('vsDep').value = 'dS';
      vsAgregar('1H-PA'); // pasillo: suma 1H-PA-A1 de Soler
      vsAgregar('SEC-2HPAB1'); // sector por código
      vsAgregar('nada');
      const antesPrefijo = vsSel.length;
      const lista1 = vsSel.map(x => x.depId + ':' + x.id);
      await vsVaciar();
      await new Promise(r => setTimeout(r, 900));
      return { pushed, visible, lista1, stockS: { ...stockDB.dS }, stockL: { ...stockDB.dL }, mapS: { ...sectorMapDB.dS }, mapL: { ...sectorMapDB.dL },
        movs: movs.map(m => [m.canonicalKey, m.qty, m.tipo, m.depositoNombre, m.sectorNombre]), guardados, sectoresS: Object.keys(sectoresDB.dS) };
    });
    assert.equal(r.visible, 'existe');
    assert.deepEqual(r.lista1, ['dS:a', 'dS:b']);
    assert.deepEqual(r.stockS, { K3: 5 }, 'solo queda el stock de lo que no estaba en los sectores elegidos');
    assert.deepEqual(r.stockL, { K1: 7 }, 'el otro depósito no se toca');
    assert.deepEqual(r.mapS, { K3: 'c' });
    assert.deepEqual(r.mapL, { K1: 'a2' });
    assert.deepEqual(r.movs, [['K1', 3, 'ajuste', 'Soler', '1H-PA-A1'], ['K2', 2, 'ajuste', 'Soler', '2H-PA-B1']]);
    assert.deepEqual(r.guardados, ['dS']);
    assert.deepEqual(r.pushed, ['K1@dS', 'K2@dS'], 'se avisa a MeLi de cada producto vaciado');
    assert.deepEqual(r.sectoresS, ['a', 'b', 'c'], 'vaciar no borra los sectores');

    const b = await page.evaluate(async () => {
      sectoresDB.dS.a && void 0;
      vsSel = [{ depId: 'dL', id: 'a2' }];
      await vsBorrar();
      return { sectoresL: Object.keys(sectoresDB.dL), stockL: { ...stockDB.dL }, mapL: { ...sectorMapDB.dL } };
    });
    assert.deepEqual(b, { sectoresL: [], stockL: { K1: 7 }, mapL: {} });
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
