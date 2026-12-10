import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { IDLE_NOTICE, isConversationActivity, LIVE_FIRST_WAKE_SECONDS, LIVE_IDLE_SECONDS, shouldCloseOnPause } from '../lib/live-idle.ts';

test('Niza se desactiva a los 15 segundos de silencio, dentro de lo que permite la API (5 a 60)', () => {
  assert.equal(LIVE_IDLE_SECONDS, 15);
  assert.ok(LIVE_IDLE_SECONDS >= 5 && LIVE_IDLE_SECONDS <= 60);
  assert.match(IDLE_NOTICE, /15 segundos de silencio/);
  assert.ok(LIVE_FIRST_WAKE_SECONDS > LIVE_IDLE_SECONDS);
});

test('el silencio solo cierra si ya hubo conversación y no hay una consulta en curso', () => {
  assert.equal(shouldCloseOnPause({ activitySeen: true, pendingCalls: 0, responseBusy: false }), true);
  assert.equal(shouldCloseOnPause({ activitySeen: false, pendingCalls: 0, responseBusy: false }), false);
  assert.equal(shouldCloseOnPause({ activitySeen: true, pendingCalls: 1, responseBusy: false }), false);
  assert.equal(shouldCloseOnPause({ activitySeen: true, pendingCalls: 0, responseBusy: true }), false, 'una búsqueda del modelo sigue siendo trabajo aunque aún no haya función');
});

test('transcripciones, respuestas y reanudación cuentan como actividad', () => {
  for (const type of ['session.resumed', 'session.input_transcript.delta', 'session.output_transcript.done', 'response.event', 'response.output_item.done']) assert.equal(isConversationActivity(type), true, type);
  for (const type of ['session.started', 'session.paused', 'session.usage.updated', undefined]) assert.equal(isConversationActivity(type), false, String(type));
});

test('la sesión se crea con ese silencio y el panel cierra de verdad al recibir la pausa', () => {
  const session = readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8');
  assert.match(session, /idle_timeout_s: LIVE_IDLE_SECONDS/);
  assert.doesNotMatch(session, /idle_timeout_s: 20/);
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /message\.type === "session\.paused"[\s\S]{0,520}finishSession\(\)/);
  assert.match(panel, /pendingCallsRef\.current \+= 1/);
  assert.match(panel, /response\.completed/);
  assert.match(panel, /scheduleCloseAfterWork\(\)/);
  assert.match(panel, /LIVE_IDLE_SECONDS \* 1000/);
  assert.match(panel, /NO_SPEECH_NOTICE/);
});
