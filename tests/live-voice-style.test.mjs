import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHILEAN_STYLE } from '../lib/live-voice-style.ts';
import { greetingInstructions, OPENER_COUNT, openingPhrase } from '../lib/live-greeting.ts';

test('Niza habla con tono chileno y se prohíbe el voseo y el acento rioplatense', () => {
  assert.match(CHILEAN_STYLE, /acento, entonación y ritmo de Chile/);
  assert.match(CHILEAN_STYLE, /nunca con acento argentino, uruguayo ni rioplatense/);
  assert.match(CHILEAN_STYLE, /Nunca uses voseo/);
  assert.match(CHILEAN_STYLE, /«ll» y la «y» como una «y» simple/);
});

test('las instrucciones de la sesión incluyen el estilo chileno', () => {
  const session = readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8');
  assert.match(session, /\+ CHILEAN_STYLE \+/);
  assert.match(greetingInstructions('Luis', 0), /acento y tono chilenos/);
});

test('ninguna frase de apertura usa voseo ni giros rioplatenses', () => {
  for (let pick = 0; pick < OPENER_COUNT; pick++) {
    for (const name of ['Luis', null]) {
      const phrase = openingPhrase(name, pick);
      assert.doesNotMatch(phrase, /\b(vos|tenés|querés|sos|che|dale|decime|mirá|boludo|viste)\b/i, phrase);
    }
  }
});
