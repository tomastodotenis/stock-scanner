import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp } from './harness.mjs';

// Un </div> de más dejaba varias pantallas fuera del contenedor de la app y aparecía un hueco en blanco arriba.
test('todas las pantallas están dentro del contenedor de la app y arrancan pegadas a la barra de pestañas', async () => {
  const { page, errores, cerrar } = await abrirApp({});
  try {
    const r = await page.evaluate(() => {
      const fuera = [...document.querySelectorAll('.page')].filter(p => !p.closest('#appShell')).map(p => p.id);
      document.getElementById('loginScreen').style.display = 'none'; document.getElementById('appShell').style.display = 'flex';
      const tops = new Set();
      for (const t of ['scanner', 'stock', 'mensajes', 'ranking', 'promos', 'planilla']) { switchTab(t); tops.add(Math.round(document.getElementById('page-' + t).getBoundingClientRect().top)); }
      return { fuera, tops: tops.size };
    });
    assert.deepEqual(r.fuera, []);
    assert.equal(r.tops, 1, 'todas las pantallas empiezan a la misma altura');
    assert.deepEqual(errores, []);
  } finally { await cerrar(); }
});
