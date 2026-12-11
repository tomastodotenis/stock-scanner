import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp } from './harness.mjs';

// Firestore simulado: guarda quién escucha cada ruta y todo lo que se escribe.
const armarFalso = () => {
  window.__subs = {}; window.__escritos = []; window.__cortes = 0;
  const ruta = a => a.slice(1).join('/');
  return () => ({
    db: {},
    collection: (...a) => ({ path: ruta(a) }), doc: (...a) => ({ path: ruta(a) }),
    query: (c) => ({ path: c.path }), where: () => null, orderBy: () => null, limit: () => null,
    onSnapshot: (ref, f) => { window.__subs[ref.path] = f; return () => { window.__cortes++; }; },
    setDoc: async (ref, data, op) => { window.__escritos.push({ tipo: 'set', path: ref.path, data, merge: !!(op && op.merge) }); },
    addDoc: async (ref, data) => { window.__escritos.push({ tipo: 'add', path: ref.path, data }); return {}; },
    serverTimestamp: () => 'TS',
  });
};

test('Mensajes: lista, aviso de mensaje nuevo, abrir chat, marcar leído, enviar y cerrar sesión', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(async (armar) => {
      const fb = eval('(' + armar + ')')();
      const out = { modulo: typeof window.Mensajes, sinGlobalesViejas: ['usuariosDB', 'chatsDB', 'chatAbierto', 'msgNombre'].every(n => typeof window[n] === 'undefined') };
      const toasts = [], push = []; let tonos = 0;
      document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
      document.getElementById('page-mensajes').classList.add('active');
      Mensajes.iniciar({ fb, usuario: () => ({ uid: 'yo' }), nombreYo: () => 'Tomi', toast: t => toasts.push(t), esc: escHtml, logError: () => {},
        enLinea: u => u === 'mati', tono: () => { tonos++; }, vibrar: () => {}, notificarPush: id => push.push(id) });
      out.escucha = Object.keys(window.__subs).sort();
      const S = window.__subs;
      const perfiles = [{ id: 'yo', data: () => ({ nombre: 'Tomi' }) }, { id: 'mati', data: () => ({ nombre: 'Mati' }) }, { id: 'ana', data: () => ({ email: 'ana@x.com' }) }];
      S.perfiles({ forEach: f => perfiles.forEach(f) });
      const chat = (at, texto) => ({ docs: [{ id: 'mati_yo', data: () => ({ tipo: 'dm', miembros: ['mati', 'yo'], ultimoMsg: texto, ultimoDe: 'mati', ultimoDeNombre: 'Mati', ultimoAt: at, leido: {} }) }] });
      S.chats(chat(1000, 'hola'));            // carga inicial: no suena
      S['chats/todos']({ exists: () => false });
      const tab = () => document.querySelector('.tab[data-tab="mensajes"]').textContent;
      out.inicial = { toasts: toasts.length, tonos, tab: tab() };
      const lista = document.getElementById('msgLista');
      out.lista = { texto: lista.textContent, filas: lista.querySelectorAll('.msg-fila').length, enLinea: lista.querySelectorAll('.msg-dot.on').length, sinLeer: lista.querySelectorAll('.msg-fila.no-leido').length };
      out.primera = lista.querySelectorAll('.msg-fila b')[1].textContent; // el chat con mensajes sin leer va arriba

      S.chats(chat(2000, 'llegó mercadería'));  // mensaje nuevo sin tener el chat abierto: avisa
      out.aviso = { toasts: toasts.slice(), tonos };

      msgAbrir('mati_yo', 'mati');
      S['chats/mati_yo/mensajes']({ docs: [
        { id: 'm2', data: () => ({ de: 'mati', texto: '<b>ojo</b>\nsegunda línea', at: 2000 }) },
        { id: 'm1', data: () => ({ de: 'yo', texto: 'hola', at: 1000 }) },
      ] });
      const hilo = document.getElementById('msgHilo');
      out.hilo = { burbujas: hilo.querySelectorAll('.msg-burbuja').length, mias: hilo.querySelectorAll('.msg-burbuja.mia').length, sinHtml: !hilo.querySelector('.msg-texto b'), br: hilo.querySelectorAll('.msg-texto br').length,
        orden: [...hilo.querySelectorAll('.msg-texto')].map(x => x.textContent) };
      out.conv = { titulo: document.getElementById('msgConvTitulo').textContent, sub: document.getElementById('msgConvSub').textContent, llamar: document.getElementById('msgLlamarBtn').style.display, lista: document.getElementById('msgListaView').style.display };
      out.leido = { escrito: window.__escritos.some(e => e.path === 'chats/mati_yo' && e.data.leido && e.data.leido.yo === 'TS'), tab: tab() };

      window.__escritos.length = 0;
      const caja = document.getElementById('msgTexto');
      caja.value = '  Ya lo bajo  ';
      await msgEnviar();
      const add = window.__escritos.find(e => e.tipo === 'add'), meta = window.__escritos.find(e => e.tipo === 'set');
      out.envio = { add: add && { path: add.path, texto: add.data.texto, de: add.data.de, deNombre: add.data.deNombre }, meta: meta && { miembros: meta.data.miembros, ultimoMsg: meta.data.ultimoMsg, merge: meta.merge }, push: push.slice(), cajaVacia: caja.value === '' };

      window.__escritos.length = 0;
      await Mensajes.avisoChat('ana', '📞 Llamada perdida');
      out.avisoLlamada = window.__escritos.map(e => e.path).sort();

      msgVolver();
      out.volver = document.getElementById('msgListaView').style.display;
      const cortesAntes = window.__cortes;
      Mensajes.detener();
      out.detener = { cortes: window.__cortes - cortesAntes, tab: tab(), chats: Object.keys(Mensajes._test.chats()).length };
      return out;
    }, armarFalso.toString());

    assert.equal(r.modulo, 'object');
    assert.ok(r.sinGlobalesViejas, 'el estado del chat ya no vive en index.html');
    assert.deepEqual(r.escucha, ['chats', 'chats/todos', 'perfiles']);
    assert.deepEqual(r.inicial, { toasts: 0, tonos: 0, tab: '💬 Mensajes (1)' });
    assert.equal(r.lista.filas, 3); // Todos + Mati + Ana
    assert.match(r.lista.texto, /Todos/); assert.match(r.lista.texto, /Mati/); assert.match(r.lista.texto, /ana/);
    assert.equal(r.lista.enLinea, 1); assert.equal(r.lista.sinLeer, 1);
    assert.equal(r.primera, 'Mati');
    assert.equal(r.aviso.tonos, 1);
    assert.deepEqual(r.aviso.toasts, ['💬 Mati: llegó mercadería']);
    assert.deepEqual(r.hilo, { burbujas: 2, mias: 1, sinHtml: true, br: 1, orden: ['hola', '<b>ojo</b>segunda línea'] });
    assert.equal(r.conv.titulo, 'Mati'); assert.match(r.conv.sub, /En línea/); assert.equal(r.conv.llamar, ''); assert.equal(r.conv.lista, 'none');
    assert.deepEqual(r.leido, { escrito: true, tab: '💬 Mensajes' });
    assert.deepEqual(r.envio, {
      add: { path: 'chats/mati_yo/mensajes', texto: 'Ya lo bajo', de: 'yo', deNombre: 'Tomi' },
      meta: { miembros: ['mati', 'yo'], ultimoMsg: 'Ya lo bajo', merge: true },
      push: ['mati_yo'], cajaVacia: true,
    });
    assert.deepEqual(r.avisoLlamada, ['ana_yo', 'ana_yo/mensajes'].map(x => 'chats/' + x));
    assert.equal(r.volver, 'block');
    assert.equal(r.detener.cortes, 3); assert.equal(r.detener.tab, '💬 Mensajes'); assert.equal(r.detener.chats, 0);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Mensajes: el canal Todos muestra el autor, oculta Llamar y un mensaje con el chat abierto se marca leído sin avisar', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate((armar) => {
      const fb = eval('(' + armar + ')')();
      const toasts = [];
      document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
      document.getElementById('page-mensajes').classList.add('active');
      Mensajes.iniciar({ fb, usuario: () => ({ uid: 'yo' }), nombreYo: () => 'Tomi', toast: t => toasts.push(t), esc: escHtml, logError: () => {}, enLinea: () => false, tono: () => {}, vibrar: () => {} });
      const S = window.__subs;
      S.perfiles({ forEach: () => {} });
      S.chats({ docs: [] });
      const todos = at => ({ exists: () => true, data: () => ({ tipo: 'todos', ultimoMsg: 'reunión 10hs', ultimoDe: 'mati', ultimoDeNombre: 'Mati', ultimoAt: at, leido: {} }) });
      S['chats/todos'](todos(1000));
      const vacia = /Cuando otros usuarios entren/.test(document.getElementById('msgLista').textContent);
      const prev = document.querySelector('#msgLista .msg-prev').textContent;
      msgAbrir('todos');
      S['chats/todos/mensajes']({ docs: [{ id: 'a', data: () => ({ de: 'mati', deNombre: 'Mati', texto: 'reunión 10hs', at: 1000 }) }] });
      window.__escritos.length = 0;
      S['chats/todos'](todos(3000)); // llega otro mientras lo estoy mirando
      return { vacia, prev, autor: document.querySelector('#msgHilo .msg-autor').textContent, llamar: document.getElementById('msgLlamarBtn').style.display,
        titulo: document.getElementById('msgConvTitulo').textContent, toasts, leido: window.__escritos.some(e => e.path === 'chats/todos' && e.data.leido),
        tab: document.querySelector('.tab[data-tab="mensajes"]').textContent };
    }, armarFalso.toString());
    assert.ok(r.vacia);
    assert.equal(r.prev, 'Mati: reunión 10hs');
    assert.equal(r.autor, 'Mati');
    assert.equal(r.llamar, 'none');
    assert.equal(r.titulo, '📢 Todos');
    assert.deepEqual(r.toasts, []);
    assert.ok(r.leido);
    assert.equal(r.tab, '💬 Mensajes');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});

