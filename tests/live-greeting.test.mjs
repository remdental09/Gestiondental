import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ASSISTANT_NAME, greetingInstructions, greetingName, OPENER_COUNT, openingPhrase, timeOfDayGreeting, shouldGreetAfterIdle, GREETING_IDLE_MS, RESUME_WITHOUT_GREETING } from '../lib/live-greeting.ts';

// Chile en diciembre es UTC-3.
const at = (utcHour) => new Date(Date.UTC(2026, 11, 9, utcHour, 0, 0));

test('saluda según la hora de Chile', () => {
  assert.equal(timeOfDayGreeting(at(12)), 'Buenos días'); // 09:00
  assert.equal(timeOfDayGreeting(at(18)), 'Buenas tardes'); // 15:00
  assert.equal(timeOfDayGreeting(at(1)), 'Buenas noches'); // 22:00
  assert.equal(timeOfDayGreeting(at(7)), 'Buenas noches'); // 04:00
});

test('usa el primer nombre, sin títulos ni correos', () => {
  assert.equal(greetingName('Luis Rodríguez Pérez'), 'Luis');
  assert.equal(greetingName('Dr. Luis Rodríguez'), 'Luis');
  assert.equal(greetingName('luis@correo.cl'), '');
  assert.equal(greetingName(null), '');
});

test('rota las frases de apertura y todas dicen el nombre cuando se conoce', () => {
  const phrases = new Set();
  for (let pick = 0; pick < OPENER_COUNT; pick++) {
    const phrase = openingPhrase('Luis Rodríguez', pick, at(18));
    assert.match(phrase, /Luis/);
    phrases.add(phrase);
  }
  assert.equal(phrases.size, OPENER_COUNT);
  assert.ok(OPENER_COUNT >= 5);
  assert.ok([...phrases].some(phrase => phrase.includes('Buenas tardes')));
  assert.ok([...phrases].some(phrase => phrase.includes('¿En qué te puedo ayudar')));
});

test('la asistente se llama Niza y lo dice en algunas aperturas y en sus instrucciones', () => {
  assert.equal(ASSISTANT_NAME, 'Niza');
  const phrases = Array.from({ length: OPENER_COUNT }, (_, pick) => openingPhrase('Luis', pick, at(18)));
  assert.ok(phrases.filter(phrase => phrase.includes('Niza')).length >= 2);
  const session = (readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8') + readFileSync(new URL('../lib/niza-instructions.ts', import.meta.url), 'utf8'));
  assert.match(session, /Te llamas Niza/);
});

test('sin nombre conocido no deja comas ni huecos raros', () => {
  for (let pick = 0; pick < OPENER_COUNT; pick++) {
    const phrase = openingPhrase(null, pick, at(12));
    assert.doesNotMatch(phrase, /,\s*[.?!]|\s{2}|\s,/);
  }
});

test('la instrucción pide hablar primero y la sesión la envía al iniciar', () => {
  assert.match(greetingInstructions('Luis', 0, at(18)), /Saluda ahora mismo/);
  const session = (readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8') + readFileSync(new URL('../lib/niza-instructions.ts', import.meta.url), 'utf8'));
  assert.match(session, /greeting: historyAvailable && shouldGreetAfterIdle\(lastActivity, now\)/);
  assert.match(session, /greetingInstructions\(user\.fullName/);
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /type: "session\.instructions\.append", event_id: "speakdent_greeting", delegation_id: null/);
});

test('saludo personal solo al primer acceso o tras dos horas completas', () => {
  const now = at(18);
  const previous = ms => new Date(now.getTime() - ms).toISOString();
  assert.equal(shouldGreetAfterIdle(null, now), true);
  assert.equal(shouldGreetAfterIdle(previous(0), now), false);
  assert.equal(shouldGreetAfterIdle(previous(GREETING_IDLE_MS - 1), now), false);
  assert.equal(shouldGreetAfterIdle(previous(GREETING_IDLE_MS), now), true);
  assert.equal(shouldGreetAfterIdle(previous(GREETING_IDLE_MS + 1), now), true);
  assert.equal(shouldGreetAfterIdle(previous(-1), now), false);
  assert.equal(shouldGreetAfterIdle('invalid', now), false);
  assert.match(RESUME_WITHOUT_GREETING, /No saludes/);
  assert.match(RESUME_WITHOUT_GREETING, /tarea pendiente/);
});

test('historial de sesiones personal y previo al registro nuevo', () => {
  const route = readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8');
  assert.match(route, /SELECT MAX\(updated_at\) AS last_activity FROM live_session_usage WHERE owner_id = \?/);
  assert.match(route, /\.bind\(voiceOwner\)\.first/);
  assert.ok(route.indexOf('SELECT MAX(updated_at)') < route.indexOf('INSERT INTO live_session_usage'));
  assert.match(route, /: RESUME_WITHOUT_GREETING/);
});
