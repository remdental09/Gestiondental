import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { closeFinishedDialogs, isFinishedDialog } from '../lib/live-cleanup.ts';

// Ventana falsa: lo justo para los selectores que usa live-cleanup.
function fakeDialog({ state = 'open', fields = false, closeButton = true } = {}) {
  const log = [];
  const close = { click: () => log.push('click') };
  return {
    log,
    getAttribute: name => name === 'data-state' ? state : null,
    querySelector: selector => selector.includes('dialog-close') ? (closeButton ? close : null) : (fields ? {} : null),
  };
}
const root = dialogs => ({ querySelectorAll: () => dialogs });

test('Niza cierra la ventana que ya solo muestra un resultado (p. ej. «✓ Correo enviado»)', () => {
  const sent = fakeDialog();
  assert.equal(isFinishedDialog(sent), true);
  assert.equal(closeFinishedDialogs(root([sent])), 1);
  assert.deepEqual(sent.log, ['click']);
});

test('no cierra ventanas con campos para escribir (se perdería lo dictado), ni cerradas, ni sin botón «Cerrar»', () => {
  const form = fakeDialog({ fields: true });
  const closed = fakeDialog({ state: 'closed' });
  const noClose = fakeDialog({ closeButton: false });
  assert.equal(closeFinishedDialogs(root([form, closed, noClose])), 0);
  assert.deepEqual([...form.log, ...closed.log], []);
  assert.equal(closeFinishedDialogs(null), 0);
});

test('tras enviar el correo, al volver al micrófono y al terminar la conversación se cierran las ventanas terminadas', () => {
  const ui = readFileSync(new URL('../lib/live-ui.ts', import.meta.url), 'utf8');
  assert.match(ui, /if \(sent\) \{[\s\S]*?DIALOG_CLOSE[\s\S]*?closer\?\.click\(\)/);
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /if \(ended && launcherUsedRef\.current && !handoffInProgress\.current && !handoffNotice\) closeFinishedDialogs\(\)/);
  assert.match(panel, /closeFinishedDialogs\(\); setLauncher\(true\)/);
});

// «Niza no sabe cerrar ventanas emergentes después de guardar» (Luis, 14-dic-2026).
import { hasUnsavedTyping, isCloseLabel } from '../lib/live-cleanup.ts';
import { voiceSavedClosesWindow } from '../lib/live-review-receipt.ts';
import { engineHomes } from '../lib/niza-engines.ts';
import { liveUiFunctions, liveUiNames } from '../lib/live-ui.ts';
import { nizaInstructions } from '../lib/niza-instructions.ts';

const typedDialog = ({ saved = false, values = [] } = {}) => ({
  getAttribute: name => name === 'data-live-saved' && saved ? 'true' : null,
  querySelectorAll: () => values.map(value => ({ value, getAttribute: () => null })),
});

test('«cierra» pregunta solo si se perdería algo escrito; una ventana ya guardada se cierra sin preguntar', () => {
  assert.equal(hasUnsavedTyping(typedDialog({ values: ['', '  '] })), false);
  assert.equal(hasUnsavedTyping(typedDialog({ values: ['Control en seis meses'] })), true);
  assert.equal(hasUnsavedTyping(typedDialog({ saved: true, values: ['Evolución ya guardada'] })), false);
});

test('reconoce los botones que cierran sin guardar, no los que anulan algo', () => {
  for (const label of ['Cerrar', 'cerrar', 'Cancelar', 'Volver', '×', 'Cerrar ficha de la pieza']) assert.equal(isCloseLabel(label), true, label);
  for (const label of ['Cancelar cita', 'Guardar', 'Cerrar sesión', 'Guardar igualmente con advertencias (solo evolución)']) assert.equal(isCloseLabel(label), false, label);
});

test('tras guardar la evolución por voz, la ventana del dictado se cierra sola (también con avisos); si quedó dudosa, no', () => {
  assert.equal(voiceSavedClosesWindow('verified'), true);
  assert.equal(voiceSavedClosesWindow('partial'), true);
  assert.equal(voiceSavedClosesWindow('uncertain'), false);
  assert.equal(voiceSavedClosesWindow('failed'), false);
  const dictation = readFileSync(new URL('../components/clinical-dictation.tsx', import.meta.url), 'utf8');
  assert.match(dictation, /voiceSavedClosesWindow\(receipt\.stage\)\) return output;\s*setTimeout\(\(\)=>closeRef\.current\(\), VOICE_SAVED_CLOSE_MS\);\s*return \{\.\.\.output,windowClosed:true\}/);
  assert.match(dictation, /<DialogContent data-live-saved=\{result\?\.ok \? "true" : undefined\}/);
});

test('Niza tiene close_window en todos los motores y sabe usarla al oír «cierra» y después de guardar', () => {
  assert.ok(liveUiNames.has('close_window'));
  const tool = liveUiFunctions.find(fn => fn.name === 'close_window');
  assert.ok(tool && /cierra/.test(tool.description) && tool.parameters.properties.confirmationId);
  assert.deepEqual(engineHomes('close_window'), ['directo']);
  for (const engine of ['directo', 'clinico', 'gestion']) assert.match(nizaInstructions(engine, { engines: true }, ''), /close_window/);
  const ui = readFileSync(new URL('../lib/live-ui.ts', import.meta.url), 'utf8');
  assert.match(ui, /if \(name === "close_window"\) return closeTopWindow\(args, approved\);/);
  assert.match(ui, /const confirmed = approved && closeAskedFor === dialog;/);
  assert.match(ui, /hasUnsavedTyping\(dialog\) && !confirmed\) \{\s*closeAskedFor = dialog;\s*return askVoiceConfirmation\("close_window"/);
});