test('Mensajes: confirmación de entregado y de lectura (✓, ✓✓, ✓✓ azul) y quién lo vio en Todos', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(async (armar) => {
      const fb = eval('(' + armar + ')')();
      const toasts = [];
      document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
      document.getElementById('page-mensajes').classList.add('active');
      Mensajes.iniciar({ fb, usuario: () => ({ uid: 'yo' }), nombreYo: () => 'Tomi', toast: t => toasts.push(t), esc: escHtml, logError: () => {}, enLinea: () => false });
      const S = window.__subs, out = {};
      const perfiles = [{ id: 'yo', data: () => ({ nombre: 'Tomi' }) }, { id: 'mati', data: () => ({ nombre: 'Mati' }) }, { id: 'ana', data: () => ({ nombre: 'Ana' }) }];
      S.perfiles({ forEach: f => perfiles.forEach(f) });
      const dm = extra => ({ docs: [{ id: 'mati_yo', data: () => ({ tipo: 'dm', miembros: ['mati', 'yo'], ultimoMsg: 'hola', ultimoDe: 'yo', ultimoAt: 3000, leido: { yo: 3000 }, ...extra }) }] });
      S.chats(dm({}));
      S['chats/todos']({ exists: () => false });
      out.listaEnviado = document.getElementById('msgLista').querySelector('.msg-tick').textContent;

      msgAbrir('mati_yo', 'mati');
      S['chats/mati_yo/mensajes']({ docs: [
        { id: 'p', data: () => ({ de: 'yo', texto: 'enviando', at: 4000 }), metadata: { hasPendingWrites: true } },
        { id: 'b', data: () => ({ de: 'yo', texto: 'segundo', at: 3000 }) },
        { id: 'a', data: () => ({ de: 'yo', texto: 'primero', at: 2000 }) },
      ] });
      const ticks = () => [...document.querySelectorAll('#msgHilo .msg-tick')].map(t => t.textContent + (t.classList.contains('leido') ? ' azul' : ''));
      out.sinNada = ticks();
      S.chats(dm({ entregado: { mati: 3500 }, leido: { yo: 3000, mati: 2500 } }));  // le llegaron los dos, leyó el primero
      out.mitad = ticks();
      msgInfo('b'); out.infoB = toasts[toasts.length - 1];

      // Me llega un mensaje con el chat cerrado: queda marcado como entregado (sin marcar leído)
      msgVolver(); window.__escritos.length = 0;
      S.chats({ docs: [{ id: 'ana_yo', data: () => ({ tipo: 'dm', miembros: ['ana', 'yo'], ultimoMsg: 'che', ultimoDe: 'ana', ultimoAt: 5000, leido: {} }) }] });
      out.entregadoEscrito = window.__escritos.filter(e => e.path === 'chats/ana_yo').map(e => Object.keys(e.data));

      // Canal Todos: cuántos lo vieron
      msgAbrir('todos');
      S['chats/todos']({ exists: () => true, data: () => ({ tipo: 'todos', ultimoMsg: 'aviso', ultimoDe: 'yo', ultimoAt: 6000, leido: { ana: 6100 }, entregado: { mati: 6050 } }) });
      S['chats/todos/mensajes']({ docs: [{ id: 't1', data: () => ({ de: 'yo', texto: 'aviso', at: 6000 }) }] });
      out.todos = { vistos: document.querySelector('#msgHilo .msg-vistos').textContent, ticks: ticks() };
      msgInfo('t1'); out.infoTodos = toasts[toasts.length - 1];
      Mensajes.detener();
      return out;
    }, armarFalso.toString());
    assert.equal(r.listaEnviado, '✓', 'en la lista, mi último mensaje muestra su estado');
    assert.deepEqual(r.sinNada, ['✓', '✓', '🕓']);
    assert.deepEqual(r.mitad, ['✓✓ azul', '✓✓', '🕓'], 'leído el primero, entregado el segundo');
    assert.match(r.infoB, /Entregado/);
    assert.deepEqual(r.entregadoEscrito, [['entregado']]);
    assert.equal(r.todos.vistos, '👁 1/2');
    assert.deepEqual(r.todos.ticks, ['✓✓'], 'a los dos les llegó, uno solo lo vio');
    assert.match(r.infoTodos, /Lo vieron \(1\/2\): Ana · Le llegó a: Mati/);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
