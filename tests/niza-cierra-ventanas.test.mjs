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
