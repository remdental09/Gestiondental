import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Android e iPhone: sin vista previa de voz en paralelo con la grabación', () => {
  const engine = readFileSync(new URL('../lib/dictation/audio-transcription.ts', import.meta.url), 'utf8');
  const preview = engine.slice(engine.indexOf('const startLivePreview'), engine.indexOf('new Recognition()'));
  assert.match(preview, /!hasLivePreview\(\)/);
  assert.match(engine, /hasLivePreview = \(\) => !IS_IOS && .*Android/);
});
