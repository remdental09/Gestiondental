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

test('voz: comprimir, expandir, filtrar y cambiar de pestaña no piden confirmación', () => {
  for (const label of ['Comprimir todo', 'Expandir todo', 'Ver anuladas (2)', 'Odontograma', 'Semana', 'Pieza o zona', 'Hoy']) assert.equal(isMutatingButton(label), false, label);
});

test('voz: guardar, eliminar, anular, enviar y similares sí piden confirmación', () => {
  for (const label of ['Guardar evolución', 'Aceptar y guardar', 'Sí, eliminar', 'Anular evolución', 'Enviar correo', 'Cerrar sesión', 'Cancelar cita', 'Descartar', 'Marcar como pagado']) assert.equal(isMutatingButton(label), true, label);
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
