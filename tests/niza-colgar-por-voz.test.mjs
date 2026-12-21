import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HANGUP_GAP_MS, HANGUP_SETTLE_MS, HangUpListener, isHangUpPhrase, hangUpShouldWait, HANGUP_REPLY_WAIT_MS, HANGUP_WORK_WAIT_MS, HANGUP_AFTER_VOICE_MS, isNizaFarewell, endsWithHangUp, isConfirmingFarewell, farewellWaitsForReply } from '../lib/live-hangup.ts';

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
  assert.match(panel, /hangUpShouldWait\(Date\.now\(\) - startedAt, waitForReply && \(workingNow\(\) \|\| nizaTalking\), savingNow\)/);
  const motors = readFileSync(new URL('../lib/niza-instructions.ts', import.meta.url), 'utf8');
  assert.match(motors, /HANGUP_DELEGATION_INSTRUCTION/);
  const route = readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8');
  assert.match(route, /LIVE_HANGUP_INSTRUCTION,/);
});

test('tras despedirse corta en 5 s como máximo; solo un guardado en curso alarga la espera (Luis, 14-dic-2026)', () => {
  assert.equal(HANGUP_REPLY_WAIT_MS, 5000);
  assert.equal(hangUpShouldWait(0, false, false), false, 'sin nada en curso corta de inmediato');
  assert.equal(hangUpShouldWait(HANGUP_REPLY_WAIT_MS - 1, true, false), true);
  assert.equal(hangUpShouldWait(HANGUP_REPLY_WAIT_MS, true, false), false, 'una respuesta o bandera pegada no pasa de 5 s');
  assert.equal(hangUpShouldWait(HANGUP_REPLY_WAIT_MS, false, true), true, 'un guardado en curso sí espera');
  assert.equal(hangUpShouldWait(HANGUP_WORK_WAIT_MS - 1, false, true), true);
  assert.equal(hangUpShouldWait(HANGUP_WORK_WAIT_MS, false, true), false);
});

test('si Niza solo se despide, se corta apenas termina de hablar', () => {
  for (const said of ['Chao.', 'Chao, Luis.', 'Hasta luego, Luis. Que estés bien.', 'Listo, chao.', 'Nos vemos.', 'Hasta mañana, doctor.']) assert.equal(isNizaFarewell(said), true, said);
  for (const said of ['¿Algo más?', 'Chao, ¿quieres que guarde la evolución?', 'La paciente de las diez confirmó por correo.', 'Hola Luis, ¿en qué te ayudo?', '', 'Hasta luego tienes tres citas más hoy en la tarde con pacientes nuevos y controles']) assert.equal(isNizaFarewell(said), false, said);
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /session\.output_transcript\.delta/);
  assert.match(panel, /if \(isNizaFarewell\(nizaSaidRef\.current\)\) hangUpByVoiceRef\.current\(\);/);
  assert.ok(HANGUP_AFTER_VOICE_MS <= 1000);
  // Codex PR 931: turno separado por el reloj del texto, y si el profesional habla se anula la despedida pendiente.
  assert.match(panel, /now - nizaSaidAtRef\.current > HANGUP_GAP_MS/);
  assert.match(panel, /input_audio_buffer\.speech_started" \|\| message\.type === "session\.input_transcript\.delta" \|\| message\.type === "session\.input_transcript\.done"/);
});

test('los nuevos fragmentos no cancelan ni reinician una despedida ya aceptada', () => {
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  const listener = panel.slice(panel.indexOf('const listenForHangUp ='), panel.indexOf('const workingNow ='));
  assert.match(listener, /hangUpRequestedRef\.current\) return/);
  assert.match(listener, /hangUpSettleTimerRef\.current = window\.setTimeout/);
  assert.doesNotMatch(listener, /hangUpTimerRef/);
  const farewell = panel.slice(panel.indexOf('const hangUpByVoice ='), panel.indexOf('const hangUpByVoiceRef'));
  assert.match(farewell, /hangUpRequestedRef\.current = true/);
  assert.match(farewell, /savingNow = .*pendingCallsRef\.current > 0/);
});

