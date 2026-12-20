import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { liveComputerFunctions, liveComputerNames, LIVE_COMPUTER_INSTRUCTION, LIVE_COMPUTER_KEYS } from '../lib/live-computer-tools.ts';
import { liveUiFunctions, liveUiNames } from '../lib/live-ui.ts';
import { runLiveComputer } from '../lib/live-computer.ts';
import { consultNizaManual } from '../lib/niza-manual.ts';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('Niza como persona: mirar, clic, escribir, teclas y listas están declarados y conectados', () => {
  assert.deepEqual([...liveComputerNames].sort(), ['choose_option', 'click', 'find_ui_element', 'look_at_screen', 'press_key', 'scroll_to_element', 'stop_ui_actions', 'type_text']);
  assert.deepEqual(liveComputerFunctions.map(f => f.name).sort(), [...liveComputerNames].sort());
  for (const name of liveComputerNames) assert.ok(liveUiNames.has(name) && liveUiFunctions.some(f => f.name === name), name);
  const panel = read('components/gpt-live-panel.tsx');
  assert.match(panel, /liveComputerNames\.has\(item\.name\) \? await runLiveComputer/);
  const session = (read('app/api/live/session/route.ts') + read('lib/niza-instructions.ts'));
  assert.match(session, /LIVE_COMPUTER_INSTRUCTION/);
  assert.match(session, /look_at_screen/);
});

test('Niza como persona: lo delicado sigue pidiendo el «sí» hablado y no hay ventanas', () => {
  for (const name of ['click', 'type_text', 'press_key']) {
    const tool = liveComputerFunctions.find(f => f.name === name);
    assert.ok(tool.parameters.properties.confirmationId, name);
  }
  const code = read('lib/live-computer.ts');
  assert.match(code, /needsSpokenYes\(el, label\) && !approved\) return askVoiceConfirmation\("click"/);
  assert.match(code, /needsSpokenYes\(activates \? target : submitter, acting\) && !approved/);
  assert.match(code, /settleAlertDialog/);
  assert.match(code, /protectedControl\(el, label\)\) { pointAt\(el\); return PAYMENT_VOID_MESSAGE; }/);
  assert.doesNotMatch(code, /HUMAN_ONLY/);
  assert.match(code, /type === "password"/);
  assert.doesNotMatch(code, /window\.confirm|alert\(/);
});

test('Niza como persona: teclas permitidas y regla general', () => {
  assert.ok(LIVE_COMPUTER_KEYS.includes('Escape') && LIVE_COMPUTER_KEYS.includes('Enter') && LIVE_COMPUTER_KEYS.includes('Shift+Tab'));
  assert.ok(!LIVE_COMPUTER_KEYS.includes('Delete'), 'Suprimir fuera de una caja podría borrar algo sin preguntar');
  assert.match(LIVE_COMPUTER_INSTRUCTION, /Nunca le pidas al profesional que toque la pantalla/);
  assert.match(LIVE_COMPUTER_INSTRUCTION, /antes de decir que no se puede/);
});

test('Niza como persona: sin pantalla responde sin romperse', async () => {
  assert.equal((await runLiveComputer('look_at_screen', {})).message, 'No hay pantalla disponible.');
});

test('Niza como persona: el manual la orienta cuando no hay función específica', () => {
  for (const phrase of ['¿Qué ves en la pantalla?', 'Abre el menú de los tres puntos', 'Cierra esa ventana'])
    assert.ok(consultNizaManual({ query: phrase }).topics.some(t => t.id === 'operar-como-persona'), phrase);
});
