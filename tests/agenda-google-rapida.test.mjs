import test from 'node:test';
import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';
import { cachedAccessToken, cachedLiveEvents, forgetLiveEvents, mapLimit, withDeadline, LIVE_EVENTS_TTL_MS } from '../lib/google-live-cache.ts';

// 21-dic-2026: «Se demora ene con la agenda de Google, retrasa las respuestas». Cada pregunta de agenda pedía un token nuevo
// a Google, leía los tramos de 31 días uno tras otro y repetía todo en la página siguiente. Datos ficticios.

test('el token de Google se reutiliza mientras vale', async () => {
  let calls = 0, clock = 1_000;
  const refresh = async () => { calls++; return { token: 't' + calls, expiresInSec: 3600 }; };
  assert.equal(await cachedAccessToken('k1', refresh, () => clock), 't1');
  assert.equal(await cachedAccessToken('k1', refresh, () => clock), 't1'); assert.equal(calls, 1);
  clock += 50 * 60_000;
  assert.equal(await cachedAccessToken('k1', refresh, () => clock), 't1', 'a los 50 min sigue valiendo');
  clock += 6 * 60_000;
  assert.equal(await cachedAccessToken('k1', refresh, () => clock), 't2', 'a 5 min de vencer se renueva');
  assert.equal(calls, 2);
});

test('una renovación que quedó colgada en otra petición no bloquea a la siguiente (Codex, PR 1128)', async () => {
  const stuck = cachedAccessToken('k3', () => new Promise(() => {}));
  const next = await withDeadline(cachedAccessToken('k3', async () => ({ token: 'nuevo', expiresInSec: 3600 })), 200, 'colgado');
  assert.equal(next, 'nuevo');
  void stuck;
  const hung = cachedLiveEvents('colgada', () => new Promise(() => {}));
  assert.equal(await withDeadline(cachedLiveEvents('colgada', async () => 'leido'), 200, 'colgado'), 'leido');
  void hung;
});

test('lo leído mientras la app escribía en Google no se recuerda', async () => {
  let release;
  const reading = cachedLiveEvents('durante', () => new Promise(resolve => { release = resolve; }));
  forgetLiveEvents();
  release('viejo');
  assert.equal(await reading, 'viejo');
  assert.equal(await cachedLiveEvents('durante', async () => 'nuevo'), 'nuevo');
});

test('un token rechazado no se recuerda: la próxima vez se vuelve a pedir', async () => {
  let calls = 0;
  const refresh = async () => { calls++; if (calls === 1) throw new Error('invalid_grant'); return { token: 'ok', expiresInSec: 3600 }; };
  await assert.rejects(cachedAccessToken('k2', refresh));
  assert.equal(await cachedAccessToken('k2', refresh), 'ok');
});

test('lo leído en vivo vale unos segundos y una escritura en Google lo descarta', async () => {
  let loads = 0, clock = 0;
  const load = async () => ++loads;
  assert.equal(await cachedLiveEvents('r', load, () => clock), 1);
  clock += LIVE_EVENTS_TTL_MS - 1;
  assert.equal(await cachedLiveEvents('r', load, () => clock), 1);
  clock += 2;
  assert.equal(await cachedLiveEvents('r', load, () => clock), 2, 'pasado el plazo se vuelve a leer');
  forgetLiveEvents();
  assert.equal(await cachedLiveEvents('r', load, () => clock), 3, 'tras escribir en Google se vuelve a leer');
  let failing = 0;
  await assert.rejects(cachedLiveEvents('f', async () => { failing++; throw new Error('503'); }));
  assert.equal(await cachedLiveEvents('f', async () => { failing++; return 'ok'; }), 'ok', 'un fallo no se recuerda');
  assert.equal(failing, 2);
});

test('los tramos van en paralelo (de a pocos) y conservan el orden', async () => {
  let active = 0, peak = 0;
  const out = await mapLimit([5, 1, 4, 2, 3, 0], 4, async (ms, i) => { active++; peak = Math.max(peak, active); await new Promise(r => setTimeout(r, ms)); active--; return i; });
  assert.deepEqual(out, [0, 1, 2, 3, 4, 5]);
  assert.equal(peak, 4);
});

