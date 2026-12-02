import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { abrirApp } from './harness.mjs';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');

test('Llamadas: una llamada entrante muestra la pantalla y rechazarla avisa a quien llama', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    await page.addScriptTag({ path: resolve(raiz, 'llamadas.js') });
    const r = await page.evaluate(() => {
      const escritos = []; let cb = null;
      const fb = () => ({
        db: {}, collection: (...a) => ({ a }), doc: (...a) => ({ a }), query: (...a) => a, where: (...a) => a,
        onSnapshot: (q, f) => { cb = f; return () => {}; },
        setDoc: async (ref, data) => { escritos.push(data); }, getDoc: async () => ({ exists: () => false }),
        addDoc: async () => ({}), serverTimestamp: () => Date.now()
      });
      const toasts = [];
      Llamadas.iniciar({ fb, uid: () => 'yo', nombre: u => 'Mati', toast: t => toasts.push(t), ctx: () => null, aviso: () => {} });
      cb({ docChanges: () => [{ type: 'added', doc: { id: 'c1', data: () => ({ de: 'mati', deNombre: 'Mati', para: 'yo', estado: 'sonando', at: Date.now() }) } }] });
      const visible = !!document.getElementById('llamadaOvl') && /Mati/.test(document.getElementById('llamadaOvl').textContent);
      const botones = !!document.getElementById('llamadaAceptar') && !!document.getElementById('llamadaRechazar');
      // segunda llamada mientras hay una en curso: responde "ocupado"
      cb({ docChanges: () => [{ type: 'added', doc: { id: 'c2', data: () => ({ de: 'otro', para: 'yo', estado: 'sonando', at: Date.now() }) } }] });
      Llamadas.rechazar();
      return { visible, botones, cierra: !document.getElementById('llamadaOvl'), estados: escritos.map(e => e.estado), enCurso: Llamadas.enCurso() };
    });
    assert.ok(r.visible && r.botones);
    assert.ok(r.cierra && !r.enCurso);
    assert.deepEqual(r.estados, ['ocupado', 'rechazada']);
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
