import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Android e iPhone: la vista en vivo comparte la pista y evita un segundo micrófono', () => {
  const engine = readFileSync(new URL('../lib/dictation/audio-transcription.ts', import.meta.url), 'utf8');
  const live = readFileSync(new URL('../lib/dictation/live-transcription-preview.ts', import.meta.url), 'utf8');
  const browser = engine.slice(engine.indexOf('const startBrowserPreview'), engine.indexOf('new Recognition()'));
  assert.match(browser, /!canUseBrowserPreview\(\)/);
  assert.match(engine, /canUseBrowserPreview = \(\) => !IS_IOS && .*Android/);
  assert.match(engine, /openLiveTranscriptionPreview\(stream,/);
  assert.match(live, /peer\.addTrack\(track, stream\)/);
  assert.doesNotMatch(live, /getUserMedia/);
});

test('las respuestas dictadas se detienen por silencio del audio, sin depender del texto en vivo', () => {
  const dialog = readFileSync(new URL('../components/clinical-dictation.tsx', import.meta.url), 'utf8');
  const answer = dialog.slice(dialog.indexOf('const dictateAnswer'), dialog.indexOf('const structure ='));
  assert.match(answer, /stopOnSilenceMs: 8_000/);
});
