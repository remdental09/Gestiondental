import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CALL_DROP_AFTER_MS, CALL_RESUME_MIN_INTERRUPTION_MS, callStillInterrupted, markCallAudioInterrupted, markCallAudioResumed, takeCallInterruptionResume } from '../lib/live-call-interruption.ts';

// Llamada telefónica (15-dic-2026): la conversación se corta sola, suelta el micrófono y al volver se reconecta.

const memory = () => { const data = new Map(); return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k) }; };
const live = { muted: false, readyState: 'live' };

test('se corta recién pasado el mínimo que cuenta como llamada, para que siempre pueda reanudarse', () => {
  assert.ok(CALL_DROP_AFTER_MS > CALL_RESUME_MIN_INTERRUPTION_MS);
});

test('el audio sigue tomado: sesión interrumpida, todas las pistas mudas o terminadas, o conexión caída', () => {
  assert.equal(callStillInterrupted({ audioSessionState: 'interrupted', tracks: [live] }), true);
  assert.equal(callStillInterrupted({ tracks: [{ muted: true, readyState: 'live' }] }), true);
  assert.equal(callStillInterrupted({ tracks: [{ muted: false, readyState: 'ended' }] }), true);
  assert.equal(callStillInterrupted({ tracks: [live], peerState: 'disconnected' }), true);
  assert.equal(callStillInterrupted({ tracks: [live], peerState: 'failed' }), true);
});

test('un aviso breve que ya volvió no corta la conversación', () => {
  assert.equal(callStillInterrupted({ audioSessionState: 'active', tracks: [live], peerState: 'connected' }), false);
  assert.equal(callStillInterrupted({ tracks: [] }), false, 'sin pistas todavía (conectando) no cuenta');
  assert.equal(callStillInterrupted({ tracks: [{ muted: true }, live] }), false, 'una pista viva basta');
});

test('una llamada de más del mínimo deja una reanudación válida; una de menos, no', () => {
  const store = memory();
  markCallAudioInterrupted(1_000, store);
  markCallAudioResumed(1_000 + CALL_DROP_AFTER_MS + 20_000, store);
  assert.equal(takeCallInterruptionResume(1_000 + CALL_DROP_AFTER_MS + 21_000, store), true);
  assert.equal(takeCallInterruptionResume(1_000 + CALL_DROP_AFTER_MS + 22_000, store), false, 'se consume una sola vez');
  const brief = memory();
  markCallAudioInterrupted(1_000, brief);
  markCallAudioResumed(1_000 + CALL_RESUME_MIN_INTERRUPTION_MS - 1, brief);
  assert.equal(takeCallInterruptionResume(1_000 + CALL_RESUME_MIN_INTERRUPTION_MS, brief), false);
});

test('el panel corta la conversación en la llamada y no avisa de micrófonos', () => {
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /scheduleCallDropRef\.current\(\)/);
  assert.match(panel, /onFailed: what => \{ if \(what === "mic"\) dropSession\(\)/);
});
