import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { IDLE_NOTICE, isConversationActivity, isLiveWorking, isSilenceBreaker, LIVE_FIRST_WAKE_SECONDS, LIVE_IDLE_SECONDS, LIVE_WORK_MAX_SECONDS, silenceVerdict, WORK_LIMIT_NOTICE } from '../lib/live-idle.ts';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const S = 1000;
const clock = (over = {}) => ({ now: 0, startedAt: 0, lastActivityAt: null, working: false, lastWorkAt: null, holdSeconds: 0, ...over });

test('Niza se desactiva a los 15 segundos de silencio', () => {
  assert.equal(LIVE_IDLE_SECONDS, 15);
  assert.match(IDLE_NOTICE, /15 segundos de silencio/);
  assert.equal(LIVE_FIRST_WAKE_SECONDS, LIVE_IDLE_SECONDS);
});

test('sin trabajo, 15 segundos de silencio después de lo último que se dijo la apagan', () => {
  assert.deepEqual(silenceVerdict(clock({ now: 24 * S, lastActivityAt: 10 * S })), { close: false });
  assert.deepEqual(silenceVerdict(clock({ now: 25 * S, lastActivityAt: 10 * S })), { close: true, reason: 'idle' });
});

test('pedido de Luis (11-dic-2026): mientras Niza trabaja el silencio NO corre, aunque pasen minutos', () => {
  // Pidió una receta y se quedó callado; Niza lleva 2 minutos usando las herramientas de SpeakDent.
  for (const seconds of [16, 30, 60, 120, LIVE_WORK_MAX_SECONDS - 1]) {
    assert.deepEqual(silenceVerdict(clock({ now: (10 + seconds) * S, lastActivityAt: 10 * S, working: true, lastWorkAt: (10 + seconds) * S })), { close: false }, seconds + ' s trabajando');
  }
});

test('los 15 segundos cuentan recién desde que terminó el trabajo', () => {
  // Habló a los 10 s, Niza trabajó hasta los 70 s: a los 80 s sigue, a los 85 s se apaga.
  const after = now => silenceVerdict(clock({ now: now * S, lastActivityAt: 10 * S, lastWorkAt: 70 * S }));
  assert.deepEqual(after(71), { close: false });
  assert.deepEqual(after(84), { close: false });
  assert.deepEqual(after(85), { close: true, reason: 'idle' });
  // Si Niza dice el resultado, el silencio cuenta desde su última palabra.
  assert.deepEqual(silenceVerdict(clock({ now: 85 * S, lastActivityAt: 78 * S, lastWorkAt: 70 * S })), { close: false });
});

test('mostrar algo o esperar una tarea no amplía el silencio', () => {
  for (const holdSeconds of [0, 60, 90]) {
    assert.deepEqual(silenceVerdict(clock({ now: 14 * S, lastActivityAt: 0, holdSeconds })), { close: false });
    assert.deepEqual(silenceVerdict(clock({ now: 15 * S, lastActivityAt: 0, holdSeconds })), { close: true, reason: 'idle' });
  }
});

test('tope de trabajo para cuidar los créditos: 3 minutos sin ninguna conversación', () => {
  assert.ok(LIVE_WORK_MAX_SECONDS >= 120, 'margen razonable para una receta, un certificado o una búsqueda larga');
  assert.deepEqual(silenceVerdict(clock({ now: (10 + LIVE_WORK_MAX_SECONDS) * S, lastActivityAt: 10 * S, working: true })), { close: true, reason: 'work_limit' });
  assert.match(WORK_LIMIT_NOTICE, /3 minutos/);
});

test('si nadie habla en los primeros 15 s se apaga, salvo que esté trabajando', () => {
  assert.deepEqual(silenceVerdict(clock({ now: 14 * S })), { close: false });
  assert.deepEqual(silenceVerdict(clock({ now: 15 * S })), { close: true, reason: 'no_speech' });
  assert.deepEqual(silenceVerdict(clock({ now: 30 * S, working: true })), { close: false });
});

test('trabajo = función de SpeakDent, respuesta del modelo o delegación aún sin respuesta', () => {
  assert.equal(isLiveWorking({ pendingCalls: 0, responseBusy: false }), false);
  assert.equal(isLiveWorking({ pendingCalls: 1, responseBusy: false }), true);
  assert.equal(isLiveWorking({ pendingCalls: 0, responseBusy: true }), true);
  assert.equal(isLiveWorking({ pendingCalls: 0, responseBusy: false, delegating: true }), true);
});

test('solo eventos de voz reinician el silencio', () => {
  for (const type of ['session.input_transcript.delta', 'session.output_transcript.delta', 'session.output_audio.delta', 'input_audio_buffer.speech_started', 'input_audio_buffer.speech_stopped']) assert.equal(isSilenceBreaker(type), true, type);
  for (const type of ['session.started', 'session.paused', 'session.usage.updated', 'session.resumed', 'session.delegation.created', 'response.event', undefined]) assert.equal(isSilenceBreaker(type), false, String(type));
  for (const type of ['session.started', 'session.paused', 'session.usage.updated', undefined]) assert.equal(isConversationActivity(type), false, String(type));
});

