import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('móvil usa WebRTC sobre la misma pista sin abrir SpeechRecognition', () => {
  const engine = readFileSync(new URL('../lib/dictation/audio-transcription.ts', import.meta.url), 'utf8');
  assert.match(engine, /startRealtimePreview\(session.stream/);
  // El reconocimiento del navegador es solo respaldo, y nunca en teléfonos.
  assert.match(engine, /if \(typeof window === "undefined" \|\| IS_IOS \|\| [^\n]*Android[^\n]*\) return undefined;/);
});

test('todo dictado muestra el texto en vivo sin confundirlo con el definitivo', () => {
  const read = name => readFileSync(new URL(`../components/${name}.tsx`, import.meta.url), 'utf8');
  for (const name of ['perio-dictation', 'document-dictation', 'quick-budget-dialog', 'anamnesis-dialog', 'reminders', 'tooth-evolve', 'tooth-dictation']) {
    const source = read(name);
    assert.match(source, /\.\.\.livePreview\.handlers/, name);
    assert.match(source, /<LivePreviewText /, name);
    assert.match(source, /livePreview\.reset\(\)/, name);
  }
  // Los que reciben el provisional por onTranscript lo tratan aparte.
  for (const name of ['clinical-dictation', 'global-dictation', 'stage-dictation']) assert.match(read(name), /setInterim\((spoken|spokenInterim)\)/, name);
});

test('las respuestas dictadas se detienen por silencio del audio, sin depender del texto en vivo', () => {
  const dialog = readFileSync(new URL('../components/clinical-dictation.tsx', import.meta.url), 'utf8');
  const answer = dialog.slice(dialog.indexOf('const dictateAnswer'), dialog.indexOf('const structure ='));
  assert.match(answer, /stopOnSilenceMs: 8_000/);
});