test('el cierre libera la captura antes de confirmar consumo y el detector local espera el cierre', () => {
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  const close = panel.slice(panel.indexOf('const finishSession ='), panel.indexOf('finishRef.current = finishSession'));
  assert.match(close, /session\.close/);
  assert.match(close, /releaseMicStream\(streamRef\.current\);\s*releaseMicHold\(\);\s*streamRef\.current = null/);
  assert.match(close, /closeTimerRef\.current = window\.setTimeout/);
  assert.match(panel, /open: \(\) => sessionOpenRef\.current && voiceStatusRef\.current !== "closing"/);
  assert.match(panel, /const localReady = !chatOpen && .*voiceStatus === "unconfirmed" \|\| voiceStatus === "error".*!sessionIdRef\.current && !peerRef\.current/);
  assert.match(panel, /const wakeReady = localReady && !dictatingEvolution && !native.active/);
  assert.match(panel, /claps\.pause\(\);\s*wake\.pause\(\)/);
  const wake = readFileSync(new URL('../components/use-niza-wake.ts', import.meta.url), 'utf8');
  assert.match(wake, /if \(!ready\) \{\s*if \(armed\) resumeAfterLive\.current = true;\s*return;/);
  assert.match(wake, /releaseMicHold\(\);\s*const r = new Engine/);
  assert.match(wake, /Audio de conversación liberado · reactivando escucha local/);
  assert.match(wake, /retry\.current = window\.setTimeout\(listen, 350\)/);
});

test('cuelga a la primera con las frases que probó Luis (14-dic-2026)', () => {
  for (const phrase of ['Niza, adiós, corta.', 'Nisa, adiós, corta.', 'Corta.', 'Niza, corta', 'Adiós, eso es todo, gracias.', 'Adiós. Eso es todo. Gracias.', 'Adiós, eso es todo.', 'Niza, adiós', 'Gracias, adiós.', 'Adiós, gracias, Niza.', 'Ya, Nisa, corta.']) {
    assert.equal(endsWithHangUp(phrase), true, phrase);
    assert.equal(isConfirmingFarewell(phrase), false, phrase + ': despedida sola, corta sin esperar la respuesta de Niza');
  }
  // La transcripción junta lo anterior con la despedida: cuenta si termina en despedida.
  assert.equal(endsWithHangUp('¿Qué citas tengo mañana? Niza, adiós, corta.'), true);
  for (const phrase of ['Corta la receta ahí. Gracias.', 'Gracias, eso es todo.', 'Listo.', 'Terminar la evolución.', 'Adiós a las caries de la 36, anota eso.']) assert.equal(endsWithHangUp(phrase), false, phrase);
  // «sí, chao» sí espera a que Niza ejecute la confirmación.
  for (const phrase of ['Sí, chao.', 'Dale, chao.', 'Ok, corta.']) assert.equal(isConfirmingFarewell(phrase), true, phrase);
});

test('una despedida sola corta de inmediato; solo «sí, chao» espera la respuesta de Niza', () => {
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /const hangUpByVoice = \(waitForReply = false\) =>/);
  assert.match(panel, /endsWithHangUp\(phrase\)\) hangUpByVoiceRef\.current\(farewellWaitsForReply\(phrase\)\)/);
  assert.match(panel, /endsWithHangUp\(text\)\) hangUpByVoiceRef\.current\(farewellWaitsForReply\(text\)\)/);
});

test('respaldo: Niza se despide con frases más largas y igual corta', () => {
  for (const said of ['Adiós, Luis. Que tengas un excelente día.', 'De nada, Luis. ¡Hasta luego!', 'Con gusto. Chao.', 'Chao, Luis, que tengas un buen día.']) assert.equal(isNizaFarewell(said), true, said);
  for (const said of ['Hasta luego tienes 3 citas más hoy.', 'Adiós, ¿seguro que quieres cortar?']) assert.equal(isNizaFarewell(said), false, said);
});

test('orden y despedida en la misma frase: primero se ejecuta la orden (Codex, PR 934)', () => {
  assert.equal(endsWithHangUp('Guarda el borrador de presupuesto. Chao.'), true);
  assert.equal(farewellWaitsForReply('Guarda el borrador de presupuesto. Chao.'), true);
  assert.equal(farewellWaitsForReply('Niza, adiós, corta.'), false);
  assert.equal(farewellWaitsForReply('Sí, chao.'), true);
});
