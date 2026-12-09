import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isMutatingButton, liveUiFunctions, liveUiNames, normalizeLabel, pickButton } from '../lib/live-ui.ts';

const buttons = ['Comprimir todo', 'Expandir todo', 'Ver anuladas (2)', 'Guardar evolución', 'Odontograma', 'Pieza o zona'].map((label, index) => ({ label, index }));

test('voz: encuentra el botón por su texto, sin tildes ni mayúsculas', () => {
  assert.equal(pickButton('comprimir todo', buttons).match.label, 'Comprimir todo');
  assert.equal(pickButton('ver anuladas', buttons).match.label, 'Ver anuladas (2)');
  assert.equal(pickButton('Ver anuladas', buttons).match.label, 'Ver anuladas (2)');
  assert.equal(pickButton('odontograma', buttons).match.label, 'Odontograma');
});

test('voz: si dos botones calzan, pregunta cuál en vez de adivinar', () => {
  const result = pickButton('todo', buttons);
  assert.equal(result.match, undefined);
  assert.deepEqual(result.ambiguous, ['Comprimir todo', 'Expandir todo']);
  assert.deepEqual(pickButton('inexistente', buttons), {});
});

test('voz: comprimir, expandir, filtrar, guardar y enviar no piden confirmación', () => {
  for (const label of ['Comprimir todo', 'Expandir todo', 'Ver anuladas (2)', 'Odontograma', 'Semana', 'Pieza o zona', 'Hoy', 'Guardar evolución', 'Aceptar y guardar', 'Enviar correo', 'Reenviar código']) assert.equal(isMutatingButton(label), false, label);
});

test('voz: eliminar, anular, descartar, cobrar, firmar y cerrar sesión sí piden confirmación', () => {
  for (const label of ['Sí, eliminar', 'Anular evolución', 'Cerrar sesión', 'Cancelar cita', 'Descartar', 'Cobrar', 'Firmar']) assert.equal(isMutatingButton(label), true, label);
});

test('las funciones de pantalla están declaradas y conectadas al asistente', () => {
  assert.deepEqual([...liveUiNames].sort(), liveUiFunctions.map(f => f.name).sort());
  assert.equal(normalizeLabel('  Ñandú  Á '), 'nandu a');
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /liveUiNames\.has\(item\.name\)/);
  const clinical = readFileSync(new URL('../lib/live-clinical.ts', import.meta.url), 'utf8');
  assert.match(clinical, /liveUiFunctions/);
  const session = readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8');
  assert.match(session, /press_button/);
});

test('voz: elige la opción de una lista por su texto y pregunta si hay varias parecidas', () => {
  const states = ['Sin hallazgos', 'Caries', 'Corona', 'Corona provisoria', 'Ausente'].map((label, index) => ({ label, index }));
  assert.equal(pickButton('sin hallazgos', states).match.label, 'Sin hallazgos');
  assert.equal(pickButton('ausente', states).match.label, 'Ausente');
  assert.equal(pickButton('corona', states).match.label, 'Corona');
  assert.deepEqual(pickButton('coro', states).ambiguous, ['Corona', 'Corona provisoria']);
});

test('la voz cubre listas y campos, usa el código automático primero y pregunta cuando duda', () => {
  assert.ok(liveUiNames.has('select_option') && liveUiNames.has('fill_field'));
  const session = readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8');
  assert.match(session, /pregunta siempre, sin miedo/);
  assert.match(session, /set_tooth_status, set_tooth_surface/);
  assert.match(session, /select_option/);
  const ui = readFileSync(new URL('../lib/live-ui.ts', import.meta.url), 'utf8');
  assert.match(ui, /runControlAction/);
});
