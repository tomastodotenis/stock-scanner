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
        { id: 'U4', data: () => ({ nombre: 'Verónica', email: 'vero@tt.com' }) },
        { id: 'U5', data: () => ({ nombre: 'Yami Trellini', email: 'yami@tt.com' }) },
      ] }) };
      permisosDB = { U1: ['ventas', 'planilla'] };
      presenceByUid = { U2: Date.now(), U4: Date.now(), U5: Date.now() - 2 * 3600000 };
      empleados = { e1: { id: 'e1', nombre: 'Ana', codigo: '111' }, e2: { id: 'e2', nombre: 'veronica', codigo: '222' }, e3: { id: 'e3', nombre: 'Luis', codigo: '333' }, e4: { id: 'e4', nombre: 'Pedro', codigo: '444' }, e5: { id: 'e5', nombre: 'Yami', codigo: '555' } };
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
      const autorizados = [...document.querySelectorAll('#empList .sec-row')].map(x => x.textContent.replace(/\s+/g, ' ').trim());
      const titulo = document.querySelector('#usrTraslados .slabel').textContent;
      return { tab, filas, html, cnt, visibleApp, visibleTras, ocultoApp, autorizados, titulo };
    });
    assert.equal(r.tab, '👤 Usuarios');
    assert.equal(r.visibleApp, true, 'arranca en Usuarios de la app');
    assert.equal(r.cnt, '5 · 🟢 2 en línea');
    assert.match(r.filas[0], /Martín <b>.*martin@tt\.com.*En línea.*La está usando: Luis/, 'los que están en línea van primero');
    assert.match(r.filas[3], /Ana.*Última vez hace 3 días.*Avisos activos.*Autorizado a traslados/);
    assert.match(r.filas[4], /Viejo.*Sin conexión.*Ve todas las pestañas.*🧭 Pestañas/);
    assert.match(r.filas[3], /Ana.*Ve 2 de \d+ pestañas/, 'muestra qué ve cada usuario');
    assert.match(r.filas[2], /Yami Trellini.*Última vez hace 2 h.*Autorizado a traslados/, 'sin último ingreso usa la última señal de en línea; reconoce el nombre corto');
    assert.match(r.filas[1], /Verónica.*En línea.*Autorizado a traslados/);
    assert.ok(r.html.includes('Martín &lt;b&gt;'), 'escapa los nombres');
    assert.ok(r.visibleTras && r.ocultoApp);
    assert.equal(r.titulo, 'Autorizados a traslados');
    assert.match(r.autorizados[0], /Ana.*111.*Última vez hace 3 días/);
    assert.match(r.autorizados[1], /Luis.*333.*En línea.*en el aparato de Martín/, 'en un aparato compartido cuenta quién la está usando');
    assert.match(r.autorizados[2], /Pedro.*Sin cuenta propia/, 'sin cuenta no aparece como desconectado');
    assert.match(r.autorizados[4], /Yami.*555.*Última vez hace 2 h · cuenta: Yami Trellini/, 'nombre corto: "Yami" es la cuenta "Yami Trellini"');
    assert.match(r.autorizados[3], /veronica.*222.*En línea/, 'mismo estado que en Usuarios de la app, aunque cambien acentos o mayúsculas');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
