import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchesNizaWake, wakeAlternatives, nextWakeNameAt, wakeRetryDelay, wakeErrorNeedsUser, WAKE_MAX_FAILURES, clippedStart, CLIPPED_START_MS, CLIPPED_TEXT_WINDOW_MS } from '../components/use-niza-wake.ts';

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
  assert.match(handler, /if \(recognized\.match\) \{\s*clearDiagnostic\(\);\s*pause\(\);\s*setNotice\([^;]+\);[\s\S]*?retry\.current = window\.setTimeout\(listen, WAKE_REARM_MS\);\s*callback\.current\(\);\s*return;\s*\}/);
  assert.ok(handler.indexOf('if (recognized.match)') < handler.indexOf('if (i > lastResultIndex)'));
  assert.match(handler, /nextWakeNameAt\(previousNameAt, recognized\.name, result\.isFinal, Date\.now\(\)\)/);
  assert.match(src, /El motor no confirmó la captura de audio/);
  assert.match(src, /failures >= WAKE_MAX_FAILURES/);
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

test('responde a la primera aunque haya una muletilla antes o una orden después', () => {
  for (const phrase of [
    'Eh, Niza, despierta', 'Bueno Niza despierta', 'Ya, Nisa, despierta', 'A ver, Niza despierta por favor',
    'Ok Niza despierta', 'Niza despierta, abre la agenda de mañana', '¡Niza, despiértate!', 'Nisa despiértate',
    'Niza, despierte', 'Niza, actívate', 'Niza activa', 'Despiértate Niza',
    'NIZA DESPIERTA', 'niza... despierta', 'Niza. Despierta.',
  ]) assert.equal(matchesNizaWake(phrase), true, phrase);
});

test('entiende cómo escribe el reconocimiento el nombre «Niza»', () => {
  for (const name of ['Niza', 'Nisa', 'Nissa', 'Nizza', 'Nisha', 'Neesa', 'Lisa', 'Liza', 'Nice', 'Ni sa', 'Ni za', 'Nísa'])
    assert.equal(matchesNizaWake(name + ', despierta'), true, name);
});

test('sigue sin activarse con conversación de consulta', () => {
  for (const phrase of [
    'el paciente despierta con dolor', 'la niña despierta de la anestesia', 'dile a Niza que despierte',
    'Niza, abre la agenda', 'despierta', 'Niza', 'Niza despertador', 'Niza despiertan', 'Nizadespierta',
    'la anestesia se activa con el pH', 'mi hija se despierta temprano', 'Niza se despertó',
  ]) assert.equal(matchesNizaWake(phrase), false, phrase);
});

test('junta el nombre y el verbo cuando el reconocimiento los separa en dos trozos', () => {
  const result = transcript => [{ transcript }];
  for (const first of ['Niza', 'bueno Niza', 'eh, Nisa', 'Hola Niza']) assert.equal(wakeAlternatives(result(first), false).name, true, first);
  assert.equal(wakeAlternatives(result('Niza abre'), false).name, false);
  for (const second of ['despierta', 'despiértate', 'actívate', 'despierta, abre la agenda']) assert.equal(wakeAlternatives(result(second), true).match, true, second);
  assert.equal(wakeAlternatives(result('el paciente despierta'), true).match, false);
});

