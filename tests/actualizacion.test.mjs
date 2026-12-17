import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

const raiz = resolve(dirname(new URL(import.meta.url).pathname), '..');
const html = readFileSync(resolve(raiz, 'index.html'), 'utf8');

test('Actualización: ya no hay cartel; se recarga sola al abrir y al volver después de un rato, nunca a mitad de algo', () => {
  assert.doesNotMatch(html, /Hay una actualización disponible/);
  assert.doesNotMatch(html, /showUpdateBanner/);
  assert.match(html, /checkForUpdate\('inicio'\);/, 'revisa apenas abre');
  assert.match(html, /if\(motivo==='inicio'\|\|\(motivo==='vuelve'&&!hayAlgoAMedias\(\)\)\)aplicarActualizacion\(b\);/);
  assert.match(html, /Date\.now\(\)-_ocultaDesde>=2\*60\*1000/, 'al volver, solo si estuvo un rato sin usarse');
  assert.match(html, /sessionStorage\.getItem\('ss_upd_intento'\)===build\)return;/, 'nunca en bucle');
  assert.match(html, /window\.Ingresos\.enEdicion\(\)\)return true;/, 'no recarga con un ingreso a medio cargar');
});
