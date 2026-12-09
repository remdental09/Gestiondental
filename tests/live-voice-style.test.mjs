import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NIZA_SPANISH_STYLE } from '../lib/live-voice-style.ts';
import { greetingInstructions, OPENER_COUNT, openingPhrase } from '../lib/live-greeting.ts';

test('Niza usa pronunciación neutra y conserva el vocabulario chileno', () => {
  assert.match(NIZA_SPANISH_STYLE, /pronunciación y entonación latinoamericanas neutras/);
  assert.match(NIZA_SPANISH_STYLE, /No imites rasgos fonéticos chilenos marcados/);
  assert.match(NIZA_SPANISH_STYLE, /Conserva las palabras y expresiones chilenas/);
  assert.match(NIZA_SPANISH_STYLE, /formas chilenas normales/);
  assert.match(NIZA_SPANISH_STYLE, /Nunca uses voseo/);
});

test('la sesión y el saludo combinan pronunciación neutra con vocabulario chileno', () => {
  const session = readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8');
  assert.match(session, /\+ NIZA_SPANISH_STYLE \+/);
  assert.match(session, /español latinoamericano neutro/);
  assert.match(session, /conserva las palabras y expresiones chilenas/);
  assert.match(greetingInstructions('Luis', 0), /pronunciación y entonación latinoamericanas neutras/);
  assert.match(greetingInstructions('Luis', 0), /vocabulario chileno habitual de Niza/);
});

test('ninguna frase de apertura usa voseo ni giros rioplatenses', () => {
  for (let pick = 0; pick < OPENER_COUNT; pick++) {
    for (const name of ['Luis', null]) {
      const phrase = openingPhrase(name, pick);
      assert.doesNotMatch(phrase, /\b(vos|tenés|querés|sos|che|dale|decime|mirá|boludo|viste)\b/i, phrase);
    }
  }
});