test('la sesión se crea sin idle_timeout_s (OpenAI pausaba la voz en plena tarea) y el panel lleva el reloj', () => {
  const session = (read('../app/api/live/session/route.ts') + read('../lib/niza-instructions.ts'));
  assert.doesNotMatch(session, /^\s*idle_timeout_s:/m);
  const panel = read('../components/gpt-live-panel.tsx');
  assert.match(panel, /startSilenceClock\(\)/);
  assert.match(panel, /silenceVerdict\(\{/);
  assert.match(panel, /session\.delegation\.created"\) \{ delegatingRef\.current = true/);
  assert.match(panel, /pendingCallsRef\.current \+= 1/);
  assert.match(panel, /pendingCallsRef\.current - 1\);\s*markWork\(\)/);
  assert.match(panel, /response\.completed/);
  assert.match(panel, /WORK_LIMIT_NOTICE/);
  assert.match(panel, /NO_SPEECH_NOTICE/);
  // session.paused ya no cierra la llamada por sí sola.
  assert.doesNotMatch(panel, /message\.type === "session\.paused"/);
});

 test('cierre automático cancela el reloj antes de cerrar el transporte',()=>{
 const panel=read('../components/gpt-live-panel.tsx');
 assert.match(panel,/voiceStatusRef\.current === "closing"\) return/);
 assert.match(panel,/holdSeconds: 0/);
 assert.match(panel,/response\.done/);
 assert.match(panel,/response\.cancelled/);
 });

// Luis (15-dic-2026): «se desconecta a los 15 segundos mientras está cancelando una hora o reagendando un paciente».
test('pregunta pendiente al anular o mover una cita: espera 45 s la respuesta, no 15', async () => {
  const { LIVE_ANSWER_IDLE_SECONDS, ANSWER_IDLE_NOTICE } = await import('../lib/live-idle.ts');
  assert.equal(LIVE_ANSWER_IDLE_SECONDS, 45);
  // Niza preguntó «¿Confirmas que anulo la hora de las 10?» a los 10 s y Luis lo está pensando.
  const asked = now => silenceVerdict(clock({ now: now * S, lastActivityAt: 10 * S, lastWorkAt: 9 * S, awaitingAnswer: true }));
  assert.deepEqual(asked(25), { close: false });
  assert.deepEqual(asked(54), { close: false });
  assert.deepEqual(asked(55), { close: true, reason: 'unanswered' });
  assert.match(ANSWER_IDLE_NOTICE, /45 segundos/);
  // No afirma que no se hizo nada: la pregunta pudo venir después de terminar (Codex).
  assert.doesNotMatch(ANSWER_IDLE_NOTICE, /No hizo/);
  assert.match(ANSWER_IDLE_NOTICE, /Revisa la pantalla/);
  // Sin pregunta pendiente siguen los 15 s.
  assert.deepEqual(silenceVerdict(clock({ now: 25 * S, lastActivityAt: 10 * S, awaitingAnswer: false })), { close: true, reason: 'idle' });
  // Trabajando nunca corta, haya o no pregunta.
  assert.deepEqual(silenceVerdict(clock({ now: 100 * S, lastActivityAt: 10 * S, working: true, awaitingAnswer: true })), { close: false });
});

test('qué cuenta como pregunta de Niza al profesional', async () => {
  const { endsWithQuestion, outputAwaitsAnswer } = await import('../lib/live-idle.ts');
  assert.equal(endsWithQuestion('Encontré la hora de Pérez a las 10. ¿Confirmas que la anulo?'), true);
  assert.equal(endsWithQuestion('¿Para qué día y hora la muevo? '), true);
  assert.equal(endsWithQuestion('«¿La dejo para el martes?»'), true);
  assert.equal(endsWithQuestion('¿Algo más? Listo, quedó anulada.'), false);
  assert.equal(endsWithQuestion('Listo, la hora quedó movida al martes a las 11.'), false);
  assert.equal(endsWithQuestion(undefined), false);
  for (const closer of ['Listo, la cita quedó anulada. ¿Algo más?', 'Quedó movida. ¿Te ayudo con algo más?', '¿Necesitas otra cosa?', '¿Algo más en que te ayude?']) assert.equal(endsWithQuestion(closer), false, closer);
  assert.equal(outputAwaitsAnswer(JSON.stringify({ needsVoiceConfirmation: true, confirmationId: 'x', question: '¿Anulo la cita?' })), true);
  assert.equal(outputAwaitsAnswer(JSON.stringify({ needsOverlapConfirmation: true })), true);
  assert.equal(outputAwaitsAnswer(JSON.stringify({ inProgress: true, nextQuestion: '¿Qué hora?' })), true);
  assert.equal(outputAwaitsAnswer(JSON.stringify({ done: true, cancelled: true })), false);
  assert.equal(outputAwaitsAnswer('texto suelto'), false);
});

test('el panel: la voz de Niza que aún suena y la pregunta pendiente frenan el reloj; la voz del profesional lo devuelve a 15 s', () => {
  const panel = read('../components/gpt-live-panel.tsx');
  assert.match(panel, /if \(active\) \{ const now = Date\.now\(\); lastActivityAtRef\.current = now;/);
  assert.match(panel, /awaitingAnswer: awaitingAnswerRef\.current/);
  assert.match(panel, /if \(outputAwaitsAnswer\(output\)\) awaitingAnswerRef\.current = true/);
  assert.match(panel, /session\.output_transcript\.done" && endsWithQuestion\(/);
  // Solo palabras del profesional (no un ruido) responden la pregunta (17-dic-2026).
  assert.match(panel, /if \(heardWords\(message\)\) \{ awaitingAnswerRef\.current = false;/);
  assert.match(panel, /ANSWER_IDLE_NOTICE/);
  // El cierre por despedida (PR 931/934) no pasa por el reloj de silencio: sigue igual.
  assert.match(panel, /endsWithHangUp\(text\)\) hangUpByVoiceRef\.current\(farewellWaitsForReply\(text\)\)/);
});

test('receta a medias (Luis, 17-dic-2026: «cuando la estaba enviando se apagó por los 15 seg»): espera 45 s, no 15', async () => {
  const { TASK_OPEN_NOTICE, LIVE_ANSWER_IDLE_SECONDS } = await import('../lib/live-idle.ts');
  // Niza dijo «la envío» (sin signo de pregunta) y la receta sigue sin enviar: a los 16 s no corta.
  assert.deepEqual(silenceVerdict(clock({ now: 26 * S, lastActivityAt: 10 * S, taskOpen: true })), { close: false });
  assert.deepEqual(silenceVerdict(clock({ now: (10 + LIVE_ANSWER_IDLE_SECONDS) * S, lastActivityAt: 10 * S, taskOpen: true })), { close: true, reason: 'task' });
  assert.match(TASK_OPEN_NOTICE, /45 segundos/);
  assert.match(TASK_OPEN_NOTICE, /retoma/);
  // Terminada (enviada) vuelve a los 15 s de siempre.
  assert.deepEqual(silenceVerdict(clock({ now: 25 * S, lastActivityAt: 10 * S, taskOpen: false })), { close: true, reason: 'idle' });
});

test('si el profesional habló y Niza aún no contesta, no se corta a los 15 s', async () => {
  const { nizaOwesReply } = await import('../lib/live-idle.ts');
  assert.equal(nizaOwesReply(20 * S, 10 * S), true); // «sí, envíala» después de lo último que dijo Niza
  assert.equal(nizaOwesReply(10 * S, 20 * S), false); // Niza ya contestó
  assert.equal(nizaOwesReply(null, 20 * S), false);
  assert.deepEqual(silenceVerdict(clock({ now: 30 * S, lastActivityAt: 10 * S, owesReply: true })), { close: false });
  assert.deepEqual(silenceVerdict(clock({ now: 55 * S, lastActivityAt: 10 * S, owesReply: true })), { close: true, reason: 'no_report' });
});

test('un ruido sin palabras no borra la pregunta pendiente de Niza', async () => {
  const { heardWords } = await import('../lib/live-idle.ts');
  assert.equal(heardWords({ type: 'input_audio_buffer.speech_started' }), false);
  assert.equal(heardWords({ type: 'session.input_transcript.delta', delta: '' }), false);
  assert.equal(heardWords({ type: 'session.input_transcript.done', transcript: ' … ' }), false);
  assert.equal(heardWords({ type: 'session.input_transcript.done', transcript: 'sí' }), true);
  assert.equal(heardWords({ type: 'session.input_transcript.delta', delta: 'en' }), true);
  const panel = read('../components/gpt-live-panel.tsx');
  assert.match(panel, /if \(heardWords\(message\)\) \{ awaitingAnswerRef\.current = false;/);
  assert.match(panel, /taskOpen = taskIsActive\(task, now\) && task\.at >= connectedAtRef\.current/);
});

test('un turno posterior a herramienta conserva la voz 45 segundos', () => {
  assert.deepEqual(silenceVerdict(clock({now: 16000, lastActivityAt: 0, lastWorkAt: 0, afterTool: true})), {close:false});
  assert.deepEqual(silenceVerdict(clock({now: 45000, lastActivityAt: 0, lastWorkAt: 0, afterTool: true})), {close:true, reason:'after_tool'});
  assert.deepEqual(silenceVerdict(clock({now: 15000, lastActivityAt: 0, lastWorkAt: 0})), {close:true, reason:'idle'});
});
test('error de inicio conserva ventana de recuperación sin atribuir voz previa', () => {
  assert.deepEqual(silenceVerdict(clock({now: 16000, startupRejected: true})), {close:false});
  assert.deepEqual(silenceVerdict(clock({now: 45000, startupRejected: true})), {close:true, reason:'startup_error'});
});
