import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Android e iPhone: sin vista previa de voz en paralelo con la grabación', () => {
  const engine = readFileSync(new URL('../lib/dictation/audio-transcription.ts', import.meta.url), 'utf8');
  const preview = engine.slice(engine.indexOf('const startLivePreview'), engine.indexOf('new Recognition()'));
  assert.match(preview, /!hasLivePreview\(\)/);
  assert.match(engine, /hasLivePreview = \(\) => !IS_IOS && .*Android/);
});

test('las respuestas dictadas se detienen por silencio del audio, sin depender del texto en vivo', () => {
  const dialog = readFileSync(new URL('../components/clinical-dictation.tsx', import.meta.url), 'utf8');
  const answer = dialog.slice(dialog.indexOf('const dictateAnswer'), dialog.indexOf('const structure ='));
  assert.match(answer, /stopOnSilenceMs: 8_000/);
});
