import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
      const activo = () => document.querySelector('.tab.active').dataset.tab;
      const grupoAbierto = () => { const b = document.querySelector('#grupoBar .activo'); return b ? b.dataset.g : null; };
      const barraVisible = () => document.querySelector('.tabs').style.display !== 'none';
      localStorage.removeItem('ss_menu_grupos'); localStorage.removeItem('ss_menu_tabs');
      isAdmin = false; iniciarMenu();
      out.g1 = grupos();
      out.inicio = { tabs: vis(), grupo: grupoAbierto(), pagina: activo() }; // arranca en Escanear, dentro de Depósito
      document.querySelector('#grupoBar [data-g="ventas"]').click();
      out.ventas = { tabs: vis(), pagina: activo() };
      document.querySelector('#grupoBar [data-g="ventas"]').click(); // tocar de nuevo el grupo abierto lo contrae
      out.contraido = { tabs: vis(), pagina: activo(), barra: barraVisible(), grupo: grupoAbierto() };
      document.querySelector('#grupoBar [data-g="deposito"]').click();
      out.deposito = { tabs: vis(), barra: barraVisible() };
      document.querySelector('#grupoBar [data-g="analisis"]').click();
      out.analisis = vis();
      switchTab('mensajes'); out.alAvisar = { grupo: grupoAbierto(), tabs: vis() };
      // admin
      isAdmin = true; ['tabEmpleados', 'tabAlertas', 'tabAuditoria', 'tabMeli', 'tabDeposito'].forEach(id => { document.getElementById(id).style.display = 'flex'; }); // lo que hace el PIN
      Menu.aplicar(); out.g2 = grupos();
      document.querySelector('#grupoBar [data-g="admin"]').click(); out.adminTabs = vis();
      document.querySelector('#grupoBar [data-g="ventas"]').click(); out.ventasAdmin = vis();
      document.querySelector('#grupoBar [data-g="analisis"]').click(); out.analisisAdmin = vis();
      document.querySelector('#grupoBar [data-g="deposito"]').click(); out.depositoAdmin = vis();
      // al configurar el aparato se eligen pestañas sueltas (no las de admin) y no se puede dejar sin ninguna
      Menu.configurar();
      out.opciones = [...document.querySelectorAll('#menuModal [data-tid]')].map(c => c.dataset.tid);
      out.etiquetaVentas = [...document.querySelectorAll('#menuModal label')].map(l => l.textContent.trim()).filter(t => /Ventas (Local|MeLi)/.test(t));
      document.querySelectorAll('#menuModal [data-tid]').forEach(c => { c.checked = false; });
      document.getElementById('menuOk').click();
      out.sinNada = { guardado: localStorage.getItem('ss_menu_tabs'), abierto: document.getElementById('menuModal').classList.contains('show') };
      // caja: solo Ventas Local (sin Ventas MeLi)
      document.querySelector('#menuModal [data-tid="ventas"]').checked = true;
      document.getElementById('menuOk').click();
      out.guardadoCaja = JSON.parse(localStorage.getItem('ss_menu_tabs'));
      isAdmin = false; Menu.asegurar(); // lo que hace "salir de admin"
      out.cajaSolo = { grupos: grupos(), tabs: vis(), planilla: Menu.puede('planilla'), pagina: activo() };
      isAdmin = true;
      // marcar todo deja el aparato sin límites
      Menu.configurar(); document.querySelectorAll('#menuModal [data-tid]').forEach(c => { c.checked = true; }); document.getElementById('menuOk').click();
      out.todo = localStorage.getItem('ss_menu_tabs');
      // configuración vieja por grupos (aparatos ya configurados): se sigue respetando
      localStorage.setItem('ss_menu_grupos', JSON.stringify(['deposito']));
      isAdmin = false; Menu.aplicar(); out.g3 = grupos(); out.puede = { ventas: Menu.puede('ventas'), stock: Menu.puede('stock'), scanner: Menu.puede('scanner') };
      isAdmin = true; out.puedeAdmin = Menu.puede('ventas');
      // aparato de caja (solo Ventas): no tiene Escanear y arranca en Ventas Local
      isAdmin = false; ['tabEmpleados', 'tabAlertas', 'tabAuditoria', 'tabMeli', 'tabDeposito'].forEach(id => { document.getElementById(id).style.display = 'none'; }); // lo que hace "salir de admin"
      document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === 'scanner'));
      localStorage.removeItem('ss_menu_grupos'); localStorage.setItem('ss_menu_tabs', JSON.stringify(['ventas', 'planilla']));
      Menu.asegurar();
      out.caja = { scanner: Menu.puede('scanner'), pagina: activo(), grupos: grupos(), tabs: vis() };
      localStorage.setItem('ss_menu_tabs', JSON.stringify(['ventas', 'stock'])); Menu.asegurar();
      document.querySelector('#grupoBar [data-g="ventas"]').click(); switchTab('stock');
      out.cajaStock = { grupos: grupos(), tabs: vis(), grupoEnStock: grupoAbierto() };
      localStorage.removeItem('ss_menu_tabs'); Menu.aplicar();
      document.querySelector('#grupoBar [data-g="deposito"]').click(); switchTab('stock'); out.stockDesdeDeposito = grupoAbierto();
      isAdmin = true; Menu.configurar(); out.notaStock = document.querySelector('#menuModal [data-tid="stock"]').parentElement.textContent; document.getElementById('menuNo').click(); isAdmin = false;
      return out;
    });
    assert.deepEqual(r.g1, ['deposito', 'ventas', 'comunicacion', 'analisis'], 'sin admin no aparece Administración');
    assert.deepEqual(r.inicio, { tabs: ['scanner', 'stock', 'mapa', 'traslados', 'sectores', 'ingresos'], grupo: 'deposito', pagina: 'scanner' });
    assert.deepEqual(r.ventas, { tabs: ['ventas', 'planilla', 'stock'], pagina: 'ventas' }, 'Ventas: Ventas Local, Ventas MeLi y Stock (MeLi Sync es solo admin)');
    assert.deepEqual(r.contraido, { tabs: [], pagina: 'ventas', barra: false, grupo: null }, 'al contraer se queda en la pantalla actual');
    assert.deepEqual(r.deposito, { tabs: ['scanner', 'stock', 'mapa', 'traslados', 'sectores', 'ingresos'], barra: true });
    assert.deepEqual(r.analisis, ['ranking', 'alertas', 'promos', 'import'], 'Análisis: Ranking, Stock bajo y frenados, Promos MeLi e Importar');
    assert.equal(r.alAvisar.grupo, 'comunicacion'); assert.deepEqual(r.alAvisar.tabs, ['mensajes', 'solicitudes', 'publicaciones'], 'Comunicación: Mensajes, Solicitudes y Publicaciones (Historial ahora está en Stock › Movimientos)');
    assert.equal(r.g2.length, 5);
    assert.deepEqual(r.adminTabs, ['empleados', 'auditoria', 'meli'], 'Administración: Empleados, Auditoría y MeLi Sync');
    assert.deepEqual(r.ventasAdmin, ['ventas', 'planilla', 'stock']);
    assert.deepEqual(r.analisisAdmin, ['ranking', 'alertas', 'promos', 'import']);
    assert.deepEqual(r.depositoAdmin, ['scanner', 'stock', 'mapa', 'traslados', 'sectores', 'ingresos', 'deposito']);
    assert.deepEqual(r.opciones, ['scanner', 'stock', 'mapa', 'traslados', 'sectores', 'ingresos', 'ventas', 'planilla', 'mensajes', 'solicitudes', 'publicaciones', 'ranking', 'alertas', 'promos', 'import']);
    assert.deepEqual(r.etiquetaVentas, ['🛒 Ventas Local', '🛍️ Ventas MeLi']);
    assert.deepEqual(r.sinNada, { guardado: null, abierto: true });
    assert.deepEqual(r.guardadoCaja, ['ventas']);
    assert.deepEqual(r.cajaSolo, { grupos: ['ventas'], tabs: ['ventas'], planilla: false, pagina: 'ventas' });
    assert.equal(r.todo, null);
    assert.deepEqual(r.g3, ['deposito']);
    assert.deepEqual(r.puede, { ventas: false, stock: true, scanner: true });
    assert.equal(r.puedeAdmin, true);
    assert.deepEqual(r.caja, { scanner: false, pagina: 'ventas', grupos: ['ventas'], tabs: ['ventas', 'planilla'] });
    assert.deepEqual(r.cajaStock, { grupos: ['ventas'], tabs: ['ventas', 'stock'], grupoEnStock: 'ventas' }, 'caja con Stock: solo el grupo Ventas, sin un Depósito con Stock solo');
    assert.deepEqual(r.stockDesdeDeposito, 'deposito', 'Stock abierto desde Depósito se queda en Depósito');
    assert.match(r.notaStock, /también en Ventas/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('El menú por grupos se arma apenas aparece la app, antes de esperar los datos (si no, se ve un instante el menú viejo)', async () => {
  const { readFileSync } = await import('node:fs');
  const html = readFileSync(resolve(raiz, 'index.html'), 'utf8');
  const mostrar = html.indexOf("sh.style.display='flex';");
  const menu = html.indexOf('iniciarMenu();', mostrar);
  const datos = html.indexOf('await pDatos;', mostrar);
  assert.ok(mostrar > 0 && menu > mostrar && datos > 0, 'están las tres partes');
  assert.ok(menu < datos, 'iniciarMenu() va antes de esperar el perfil y los datos');
  // los datos se piden antes (en paralelo), pero se dibujan recién cuando el menú está armado
  assert.ok(html.indexOf('shellListo();', menu) > menu, 'avisa que el menú ya está');
  assert.match(html, /if\(window\._shellListo\)await window\._shellListo;[^\n]*\n\s*updateHeader\(\);renderDepositos\(\)/);
});

test('Menú: el admin elige qué pestañas ve cada usuario (y eso manda sobre la configuración del aparato)', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'menu.js') });
    const r = await page.evaluate(async () => {
      const grupos = () => [...document.querySelectorAll('#grupoBar [data-g]')].map(b => b.dataset.g);
      localStorage.setItem('ss_menu_tabs', JSON.stringify(['scanner', 'stock']));
      let perm = ['ventas', 'planilla', 'mensajes'];
      isAdmin = false;
      Menu.iniciar({ isAdmin: () => isAdmin, toast: () => {}, permisosUsuario: () => perm });
      const out = { usuario: grupos(), pagina: document.querySelector('.tab.active').dataset.tab };
      perm = null; Menu.asegurar(); out.sinUsuario = grupos(); // sin nada elegido para el usuario: la del aparato
      out.resumenTodo = Menu.resumen(null); out.resumen3 = Menu.resumen(['ventas', 'planilla', 'mensajes']);
      // Elegir pestañas de un usuario: solo con PIN
      let guardado = 'nada';
      Menu.configurarUsuario('Vero', ['ventas'], ids => { guardado = ids; });
      out.sinPin = !document.querySelector('#menuModal.show');
      isAdmin = true;
      Menu.configurarUsuario('Vero', ['ventas'], ids => { guardado = ids; });
      const m = document.getElementById('menuModal');
      out.titulo = m.querySelector('h2').textContent;
      out.marcadas = [...m.querySelectorAll('[data-tid]:checked')].map(c => c.dataset.tid);
      out.sinAdmin = ![...m.querySelectorAll('[data-tid]')].some(c => ['empleados', 'auditoria', 'meli', 'deposito'].includes(c.dataset.tid));
      m.querySelector('[data-tid="mensajes"]').checked = true;
      await m.querySelector('#menuOk').onclick();
      out.guardado = guardado;
      Menu.configurarUsuario('Vero', ['ventas'], ids => { guardado = ids; });
      m.querySelector('#menuTodas').click(); await m.querySelector('#menuOk').onclick();
      out.todas = guardado;
      localStorage.removeItem('ss_menu_tabs');
      return out;
    });
    assert.deepEqual(r.usuario, ['ventas', 'comunicacion'], 'manda lo elegido para el usuario');
    assert.equal(r.pagina, 'ventas', 'si estaba en una pestaña que no puede ver, pasa a la primera que sí');
    assert.deepEqual(r.sinUsuario, ['deposito'], 'sin nada elegido para el usuario queda la del aparato');
    assert.equal(r.resumenTodo, 'Ve todas las pestañas');
    assert.match(r.resumen3, /^Ve 3 de \d+ pestañas$/);
    assert.ok(r.sinPin, 'sin PIN no se puede cambiar');
    assert.equal(r.titulo, '🧭 Qué ve Vero');
    assert.deepEqual(r.marcadas, ['ventas']);
    assert.ok(r.sinAdmin, 'las pestañas de admin no se reparten');
    assert.deepEqual(r.guardado, ['ventas', 'mensajes']);
    assert.equal(r.todas, null, 'con todas marcadas se guarda "ve todo"');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Menú: al abrir la app se usan las pestañas guardadas del usuario mientras llegan las de Firestore (no se ven todas un rato)', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(() => {
      currentUser = { uid: 'UV', email: 'ventas@tt.com' };
      localStorage.setItem('ss_permisos_UV', JSON.stringify(['ventas', 'stock']));
      permisosCargados = false; permisosDB = {};
      const antes = permisosPropios();
      // llegan las de Firestore (el admin cambió algo): mandan esas y se guardan para la próxima
      permisosCargados = true; permisosDB = { UV: ['ventas'] };
      const despues = permisosPropios();
      return { antes, despues };
    });
    assert.deepEqual(r.antes, ['ventas', 'stock']);
    assert.deepEqual(r.despues, ['ventas']);
    const html = readFileSync(resolve(raiz, 'index.html'), 'utf8');
    const i = html.indexOf('fbListenPermisos(); // las pestañas de este usuario');
    assert.ok(i > 0 && i < html.indexOf('iniciarMenu(); // el menú por grupos'), 'se piden antes de armar el menú');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
