import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp } from './harness.mjs';

test('Usuarios: "Usuarios de la app" con estado, y "Autorizados a traslados" como antes', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(async () => {
      const hace = min => new Date(Date.now() - min * 60000).toISOString();
      window._fb = { ...window._fb, collection: (db, c) => c, getDocs: async c => ({ docs: [
        { id: 'U1', data: () => ({ nombre: 'Ana', email: 'ana@tt.com', ultimoIngreso: hace(3 * 24 * 60), pushTokens: ['t'] }) },
        { id: 'U2', data: () => ({ nombre: 'Martín <b>', email: 'martin@tt.com', ultimoIngreso: hace(5), operador: 'Luis' }) },
        { id: 'U3', data: () => ({ nombre: 'Viejo', email: 'v@tt.com' }) },
      ] }) };
      presenceByUid = { U2: Date.now() };
      empleados = { e1: { id: 'e1', nombre: 'Ana', codigo: '111' } };
      isAdmin = true;
      document.getElementById('tabEmpleados').style.display = 'flex';
      const tab = document.getElementById('tabEmpleados').textContent;
      switchTab('empleados');
      await new Promise(res => setTimeout(res, 50));
      const filas = [...document.querySelectorAll('#usrList .sec-row')].map(f => f.textContent.replace(/\s+/g, ' ').trim());
      const html = document.getElementById('usrList').innerHTML;
      const cnt = document.getElementById('usrCnt').textContent;
      const visibleApp = getComputedStyle(document.getElementById('usrApp')).display !== 'none';
      usrVista('traslados');
      const visibleTras = getComputedStyle(document.getElementById('usrTraslados')).display !== 'none';
      const ocultoApp = getComputedStyle(document.getElementById('usrApp')).display === 'none';
      const autorizados = [...document.querySelectorAll('#empList .sec-name')].map(x => x.textContent.trim());
      const titulo = document.querySelector('#usrTraslados .slabel').textContent;
      return { tab, filas, html, cnt, visibleApp, visibleTras, ocultoApp, autorizados, titulo };
    });
    assert.equal(r.tab, '👤 Usuarios');
    assert.equal(r.visibleApp, true, 'arranca en Usuarios de la app');
    assert.equal(r.cnt, '3 · 🟢 1 en línea');
    assert.match(r.filas[0], /Martín <b>.*martin@tt\.com.*En línea.*La está usando: Luis/, 'los que están en línea van primero');
    assert.match(r.filas[1], /Ana.*Último ingreso hace 3 días.*Avisos activos.*Autorizado a traslados/);
    assert.match(r.filas[2], /Viejo.*Sin conexión/);
    assert.ok(r.html.includes('Martín &lt;b&gt;'), 'escapa los nombres');
    assert.ok(r.visibleTras && r.ocultoApp);
    assert.equal(r.titulo, 'Autorizados a traslados');
    assert.match(r.autorizados[0], /Ana/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
