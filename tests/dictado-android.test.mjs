import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('móvil usa WebRTC sobre la misma pista sin abrir SpeechRecognition', () => {
  const engine = readFileSync(new URL('../lib/dictation/audio-transcription.ts', import.meta.url), 'utf8');
  assert.match(engine, /if \(isMobile\(\)\) \{ realtime\(\); return; \}/);
  assert.match(engine, /startRealtimePreview\(session.stream/);
});

test('las respuestas dictadas se detienen por silencio del audio, sin depender del texto en vivo', () => {
  const dialog = readFileSync(new URL('../components/clinical-dictation.tsx', import.meta.url), 'utf8');
  const answer = dialog.slice(dialog.indexOf('const dictateAnswer'), dialog.indexOf('const structure ='));
  assert.match(answer, /stopOnSilenceMs: 8_000/);
});