test('la voz no espera a Google más que el tope', async () => {
  const started = Date.now();
  assert.equal(await withDeadline(new Promise(r => setTimeout(() => r('tarde'), 500)), 30, null), null);
  assert.ok(Date.now() - started < 300);
  assert.equal(await withDeadline(Promise.resolve('a tiempo'), 30, null), 'a tiempo');
});

const canRun = typeof nodeModule.registerHooks === 'function' && await import('node:sqlite').then(() => true, () => false);
const skip = !canRun && 'node:sqlite o registerHooks no disponibles';

test('agenda en vivo real: un token por conversación, la página siguiente no vuelve a Google y una escritura sí', { skip }, async () => {
  const { clinic } = await import('./helpers/drive-clinic.mjs');
  const c = await clinic();
  const oauth = c.load('@/app/drive-oauth');
  await oauth.listCalendarConnections('owner');
  const cipher = c.sqlite.prepare('SELECT refresh_token_ciphertext AS v FROM google_drive_connections').get().v;
  c.sqlite.prepare("INSERT INTO google_calendar_connections (owner_id, google_sub, google_email, refresh_token_ciphertext, can_write, connected_at) VALUES ('owner', 'sub-rapida', 'prueba@example.test', ?, 1, '2026-01-01')").run(cipher);
  c.sqlite.prepare("INSERT INTO calendar_choices (owner_id, google_sub, calendar_id, summary, is_primary, enabled) VALUES ('owner', 'sub-rapida', 'agenda-rapida', 'Agenda', 1, 1)").run();
  const reads = () => (c.google.calendar ?? []).filter(call => call.method === 'GET' && call.path.includes('/calendars/agenda-rapida/events')).length;
  const tokens = c.google.tokenCalls;
  assert.deepEqual(await oauth.readLiveGoogleAgenda('owner', '2099-05-04', '2099-05-10'), []);
  assert.deepEqual(await oauth.readLiveGoogleAgenda('owner', '2099-05-04', '2099-05-10'), []);
  assert.equal(reads(), 1, 'la segunda pregunta usa lo recién leído');
  assert.deepEqual(await oauth.readLiveGoogleAgenda('owner', '2099-05-11', '2099-05-17'), []);
  assert.equal(reads(), 2);
  assert.equal(c.google.tokenCalls - tokens, 1, 'un solo token para las tres lecturas');
  // Cualquier escritura de la app en Google Calendar (aquí, renombrar el evento de una cita) obliga a releer.
  c.sqlite.prepare("INSERT INTO appointment_google_events (owner_id, appointment_id, google_sub, calendar_id, event_id) VALUES ('owner', 7, 'sub-rapida', 'g:sub-rapida:agenda-rapida', 'ev7')").run();
  await oauth.updateAppointmentInGoogle('owner', 7, 'Persona Inventada', 'Control');
  assert.ok(c.google.calendar.some(call => call.method === 'PATCH' && call.path.endsWith('/events/ev7')), 'la app escribió en Google');
  await oauth.readLiveGoogleAgenda('owner', '2099-05-04', '2099-05-10');
  assert.equal(reads(), 3);
});

test('la agenda de 60 días ya no espera los tramos uno tras otro', () => {
  const { readFileSync } = nodeModule.createRequire(import.meta.url)('node:fs');
  const agenda = readFileSync(new URL('../app/mcp-agenda.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(agenda, /for \(const chunk of dateChunks\(from, to\)\)/, 'sin tramos secuenciales');
  assert.equal((agenda.match(/mapLimit\(dateChunks\(from, to\), PARALLEL_CHUNKS/g) ?? []).length, 2);
  assert.match(agenda, /Promise\.all\(\[loadAgendaRange\(ownerId, from, to, input\.includeCancelled === true\), loadAgendaSignals/);
});
