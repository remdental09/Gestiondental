import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchesNizaWake } from '../components/use-niza-wake.ts';

test('acepta pronunciaciones y puntuación de la frase, incluso seguida de una orden', () => {
  for (const phrase of ['Niza, despierta.', 'Nisa despierta', 'Niza, actívate', 'Niza despierta abre la agenda']) {
    assert.equal(matchesNizaWake(phrase), true, phrase);
  }
});

test('no activa con conversaciones ordinarias ni fragmentos de la frase', () => {
  for (const phrase of ['Niza', 'despierta', 'dile a Niza que despierte', 'Niza despertador', 'Niza despiertan', 'Niza, abre agenda']) {
    assert.equal(matchesNizaWake(phrase), false, phrase);
  }
});

test('usa resultados parciales, confirma captura con eventos de audio y mantiene el motor local', () => {
  const src = readFileSync(new URL('../components/use-niza-wake.ts', import.meta.url), 'utf8');
  assert.match(src, /r\.processLocally = true/);
  assert.match(src, /r\.interimResults = true/);
  assert.match(src, /r\.onaudiostart = listening/);
  assert.match(src, /r\.onsoundstart = r\.onspeechstart = sound/);
  assert.doesNotMatch(src, /result\.isFinal &&/);
  assert.match(src, /El motor no confirmó la captura de audio/);
  assert.match(src, /if \(shortEnds >= 3\)/);
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /wake\.audioState === "sound"/);
  assert.match(panel, /wake\.audioState === "listening"/);
});
