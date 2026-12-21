// Regresión de seguridad: los datos tecleados, pegados o importados se escapan antes de insertarse como HTML.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('la tabla de pacientes se construye con textContent y el panel de extracción escapa su contenido', () => {
  const src = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /<td>\$\{record\.pseudonym_id\}<\/td>/);
  assert.doesNotMatch(src, /<td>\$\{row\.evidence\}<\/td>/);
  assert.ok((src.match(/cell\.textContent = String\(value \?\? ''\)/g) || []).length >= 1);
  const flow = fs.readFileSync(new URL('../flow.mjs', import.meta.url), 'utf8');
  assert.match(flow, /mountExtractorPanel/);
  const panel = fs.readFileSync(new URL('../vendor/cmo-ds/cmo-extractor-panel.js', import.meta.url), 'utf8');
  assert.match(panel, /escapeHtml/);
});
