import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { abrirApp } from './harness.mjs';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');

test('Publicaciones: carpetas → lista para publicar; se tildan (tachadas, con quién y cuándo), urgentes primero', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'publicaciones.js') });
    const r = await page.evaluate(async () => {
      const guardado = {}, borrados = [];
      const fb = { db: {}, doc: (db, c, id) => id, collection: (db, c) => c, query: c => c, orderBy: () => 0, limit: () => 0,
        onSnapshot: (q, cb) => { cb({ docs: [] }); return () => {}; },
        setDoc: async (id, d, o) => { guardado[id] = { ...(o && o.merge ? guardado[id] : {}), ...d }; },
        deleteDoc: async id => { borrados.push(id); },
        writeBatch: () => { const ops = []; return { set: (id, d) => ops.push([id, d]), commit: async () => ops.forEach(([id, d]) => { guardado[id] = d; }) }; } };
      const toasts = [];
      window.confirm = () => true;
      Publicaciones.iniciar({ fb: () => fb, nombreYo: () => 'Tomi', toast: (m, t) => toasts.push([m, t]), esc: s => String(s ?? '').replace(/</g, '&lt;'), isAdmin: () => false });
      switchTab('publicaciones');
      const T = Publicaciones._test;
      // elegir una carpeta "madre": cada subcarpeta es una publicación
      const files = ['Listas/Hoka Bondi 9 Negro/1.jpg', 'Listas/Hoka Bondi 9 Negro/2.jpg', 'Listas/Joma Spin <Amarilla>/a.jpg'].map(p => ({ webkitRelativePath: p }));
      const deInput = T.nombresDeInput(files);
      const sola = T.nombresDeInput([{ webkitRelativePath: 'Paleta Dunlop/1.jpg' }]);
      await T.agregar(deInput);
      await T.agregar(['Paleta Dunlop', 'hoka  bondi 9 negro', '']); // la Hoka ya estaba: no se repite
      const ids = Object.values(T.datos).sort((a, b) => a.creadoEn - b.creadoEn).map(p => p.id);
      // la Paleta Dunlop urgente
      document.querySelector(`[data-pa="urg"][data-id="${ids[2]}"]`).click();
      await new Promise(r => setTimeout(r, 0));
      const ordenPend = [...document.querySelectorAll('#pubPend .pub-tit')].map(x => x.textContent);
      // tildar la Hoka
      const chk = document.querySelector(`.pub-chk[data-id="${ids[0]}"]`); chk.checked = true; chk.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 0));
      const hecha = document.querySelector('#pubHechas .pub-fila');
      // vaciar "Listas para publicar" (cualquier usuario, no solo admin)
      const vaciarVisible = document.getElementById('pubLimpiar').style.display !== 'none';
      const yaListas = Object.values(T.datos).filter(p => p.publicado).map(p => p.id);
      const titulos = [document.getElementById('pubTitPend').textContent, document.getElementById('pubTitListas').textContent];
      document.getElementById('pubLimpiar').click();
      await new Promise(r => setTimeout(r, 0));
      const vaciado = { visible: vaciarVisible, borrados: borrados.join() === yaListas.join(), quedan: Object.values(T.datos).length, botonDespues: document.getElementById('pubLimpiar').style.display };
      return { vaciado, titulos, deInput, sola, cuantas: ids.length, ordenPend, tab: document.querySelector('.tab[data-tab="publicaciones"]').textContent,
        hechaTachada: hecha.classList.contains('pub-hecha'), hechaTxt: hecha.textContent.replace(/\s+/g, ' '),
        guardadoHoka: { publicado: guardado[ids[0]].publicado, por: guardado[ids[0]].publicadoPor, tieneHora: !!guardado[ids[0]].publicadoEn },
        repetido: toasts.some(([m]) => /1 ya estaban/.test(m)), escapa: /Joma Spin &lt;Amarilla&gt;/.test(document.getElementById('pubPend').innerHTML) };
    });
    assert.deepEqual(r.titulos, ['📸 Fotos subidas a Drive (2)', '✅ Listas para publicar (1)']);
    assert.deepEqual(r.deInput, ['Hoka Bondi 9 Negro', 'Joma Spin <Amarilla>']);
    assert.deepEqual(r.sola, ['Paleta Dunlop'], 'si la carpeta tiene las fotos sueltas, es una sola publicación');
    assert.equal(r.cuantas, 3);
    assert.deepEqual(r.ordenPend, ['URGENTEPaleta Dunlop', 'Hoka Bondi 9 Negro', 'Joma Spin <Amarilla>'], 'las urgentes van arriba');
    assert.deepEqual(r.vaciado, { visible: true, borrados: true, quedan: 2, botonDespues: 'none' });
    assert.equal(r.tab, '📸 Publicaciones (2)');
    assert.ok(r.hechaTachada);
    assert.match(r.hechaTxt, /Hoka Bondi 9 Negro.*✅ Tomi · hoy/);
    assert.deepEqual(r.guardadoHoka, { publicado: true, por: 'Tomi', tieneHora: true });
    assert.ok(r.repetido && r.escapa);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
