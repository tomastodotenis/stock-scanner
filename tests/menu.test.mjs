import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { abrirApp } from './harness.mjs';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');

test('Menú por grupos: cada grupo muestra sus pestañas, lo de admin solo con PIN y cada aparato muestra lo que el admin habilita', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'menu.js') });
    const r = await page.evaluate(() => {
      const out = {};
      const vis = () => [...document.querySelectorAll('.tabs .tab')].filter(t => !t.classList.contains('tab-oculta') && t.style.display !== 'none').sort((a, b) => (+a.style.order || 0) - (+b.style.order || 0)).map(t => t.dataset.tab);
      const grupos = () => [...document.querySelectorAll('#grupoBar [data-g]')].map(b => b.dataset.g);
      localStorage.removeItem('ss_menu_grupos');
      isAdmin = false; iniciarMenu();
      out.g1 = grupos(); out.inicio = vis();
      document.querySelector('#grupoBar [data-g="ventas"]').click();
      out.ventas = vis();
      document.querySelector('#grupoBar [data-g="deposito"]').click();
      out.deposito = vis();
      document.querySelector('#grupoBar [data-g="deposito"]').click(); out.contraido = vis();
      out.sigueEnPagina = document.querySelector('.tab.active').dataset.tab;
      switchTab('mensajes'); out.alAvisar = { grupo: document.querySelector('#grupoBar .activo').dataset.g, tabs: vis() };
      out.contador = (() => { const t = document.querySelector('.tab[data-tab="mensajes"]'); t.textContent = '💬 Mensajes (3)'; return null; })();
      // admin
      isAdmin = true; ['tabEmpleados', 'tabAlertas', 'tabAuditoria', 'tabMeli', 'tabDeposito'].forEach(id => { document.getElementById(id).style.display = 'flex'; }); // lo que hace el PIN
      Menu.aplicar(); out.g2 = grupos();
      document.querySelector('#grupoBar [data-g="admin"]').click(); out.adminTabs = vis();
      // aparato limitado
      localStorage.setItem('ss_menu_grupos', JSON.stringify(['deposito']));
      isAdmin = false; Menu.aplicar(); out.g3 = grupos(); out.puede = { ventas: Menu.puede('ventas'), stock: Menu.puede('stock'), scanner: Menu.puede('scanner') };
      isAdmin = true; out.puedeAdmin = Menu.puede('ventas');
      return out;
    });
    assert.deepEqual(r.g1, ['deposito', 'ventas', 'comunicacion', 'analisis'], 'sin admin no aparece Administración');
    assert.deepEqual(r.inicio, ['scanner']);
    assert.deepEqual(r.ventas, ['scanner', 'ventas', 'planilla', 'promos'], 'MeLi Sync es solo admin');
    assert.deepEqual(r.deposito, ['scanner', 'stock', 'mapa', 'traslados', 'solicitudes', 'sectores']);
    assert.deepEqual(r.contraido, ['scanner'], 'tocar de nuevo el grupo abierto lo contrae');
    assert.equal(r.sigueEnPagina, 'scanner', 'al contraer vuelve a Escanear');
    assert.equal(r.alAvisar.grupo, 'comunicacion'); assert.deepEqual(r.alAvisar.tabs, ['scanner', 'mensajes', 'historial']);
    assert.equal(r.g2.length, 5);
    assert.deepEqual(r.adminTabs.filter(x => x !== 'scanner').sort(), ['alertas', 'empleados']);
    assert.deepEqual(r.g3, ['deposito']);
    assert.deepEqual(r.puede, { ventas: false, stock: true, scanner: true });
    assert.equal(r.puedeAdmin, true);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
