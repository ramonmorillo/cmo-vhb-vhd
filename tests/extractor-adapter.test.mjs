import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {evaluate, legacy, current, levelOf, FACTORS} from '../scripts/eval-extractor.mjs';
import {GOLD, REFERENCE_DATE} from './fixtures/extractor-gold.js';
import {extract, analyzeUncertainty, buildInterview} from '../vendor/cmo-ds/cmo-clinical-extractor.js';
import {adapter, withCase, scoreWith} from '../extractor/adapter.js';
import {loadApp} from './load-app.mjs';

const E = loadApp();
const run = (t, o = {}) => extract(t, adapter, {referenceDate: REFERENCE_DATE, ...o});

test('banco sintético: ≥30 casos, conjuntos dev/eval separados, ids únicos', () => {
  assert.ok(GOLD.length >= 30); assert.equal(new Set(GOLD.map(c => c.id)).size, GOLD.length);
  assert.ok(GOLD.filter(c => c.set === 'dev').length >= 10 && GOLD.filter(c => c.set === 'eval').length >= 15);
});
for (const set of ['dev', 'eval']) test(`evaluación (${set}): sin firmes indebidas, sin errores de valor/puntuación y mejor sensibilidad que el extractor anterior`, () => {
  const cs = GOLD.filter(c => c.set === set), a = evaluate(legacy, cs).t, b = evaluate(current, cs).t;
  assert.equal(b.unsafe, 0); assert.equal(b.wrongValue, 0); assert.equal(b.scoring, 0); assert.equal(b.priorityDiff, 0);
  assert.ok(b.tp >= a.tp && b.fp <= a.fp);
  assert.ok(b.tp / (b.tp + b.fn) >= 0.9, 'sensibilidad ≥ 90 % en el banco sintético');
});
test('regresión: el motor original calculateStratification da lo mismo para las respuestas de referencia (instantánea)', () => {
  const snap = JSON.parse(fs.readFileSync(new URL('./fixtures/calc-snapshot.json', import.meta.url), 'utf8'));
  for (const c of GOLD) assert.deepEqual(levelOf(Object.entries(c.gold).filter(([, g]) => g !== 'review')), snap[c.id], c.id);
});
test('el adaptador no reimplementa el cálculo: la puntuación sale de calculateStratification (pesos y reglas de seguridad intactos)', () => {
  assert.deepEqual(scoreWith(E, {cirrosis_descompensada: 'yes'}), {total: 2, level: 2}); // regla de seguridad: nivel ≥2
  assert.deepEqual(scoreWith(E, {cirrosis: 'yes', trasplante: 'yes', tratamiento_complejo: 'yes', adherencia_suboptima: 'yes'}), {total: 14, level: 1});
  assert.deepEqual(scoreWith(E, {}), {total: 0, level: 3});
});
test('las propuestas usan solo valores del modelo (yes/no; VHB/VHB-VHD)', () => {
  for (const c of GOLD) for (const v of Object.values(run(c.text).variables)) for (const p of v.proposals) if (p.value != null && typeof p.value !== 'object') {
    if (v.id === 'patientType') assert.ok(['VHB', 'VHB-VHD'].includes(p.value), `${c.id}/patientType: ${p.value}`); else assert.ok(['yes', 'no'].includes(p.value), `${c.id}/${v.id}: ${p.value}`);
  }
});
test('antecedentes familiares no se atribuyen al paciente', () => {
  assert.notEqual(run('Madre con cirrosis.').variables.cirrosis.status, 'green');
  assert.notEqual(run('Padre con VIH.').variables.vih_coinfeccion.status, 'green');
  assert.notEqual(run('Hermano trasplantado hepático.').variables.trasplante.status, 'green');
});
test('la ausencia de información nunca es un valor seguro', () => {
  const r = run('Paciente en seguimiento.').variables;
  for (const id of Object.keys(r)) assert.equal(r[id].status, 'grey', id);
});
test('negación y exploración: «sin cirrosis» = No; «posible cirrosis» no es firme', () => {
  assert.equal(run('Sin cirrosis.').variables.cirrosis.value, 'no');
  assert.notEqual(run('Posible cirrosis a descartar.').variables.cirrosis.status, 'green');
  assert.notEqual(run('Serología VIH solicitada.').variables.vih_coinfeccion.status, 'green');
});
test('ventanas del propio modelo: descompensación ≤3 meses, cambio de antiviral <12 meses', () => {
  assert.equal(run('Ascitis en noviembre de 2026.').variables.cirrosis_descompensada.value, 'yes');
  assert.equal(run('Ascitis hace 8 meses.').variables.cirrosis_descompensada.value, 'no');
  assert.notEqual(run('Ascitis sin fecha.').variables.cirrosis_descompensada.status, 'green');
  assert.equal(run('Cambio de entecavir a tenofovir hace 4 meses.').variables.cambio_antiviral.value, 'yes');
  assert.equal(run('Cambio de entecavir a tenofovir hace 18 meses.').variables.cambio_antiviral.value, 'no');
});
test('negar solo uno de los signos de descompensación no basta (revisión)', () => {
  assert.notEqual(run('No presenta ascitis.').variables.cirrosis_descompensada.status, 'green');
  assert.equal(run('Sin descompensaciones.').variables.cirrosis_descompensada.value, 'no');
});
test('cortes del modelo: ≥5 medicamentos crónicos; el modelo no define corte de FG ni de adherencia → revisión', () => {
  assert.equal(run('Toma 5 medicamentos.').variables.polimedicacion.value, 'yes'); assert.equal(run('Toma 4 medicamentos.').variables.polimedicacion.value, 'no');
  assert.notEqual(run('Polimedicado.').variables.polimedicacion.status, 'green');
  assert.notEqual(run('FG 30 ml/min.').variables.insuficiencia_renal.status, 'green');
  assert.notEqual(run('Adherencia del 60%.').variables.adherencia_suboptima.status, 'green');
});
test('interacciones: variable manual, nunca verde ni confirmable en bloque', () => {
  const v = run('Interacciones farmacológicas relevantes con omeprazol. Sin interacciones.').variables.interacciones;
  assert.notEqual(v.status, 'green'); assert.equal(v.batchConfirmable, false);
});
test('tipo de paciente: VHD explícito → VHB-VHD; VHD pendiente → revisión; VHD en familiar no cuenta', () => {
  assert.equal(run('Paciente con VHB y VHD.').variables.patientType.value, 'VHB-VHD');
  assert.equal(run('Paciente con hepatitis B.').variables.patientType.value, 'VHB');
  assert.notEqual(run('Hepatitis B. Anti-VHD pendiente.').variables.patientType.status, 'green');
  assert.equal(run('Padre con VHD. Paciente con VHB.').variables.patientType.value, 'VHB');
});
test('determinismo', () => { const t = 'Varón con VHB y cirrosis. Toma 6 medicamentos.'; assert.deepEqual(run(t).variables, run(t).variables); });
test('entrevista local y análisis de incertidumbre con el motor original', () => {
  const res = run('Varón con VHB y cirrosis. Toma 6 medicamentos.'); assert.ok(buildInterview(res, adapter).items.length > 0);
  const confirmed = Object.fromEntries(Object.values(res.variables).filter(v => v.status === 'green' && v.id !== 'patientType').map(v => [v.id, v.value]));
  const u = analyzeUncertainty(withCase(E), confirmed);
  assert.equal(typeof u.reliable, 'boolean'); if (!u.reliable) assert.ok(u.reason);
});
test('cobertura: el adaptador declara tipo de paciente y los 12 factores del modelo', () => {
  assert.deepEqual(adapter.variables.map(v => v.id), ['patientType', ...FACTORS]); assert.equal(FACTORS.length, 12);
});
test('privacidad: sin red, almacenamiento persistente, consola ni reloj en el adaptador', () => {
  const src = fs.readFileSync(new URL('../extractor/adapter.js', import.meta.url), 'utf8');
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|localStorage|sessionStorage|indexedDB|console\.|new Date\(|Date\.now|innerHTML/.test(src));
});
test('configuración y motor de cálculo de app.js siguen fijados por hash (sin modificaciones)', () => {
  const src = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8'), h = t => crypto.createHash('sha256').update(t).digest('hex');
  const expected = JSON.parse(fs.readFileSync(new URL('./fixtures/motor.sha256.json', import.meta.url), 'utf8'));
  assert.equal(h(src.slice(0, src.indexOf('const STORAGE_KEYS'))), expected.configuracion);
  assert.equal(h(src.slice(src.indexOf('function calculateStratification'), src.indexOf('function renderResult'))), expected.calculo);
});

test('patientType: una negación en otra cláusula no descarta VHD ni convierte «VHB-VHD» en «VHB» firme', () => {
  const r = run('No hay dudas diagnósticas: VHB-VHD.').variables.patientType;
  assert.ok(!(r.status === 'green' && r.value === 'VHB'), 'no debe resultar VHB firme');
  assert.equal(run('Paciente con VHB-VHD.').variables.patientType.value, 'VHB-VHD');
  assert.equal(run('Hepatitis B crónica. Sin coinfección por VHD.').variables.patientType.value, 'VHB');
});
