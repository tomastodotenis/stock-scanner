import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp } from './harness.mjs';

test('Acceso: lista de cuentas habilitadas, admin por cuenta, PIN fuera del código y sesión al Worker', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(async () => {
      const out = {};
      out.sinPinEnCodigo = !document.documentElement.outerHTML.includes("ADMIN_PIN = '");
      // PIN: el de fábrica vale mientras no haya uno guardado
      accesoDB = null;
      out.fabrica = await pinAdminOk('1234'); out.otro = await pinAdminOk('9999');
      accesoDB = { emails: ['a@tt.com', 'yo@tt.com'], admins: ['yo@tt.com'], pinAdmin: await hashPinAdmin('4821') };
      out.nuevo = await pinAdminOk('4821'); out.fabricaYaNo = await pinAdminOk('1234');
      // Cuentas habilitadas y admin
      out.tiene = [accesoTiene(accesoDB, 'A@tt.com'), accesoTiene(accesoDB, 'x@otro.com'), accesoTiene(null, 'x@otro.com')];
      currentUser = { uid: 'U', email: 'yo@tt.com', getIdToken: async () => 'TOKEN' };
      out.adminYo = accesoEsAdmin();
      currentUser = { uid: 'U2', email: 'a@tt.com', getIdToken: async () => 'TOKEN2' };
      out.adminOtro = accesoEsAdmin();
      out.envuelto = window.fetch.toString().includes('MELI_WORKER_URL');
      return out;
    });
    assert.equal(r.sinPinEnCodigo, true, 'el PIN ya no está escrito en el código');
    assert.equal(r.fabrica, true); assert.equal(r.otro, false);
    assert.equal(r.nuevo, true); assert.equal(r.fabricaYaNo, false, 'cambiado el PIN, el de fábrica deja de andar');
    assert.deepEqual(r.tiene, [true, false, true], 'sin lista entra cualquiera; con lista solo los de la lista (sin importar mayúsculas)');
    assert.equal(r.adminYo, true); assert.equal(r.adminOtro, false, 'el PIN solo sirve en una cuenta administradora');
    assert.equal(r.envuelto, true);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Acceso: el Worker recibe la sesión de la app en cada consulta (y los demás sitios no)', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    // Se intercepta la red para ver los encabezados que salen de verdad
    const hdrs = [];
    await page.route('https://meli-proxy.tomastodotenis.workers.dev/**', r => { hdrs.push(['meli', r.request().headers().authorization || '']); r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }); });
    await page.route('https://odoo-proxy.tomastodotenis.workers.dev/**', r => { hdrs.push(['odoo', r.request().headers().authorization || '']); r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }); });
    await page.evaluate(async () => {
      currentUser = { uid: 'U', email: 'yo@tt.com', getIdToken: async () => 'TOKEN' };
      await fetch(MELI_WORKER_URL + '/status');
      await fetch(MELI_WORKER_URL + '/preguntas/app', { headers: { authorization: 'Bearer PROPIO' } });
      await fetch(ODOO_WORKER_URL + '/count');
    });
    assert.deepEqual(hdrs, [['meli', 'Bearer TOKEN'], ['meli', 'Bearer PROPIO'], ['odoo', 'Bearer TOKEN']]);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Acceso: en Usuarios el admin activa el control y da o saca acceso por cuenta', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(async () => {
      const escritos = [];
      window._fb = { ...window._fb, collection: (d, c) => c, doc: (d, c, i) => c + '/' + i,
        setDoc: async (ref, data) => { escritos.push([ref, JSON.parse(JSON.stringify(data))]); },
        getDocs: async () => ({ docs: [
          { id: 'U1', data: () => ({ nombre: 'Tomi', email: 'yo@tt.com' }) },
          { id: 'U2', data: () => ({ nombre: 'Ana', email: 'Ana@tt.com' }) },
          { id: 'U3', data: () => ({ nombre: 'Afuera', email: 'afuera@tt.com' }) },
        ] }) };
      currentUser = { uid: 'U1', email: 'yo@tt.com', getIdToken: async () => 'T' };
      isAdmin = true; document.getElementById('tabEmpleados').style.display = 'flex';
      window.confirm = () => true;
      accesoDB = null;
      switchTab('empleados'); await new Promise(res => setTimeout(res, 50));
      const out = { desactivado: document.getElementById('accCard').textContent.includes('desactivado') };
      await accesoActivar();
      out.activar = escritos.pop();
      accesoDB = { emails: ['yo@tt.com', 'ana@tt.com', 'nuevo@tt.com'], admins: ['yo@tt.com'] };
      renderUsuariosApp();
      out.filas = [...document.querySelectorAll('#usrList .sec-row')].map(f => f.textContent.replace(/\s+/g, ' '));
      out.pendientes = document.getElementById('accCard').textContent;
      await accesoCambiar('yo@tt.com', false); out.aMiMismo = escritos.length;
      await accesoCambiar('ana@tt.com', false); out.sacar = escritos.pop();
      await accesoAdmin('yo@tt.com', false); out.ultimoAdmin = escritos.length;
      return out;
    });
    assert.equal(r.desactivado, true);
    assert.equal(r.activar[0], 'acceso/lista');
    assert.deepEqual(r.activar[1].emails.sort(), ['afuera@tt.com', 'ana@tt.com', 'yo@tt.com']);
    assert.deepEqual(r.activar[1].admins, ['yo@tt.com']);
    assert.ok(r.filas.some(f => /Tomi.*Puede entrar · ⭐ Administrador/.test(f)));
    assert.ok(r.filas.some(f => /Ana.*Puede entrar.*Quitar acceso/.test(f)), 'el mail se compara sin mayúsculas');
    assert.ok(r.filas.some(f => /Afuera.*Sin acceso.*Dar acceso/.test(f)));
    assert.match(r.pendientes, /todavía no entraron: nuevo@tt\.com/);
    assert.equal(r.aMiMismo, 0, 'no te podés sacar el acceso a vos mismo');
    assert.deepEqual(r.sacar[1].emails, ['yo@tt.com', 'nuevo@tt.com']);
    assert.equal(r.ultimoAdmin, 0, 'tiene que quedar al menos un admin');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Acceso: lo que escribís para habilitar una cuenta no se borra cuando la lista se vuelve a dibujar', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(async () => {
      let card = document.getElementById('accCard');
      if (!card) { document.body.insertAdjacentHTML('beforeend', '<div id="accCard"></div>'); card = document.getElementById('accCard'); }
      document.body.appendChild(card); card.style.display = 'block'; // a la vista, para poder escribir
      isAdmin = true; usrPerfiles = [];
      accesoDB = { emails: ['yo@tt.com'], admins: ['yo@tt.com'], pinAdmin: 'x' };
      currentUser = { uid: 'U', email: 'yo@tt.com' };
      accesoPintarCard();
      const inp = document.getElementById('accNuevo');
      inp.focus(); inp.value = 'nuevo@tt.com';
      accesoPintarCard(); // llega una actualización de "en línea" mientras escribe
      const n = document.getElementById('accNuevo');
      const out = { valor: n.value, foco: document.activeElement === n };
      // sin modo admin avisa en vez de no hacer nada
      const toasts = []; window.showToast = (m) => toasts.push(m);
      isAdmin = false; await accesoCambiar('otro@tt.com', true);
      out.toast = toasts[0];
      return out;
    });
    assert.equal(r.valor, 'nuevo@tt.com');
    assert.equal(r.foco, true);
    assert.match(r.toast, /modo Admin/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
