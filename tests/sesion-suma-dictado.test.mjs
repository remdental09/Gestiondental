import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mergeIntoSession, sessionLabel } from '../lib/dictation/session-merge.ts';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const BASE = ['Motivo de consulta', 'Control de implantes.', '', 'Procedimientos realizados', 'Se realiza destartraje supragingival.', '', 'Plan de tratamiento', 'Control en 7 días.'].join('\n');

test('rectificar la misma sesión: lo nuevo se suma en su sección y nada de lo anterior se pierde', () => {
  const added = ['Procedimientos realizados', 'Se realiza pulido coronario.', '', 'Indicaciones', 'Cepillado interdental.'].join('\n');
  const merged = mergeIntoSession(BASE, added);
  for (const line of BASE.split('\n').filter(Boolean)) assert.ok(merged.includes(line), `conserva: ${line}`);
  assert.match(merged, /Se realiza destartraje supragingival\.\nSe realiza pulido coronario\.\n\nPlan de tratamiento/);
  assert.match(merged, /Indicaciones\nCepillado interdental\.$/);
});

test('lo repetido no se duplica pero tampoco reemplaza', () => {
  const merged = mergeIntoSession(BASE, 'Procedimientos realizados\nSe realiza destartraje supragingival.\nSe aplica flúor.');
  assert.equal(merged.split('destartraje supragingival').length - 1, 1);
  assert.match(merged, /Se aplica flúor\./);
});

test('una sección nueva va antes de la transcripción completa', () => {
  const withTranscript = `${BASE}\n\nTranscripción completa\nhice destartraje`;
  const merged = mergeIntoSession(withTranscript, 'Indicaciones\nControl de placa.');
  assert.ok(merged.indexOf('Indicaciones') < merged.indexOf('Transcripción completa'));
});

test('sin texto nuevo, la atención queda igual; sin atención previa, queda lo nuevo', () => {
  assert.equal(mergeIntoSession(BASE, ''), BASE);
  assert.equal(mergeIntoSession('', 'Examen\nSin hallazgos.'), 'Examen\nSin hallazgos.');
});

test('etiqueta de la sesión con fecha y hora de Chile', () => {
  assert.equal(sessionLabel({ clinicalDate: '2026-12-01', recordedAt: '2026-12-01T23:58:00Z' }), '01-12-2026 · 20:58 h');
});

test('botones: el de arriba abre sesión nueva y el de la atención rectifica la misma', () => {
  const dictation = read('components/clinical-dictation.tsx');
  const rail = read('components/evolution-rail.tsx');
  assert.match(dictation, /Dictar nueva sesión/);
  assert.match(dictation, /updateEvolution/);
  assert.match(dictation, /mergeIntoSession/);
  assert.match(rail, /Esta sesión/);
  assert.match(read('lib/dictation/proposal.ts'), /sessionContext/);
});

test('cada botón del riel explica qué hace y Cobrar se distingue de Presup.', () => {
  const rail = read('components/evolution-rail.tsx');
  for (const key of ['dictar', 'presupuestar', 'realizado', 'cobrar', 'control', 'cita', 'whatsapp', 'documento']) assert.match(rail, new RegExp(`${key}: \\{ title:`), key);
  assert.match(rail, /role="tooltip"/);
  assert.match(rail, /group-hover\/tip:opacity-100/);
  assert.match(rail, /data-testid="rail-ayuda"/);
  assert.match(rail, /Presup\. es el precio del plan; Cobrar es el dinero que entra/);
});
