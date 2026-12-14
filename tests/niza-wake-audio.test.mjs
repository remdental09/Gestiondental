import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchesNizaWake, wakeAlternatives, nextWakeNameAt } from '../components/use-niza-wake.ts';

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
  const handler = src.slice(src.indexOf('r.onresult = event'), src.indexOf('r.onerror = ({ error })'));
  // The wake callback must run for interim matches, before the final-only bookkeeping.
  assert.match(handler, /if \(recognized\.match\) \{\s*clearDiagnostic\(\);\s*pause\(\);\s*setNotice\([^;]+\);\s*callback\.current\(\);\s*return;\s*\}/);
  assert.ok(handler.indexOf('if (recognized.match)') < handler.indexOf('if (i > lastResultIndex)'));
  assert.match(handler, /nextWakeNameAt\(previousNameAt, recognized\.name, result\.isFinal, Date\.now\(\)\)/);
  assert.match(src, /El motor no confirmó la captura de audio/);
  assert.match(src, /if \(shortEnds >= 3\)/);
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /wake\.audioState === "sound"/);
  assert.match(panel, /wake\.audioState === "listening"/);
});

test('acepta variantes del nombre y saludos explícitos sin activar por el nombre solo', () => {
  for (const phrase of ['Hola Niza, despierta', 'Oye Nissa despierta', 'Ni sa actívate']) assert.equal(matchesNizaWake(phrase), true, phrase);
  for (const phrase of ['Hola Niza', 'Niza abre la agenda', 'la niña despierta', 'despierta']) assert.equal(matchesNizaWake(phrase), false, phrase);
});

test('considera alternativas y combina nombre y verbo separados solo con contexto reciente', () => {
  const result = (...texts) => texts.map(transcript => ({ transcript }));
  assert.deepEqual(wakeAlternatives(result('Misa despierta', 'Nisa despierta'), false), { match: true, name: false });
  assert.deepEqual(wakeAlternatives(result('Niza'), false), { match: false, name: true });
  assert.equal(wakeAlternatives(result('despierta'), true).match, true);
  assert.equal(wakeAlternatives(result('despierta'), false).match, false);
  assert.equal(wakeAlternatives(result('despiertan'), true).match, false);
});

test('el detector local distingue sonido sin texto y vuelve a intentar sin sugerencias si no son compatibles', () => {
  const src = readFileSync(new URL('../components/use-niza-wake.ts', import.meta.url), 'utf8');
  assert.match(src, /r\.maxAlternatives = 5/);
  assert.match(src, /r\.continuous = !singleUtterance/);
  assert.match(src, /phrases-not-supported/);
  assert.match(src, /Hay sonido, pero no texto reconocido/);
  assert.match(src, /Voz reconocida · falta la frase/);
});

test('el diagnóstico de frase requiere una prueba explícita, caduca y no se guarda', () => {
  const src = readFileSync(new URL('../components/use-niza-wake.ts', import.meta.url), 'utf8');
  assert.match(src, /diagnosticUntil\.current = Date\.now\(\) \+ 10000/);
  assert.match(src, /if \(diagnosticUntil\.current > Date\.now\(\)\)/);
  assert.match(src, /window\.setTimeout\(clearDiagnostic, 30000\)/);
  assert.match(src, /diagnosticSample\.current = \[\]/);
  assert.doesNotMatch(src, /localStorage|sessionStorage|fetch\(|indexedDB/);
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /onClick=\{wake\.testPhrase\}/);
  assert.match(panel, /onClick=\{wake\.clearDiagnostic\}/);
});

test('retiene el nombre reconocido parcialmente hasta recibir el verbo, sin activar con el verbo solo', () => {
  const result = transcript => [{ transcript }];
  const first = wakeAlternatives(result('Niza'), false);
  assert.equal(first.match, false);
  const at = nextWakeNameAt(0, first.name, false, 10000);
  assert.equal(at, 10000);
  assert.equal(wakeAlternatives(result('despierta'), 11000 - at <= 3000).match, true);
  assert.equal(wakeAlternatives(result('despierta'), 14000 - at <= 3000).match, false);
  assert.equal(nextWakeNameAt(at, false, true, 11000), 0);
  assert.equal(nextWakeNameAt(at, false, false, 14000), 0);
  assert.equal(matchesNizaWake('despierta'), false);
});

test('permite decir despierta Niza sin habilitar palabras genéricas', () => {
  assert.equal(matchesNizaWake('despierta Niza'), true);
  assert.equal(matchesNizaWake('despierta Nisa'), true);
  assert.equal(matchesNizaWake('despierta niña'), false);
  assert.equal(matchesNizaWake('despierta'), false);
});