test('un corte pasajero del micrófono no apaga la escucha: reintenta con esperas crecientes', () => {
  assert.ok(wakeRetryDelay(0) <= 100);
  const delays = Array.from({ length: WAKE_MAX_FAILURES }, (_, i) => wakeRetryDelay(i + 1));
  for (let i = 1; i < delays.length; i++) assert.ok(delays[i] >= delays[i - 1]);
  assert.ok(delays.every(d => d <= 4000));
  assert.ok(WAKE_MAX_FAILURES >= 5);
  for (const error of ['audio-capture', 'aborted', 'network', 'no-match', 'no-speech']) assert.equal(wakeErrorNeedsUser(error), false, error);
  for (const error of ['not-allowed', 'service-not-allowed', 'language-not-supported']) assert.equal(wakeErrorNeedsUser(error), true, error);
  const src = readFileSync(new URL('../components/use-niza-wake.ts', import.meta.url), 'utf8');
  const onerror = src.slice(src.indexOf('r.onerror = ({ error })'), src.indexOf('r.onend = () =>'));
  // Solo los permisos o el idioma apagan la escucha; el resto se recupera solo.
  assert.match(onerror, /if \(wakeErrorNeedsUser\(error\)\) \{\s*stop\(/);
  assert.match(onerror, /recover\(error === "audio-capture"/);
  assert.match(onerror, /if \(error === "no-speech"\) return;/);
  assert.match(src, /catch \{ recover\("No se pudo iniciar la escucha local\."\); \}/);
  assert.match(src, /if \(current\(\)\) recover\("El motor no confirmó la captura de audio/);
  // Un resultado reconocido limpia el contador de fallos.
  assert.match(src, /gotResult = true;\s*failures = 0;/);
});

test('más sensible: entiende «Misa», «Mica» y otras confusiones del reconocedor en español de Chile', () => {
  for (const phrase of [
    'Misa despierta', 'Misa, despiértate', 'Miza despierta', 'Mica despierta', 'Mitza despierta', 'Nitza despierta',
    'Nesa despierta', 'Lissa despierta', 'Nica despierta', 'Mi sa despierta', 'Niece despierta', 'despierta Misa',
    'Nisa dispierta', 'Niza despierto', 'Niza despiertas', 'Niza des pierta', 'Niza despierta te',
    'Niza, eh, despierta', 'Misa ya despierta', 'Oye Misa despierta',
  ]) assert.equal(matchesNizaWake(phrase), true, phrase);
});

test('más sensible sin dispararse con frases normales de consulta', () => {
  for (const phrase of [
    'la niña despierta', 'despierta niña', 'la mesa está despierta', 'mira despierta', 'la misa del domingo',
    'Misa', 'Misa abre la agenda', 'el paciente se despierta', 'Misa se despertó', 'Niza despiertan',
    'Niza despertador', 'la risa despierta al bebé', 'pisa despierta', 'la casa despierta', 'Niza que despierte',
    'despiértate ya', 'Niza, eh, abre la agenda', 'Niza eh eh despierta',
  ]) assert.equal(matchesNizaWake(phrase), false, phrase);
});

test('reacciona con el resultado provisorio apenas empieza el verbo, no con un resultado final a medias', () => {
  const interim = (...texts) => Object.assign(texts.map(transcript => ({ transcript })), { isFinal: false });
  const final = (...texts) => Object.assign(texts.map(transcript => ({ transcript })), { isFinal: true });
  assert.equal(wakeAlternatives(interim('Niza despi'), false).match, true);
  assert.equal(wakeAlternatives(interim('Misa desp'), false).match, false);
  assert.equal(wakeAlternatives(final('Niza despi'), false).match, false);
  assert.equal(wakeAlternatives(interim('Niza despi y abre'), false).match, false);
  assert.equal(wakeAlternatives(interim('el paciente despi'), false).match, false);
});

test('rescata el primer «Niza, despierta» cuando el micrófono abre tarde y se come el nombre', () => {
  const result = transcript => [{ transcript }];
  assert.equal(clippedStart(1000, 1000 + CLIPPED_START_MS, 2500), true);
  assert.equal(clippedStart(1000, 2500, 3000), false);
  assert.equal(clippedStart(0, 1000, 1500), false);
  // Un ruido al abrir el micrófono no habilita un «despierta con dolor» dicho 20 s después.
  assert.equal(clippedStart(1000, 1100, 1000 + CLIPPED_TEXT_WINDOW_MS + 1), false);
  assert.equal(clippedStart(1000, 1100, 21000), false);
  for (const text of ['despierta', 'sa despierta', 'za, despiértate', 'a despierta'])
    assert.equal(wakeAlternatives(result(text), { clippedStart: true }).match, true, text);
  for (const text of ['despierta', 'sa despierta'])
    assert.equal(wakeAlternatives(result(text), { clippedStart: false }).match, false, text);
  for (const text of ['el paciente despierta', 'se despierta con dolor', 'despertador'])
    assert.equal(wakeAlternatives(result(text), { clippedStart: true }).match, false, text);
});

test('no repite tras cada conversación la prueba que se comía la primera frase', () => {
  const src = readFileSync(new URL('../components/use-niza-wake.ts', import.meta.url), 'utf8');
  assert.match(src, /let singleUtterance = learned\.singleUtterance;/);
  assert.match(src, /let useHints = !learned\.noHints;/);
  assert.match(src, /noteEmptyWakeSound\(learned\);\s*(?:if \(next !== "keep"\) \{\s*)?singleUtterance = learned\.singleUtterance;/);
  assert.match(src, /clippedStart: firstText && clippedStart\(audioStartedAt, soundStartedAt, Date\.now\(\)\)/);
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /matchesNizaWake\(value\) \? "✓ despertaría a Niza" : "✗ no la despierta"/);
});

test('sin reconocimiento local (Edge) usa el del navegador solo si el panel lo permite', () => {
  const src = readFileSync(new URL('../components/use-niza-wake.ts', import.meta.url), 'utf8');
  assert.match(src, /allowCloud && engine\(\)/);
  assert.match(src, /if \(!cloudRef\.current\) r\.processLocally = true/);
});
