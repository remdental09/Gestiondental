import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HANGUP_GAP_MS, HANGUP_SETTLE_MS, HangUpListener, isHangUpPhrase, hangUpShouldWait, HANGUP_REPLY_WAIT_MS, HANGUP_WORK_WAIT_MS } from '../lib/live-hangup.ts';

test('cuelga con despedidas y órdenes de cortar dichas solas (pedido de Luis, 14-dic-2026)', () => {
  for (const phrase of ['Terminar.', 'Chao', 'Chao, Niza.', 'Ya, chao.', 'Cuelga', 'Colgar', 'Hasta acá nomás.', 'Hasta aquí no más', 'Listo, gracias, chao', 'Terminemos la conversación', 'Corta la llamada', 'Nos vemos', 'Adiós Niza', 'Bueno, eso sería todo, chao', 'Termina la llamada', 'Ok, hasta luego', 'Apágate', 'Gracias Niza, nos vemos mañana', 'Finalizar sesión', 'Ya, terminamos.', 'Suelta el micrófono', 'Cierra la conversación', 'Chaíto']) {
    assert.equal(isHangUpPhrase(phrase), true, phrase);
  }
});

test('no cuelga con órdenes de trabajo, dictados ni con «listo» o «gracias» (eso es volver al micrófono)', () => {
  for (const phrase of ['Terminar la evolución', 'Termina el tratamiento', 'Corta la receta ahí', 'Listo', 'Gracias, eso es todo', 'Vuelve al micrófono', 'El paciente dijo chao y se fue', 'Cierra', 'Cierra la ventana', 'termina', 'hasta acá', 'Hasta ahí', 'Chao dolor', 'terminó la endodoncia', 'Nada más', 'Cancela la cita', 'Corta el hilo dental', '']) {
    assert.equal(isHangUpPhrase(phrase), false, phrase);
  }
});

test('junta los trozos de una frase y empieza otra tras una pausa', () => {
  const l = new HangUpListener();
  l.push('Hasta acá', 1000, 0, 400);
  assert.equal(l.settled(1000 + HANGUP_SETTLE_MS - 1), null, 'espera a que termine la frase');
  l.push(' nomás.', 1300, 450, 900);
  assert.equal(isHangUpPhrase(l.settled(1300 + HANGUP_SETTLE_MS)), true);
  // Una frase anterior no se pega a la nueva: «chao» de hace rato + «terminar la evolución» no cuelga.
  l.push('Terminar la evolución', 1300 + HANGUP_GAP_MS + 10, 900 + HANGUP_GAP_MS + 10, 3500);
  assert.equal(isHangUpPhrase(l.settled(10000)), false);
});

test('el panel corta igual que el botón y espera un guardado en curso', () => {
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /listenForHangUp\(message\);/);
  assert.match(panel, /session\.input_transcript\.delta/);
  assert.match(panel, /finishRef\.current\(\);\n    };\n    attempt\(\);/);
  assert.match(panel, /hangUpShouldWait\(/);
  // «sí, chao» con una delegación o respuesta en curso: espera (Codex, PR 919).
  assert.match(panel, /const busy = workingNow\(\);/);
  const motors = readFileSync(new URL('../lib/niza-instructions.ts', import.meta.url), 'utf8');
  assert.match(motors, /HANGUP_DELEGATION_INSTRUCTION/);
  const route = readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8');
  assert.match(route, /LIVE_HANGUP_INSTRUCTION,/);
});

test('la despedida simple tiene un límite breve y el trabajo clínico conserva el margen anterior', () => {
  assert.equal(hangUpShouldWait(0, false, false), false);
  assert.equal(hangUpShouldWait(HANGUP_REPLY_WAIT_MS - 1, true, false), true);
  assert.equal(hangUpShouldWait(HANGUP_REPLY_WAIT_MS, true, false), false);
  assert.equal(hangUpShouldWait(HANGUP_REPLY_WAIT_MS, true, true), true);
  assert.equal(hangUpShouldWait(HANGUP_WORK_WAIT_MS - 1, true, true), true);
  assert.equal(hangUpShouldWait(HANGUP_WORK_WAIT_MS, true, true), false);
});

test('los nuevos fragmentos no cancelan ni reinician una despedida ya aceptada', () => {
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  const listener = panel.slice(panel.indexOf('const listenForHangUp ='), panel.indexOf('const workingNow ='));
  assert.match(listener, /hangUpRequestedRef\.current\) return/);
  assert.match(listener, /hangUpSettleTimerRef\.current = window\.setTimeout/);
  assert.doesNotMatch(listener, /hangUpTimerRef/);
  const farewell = panel.slice(panel.indexOf('const hangUpByVoice ='), panel.indexOf('const hangUpByVoiceRef'));
  assert.match(farewell, /hangUpRequestedRef\.current = true/);
  assert.match(farewell, /protectedWork.*pendingCallsRef\.current > 0/);
});

test('el cierre libera la captura antes de confirmar consumo y el detector local espera el cierre', () => {
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  const close = panel.slice(panel.indexOf('const finishSession ='), panel.indexOf('finishRef.current = finishSession'));
  assert.match(close, /session\.close/);
  assert.match(close, /releaseMicStream\(streamRef\.current\);\s*releaseMicHold\(\);\s*streamRef\.current = null/);
  assert.match(close, /closeTimerRef\.current = window\.setTimeout/);
  assert.match(panel, /open: \(\) => sessionOpenRef\.current && voiceStatusRef\.current !== "closing"/);
  assert.match(panel, /const wakeReady = voiceStatus === "idle" \|\| voiceStatus === "closed" \|\| \(voiceStatus === "unconfirmed" && !sessionIdRef\.current && !peerRef\.current\)/);
  const wake = readFileSync(new URL('../components/use-niza-wake.ts', import.meta.url), 'utf8');
  assert.match(wake, /if \(!ready\) \{\s*if \(armed\) resumeAfterLive\.current = true;\s*return;/);
  assert.match(wake, /releaseMicHold\(\);\s*const r = new Engine/);
  assert.match(wake, /Audio de conversación liberado · reactivando escucha local/);
  assert.match(wake, /retry\.current = window\.setTimeout\(listen, 350\)/);
});
