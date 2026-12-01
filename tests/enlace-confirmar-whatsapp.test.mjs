// Enlace «Confirmar / Anular» del mensaje de WhatsApp. Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import nodeModule from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { confirmationSummary, confirmationText } from '../lib/confirmacion-whatsapp.ts';
import { ANSWER_TOKEN, answerLink, answerTokenFor, newAnswerToken, refOfEventId } from '../lib/enlace-confirmacion.ts';
import { apiDenied } from '../lib/role-policy.ts';

const src = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('el mensaje lleva el enlace para confirmar o anular, sin datos clínicos', () => {
  const token = newAnswerToken();
  assert.match(token, ANSWER_TOKEN);
  const text = confirmationText({ patientName: 'Ana Pérez', day: '2026-11-24', start: '10:00', clinicName: 'Clínica Demo', link: answerLink(token) });
  assert.match(text, /^Hola Ana, le escribimos de Clínica Demo/);
  assert.ok(text.includes(`Confirme o anule su hora aquí:\nhttps://speakdent.cl/api/confirmar?w=${token}\n`));
  assert.doesNotMatch(text, /Pérez/);
  assert.match(confirmationText({ patientName: 'Ana', day: '2026-11-24', start: '10:00' }), /¿Nos confirma su asistencia\?/, 'sin enlace, como antes');
});

test('un código por cita y hora; ids de la agenda → cita', () => {
  const a = { source: 'app', refId: 1, day: '2026-11-24', start: '10:00' };
  assert.equal(answerTokenFor(a), answerTokenFor({ ...a }));
  assert.notEqual(answerTokenFor(a), answerTokenFor({ ...a, start: '11:00' }));
  assert.deepEqual(refOfEventId(7), { source: 'cal', refId: 7 });
  assert.deepEqual(refOfEventId(-7), { source: 'app', refId: 7 });
});

test('quien avisó que no viene no figura «esperando respuesta»', () => {
  const s = confirmationSummary([{ status: 'notificada_whatsapp', declined: true }, { status: 'notificada_whatsapp' }]);
  assert.deepEqual([s.total, s.waiting, s.unnotified, s.confirmed], [2, 1, 0, 0]);
});

test('permisos: recepción activa enlaces, la asistente no; todos los botones lo incluyen', () => {
  assert.equal(apiDenied('recepcion', 'POST', '/api/appointment-confirmations'), null);
  assert.ok(apiDenied('asistente', 'POST', '/api/appointment-confirmations'));
  assert.match(src('app/api/appointment-confirmations/route.ts'), /statusDenied\(spaceRoleOf\(user\), "notificada_whatsapp"\)/);
  const page = src('app/page.tsx');
  assert.match(page, /appointment=\{refOfEventId\(event\.id\)\}/, 'agenda semanal');
  assert.match(page, /appointment=\{event&&canAskByLink\?refOfEventId\(event\.id\):undefined\}/, 'ficha');
  assert.match(page, /appointment=\{canAskByLink\?refOfEventId\(e\.id\):undefined\}/, 'ficha, Google');
  assert.match(src('components/agenda-box-day.tsx'), /registerAnswerLink/);
  assert.match(src('components/today-panel.tsx'), /registerAnswerLink/);
});

const canRun = typeof nodeModule.registerHooks === 'function' && await import('node:sqlite').then(() => true, () => false);
test('con base real: activar, abrir sin responder, confirmar, anular, y límites', { skip: !canRun && 'node:sqlite o registerHooks no disponibles' }, async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const root = path.resolve(new URL('..', import.meta.url).pathname);
  nodeModule.registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'cloudflare:workers') return { url: 'data:text/javascript,export const env = globalThis.__gdTestEnv;', shortCircuit: true };
      if (specifier.startsWith('@/')) { const base = path.join(root, specifier.slice(2)); return next(pathToFileURL(existsSync(base + '.ts') ? base + '.ts' : existsSync(base + '.tsx') ? base + '.tsx' : path.join(base, 'index.ts')).href, context); }
      if (specifier.startsWith('.') && !/\.[cm]?[jt]sx?$/.test(specifier) && context.parentURL?.startsWith('file:')) {
        const base = path.join(path.dirname(new URL(context.parentURL).pathname), specifier);
        const file = [base + '.ts', base + '.tsx', path.join(base, 'index.ts')].find(existsSync);
        if (file) return next(pathToFileURL(file).href, context);
      }
      return next(specifier, context);
    },
  });
  const sqlite = new DatabaseSync(':memory:');
  const day = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const past = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
  sqlite.exec(`CREATE TABLE appointments (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT, patient_id INTEGER, day TEXT, time TEXT, reason TEXT, minutes INTEGER);
    CREATE TABLE calendar_events (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT, calendar_id TEXT, google_event_id TEXT, title TEXT, start_at TEXT, end_at TEXT, status TEXT, patient_id INTEGER);
    CREATE TABLE appointment_google_events (owner_id TEXT, appointment_id INTEGER, calendar_id TEXT, event_id TEXT);
    INSERT INTO appointments (owner_id, patient_id, day, time, reason) VALUES ('A', 1, '${day}', '10:00', 'x'), ('A', 2, '${day}', '12:00', 'x'), ('A', 3, '${past}', '10:00', 'x');`);
  const { chileLocalToIso } = await import('../lib/appointment-events.ts');
  const start = chileLocalToIso(day, '10:00');
  sqlite.prepare("INSERT INTO calendar_events (owner_id, calendar_id, google_event_id, title, start_at, end_at, status, patient_id) VALUES ('A', 'c', 'g1', 'x', ?, ?, 'confirmed', 1)").run(start, new Date(Date.parse(start) + 1800000).toISOString());
  sqlite.exec("INSERT INTO appointment_google_events VALUES ('A', 1, 'c', 'g1')");
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    run: async () => { const r = sqlite.prepare(sql).run(...values); return { meta: { changes: Number(r.changes) } }; },
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
  });
  globalThis.__gdTestEnv = { DB: { prepare: (sql) => statement(sql) } };
  const answers = await import('../app/whatsapp-answers-db.ts');
  const route = await import('../app/api/confirmar/route.ts');
  const { hashToken } = await import('../app/appointment-mail.ts');
  const attendance = await import('../app/attendance-db.ts');
  const confirmations = await import('../app/appointment-confirmations-db.ts');

  const token = newAnswerToken(), hash = await hashToken(token);
  assert.equal(await answers.createAnswerLink('B', { source: 'app', refId: 1 }, hash, start), 'missing', 'cita de otro espacio');
  assert.equal(await answers.createAnswerLink('A', { source: 'app', refId: 1 }, hash, chileLocalToIso(day, '11:00')), 'changed');
  assert.equal(await answers.createAnswerLink('A', { source: 'cal', refId: 1 }, hash, start), 'ok');
  assert.equal(await answers.createAnswerLink('A', { source: 'cal', refId: 1 }, hash, start), 'ok', 'volver a tocar no falla');
  assert.ok(!JSON.stringify(sqlite.prepare('SELECT * FROM appointment_whatsapp_links').all()).includes(token), 'solo se guarda la huella');

  const open = async (t) => route.GET(new Request(`https://speakdent.cl/api/confirmar?w=${t}`));
  const answer = async (t, a, origin = 'https://speakdent.cl') => route.POST(new Request('https://speakdent.cl/api/confirmar', { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ w: t, a }).toString() }));
  const shown = await open(token); const html = await shown.text();
  assert.equal(shown.status, 200);
  assert.match(html, /Confirmar mi hora/); assert.match(html, /Anular mi hora/);
  assert.doesNotMatch(html, /<script/, 'abrir o previsualizar el enlace no responde nada');
  assert.deepEqual(await attendance.loadAttendance('A'), {});
  assert.equal((await open(newAnswerToken())).status, 404);
  assert.equal((await answer(token, 'si', 'https://otro.example')).status, 403);

  assert.equal((await answer(token, 'si')).status, 200);
  assert.deepEqual(await attendance.loadAttendance('A'), { 'app:1': 'confirmada_whatsapp', 'cal:1': 'confirmada_whatsapp' });
  assert.ok((await confirmations.loadConfirmations('A'))[1]);
  let marks = await answers.loadWhatsAppAnswers('A');
  assert.ok(marks.confirmed[-1]); assert.deepEqual(marks.declined, []);

  // Cambia de opinión y anula: se avisa, pero la hora no se cancela ni se libera.
  assert.match(await (await answer(token, 'no')).text(), /no podrá asistir/);
  assert.deepEqual(await attendance.loadAttendance('A'), { 'app:1': 'notificada_whatsapp', 'cal:1': 'notificada_whatsapp' });
  assert.equal((await confirmations.loadConfirmations('A'))[1], undefined);
  marks = await answers.loadWhatsAppAnswers('A');
  assert.deepEqual(marks.declined.sort(), [-1, 1]); assert.deepEqual(marks.confirmed, {});
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM appointments').get().n, 3);
  assert.equal(sqlite.prepare('SELECT status FROM calendar_events').get().status, 'confirmed');
  assert.deepEqual((await answers.loadWhatsAppAnswers('B')).declined, [], 'aislamiento');

  // El equipo cambia el estado: el aviso queda revisado.
  await attendance.setAttendance('A', 'cal', 1, 'confirmada');
  assert.deepEqual((await answers.loadWhatsAppAnswers('A')).declined, []);

  // Cancelada por el equipo: el enlace deja de valer.
  await attendance.setAttendance('A', 'app', 1, 'cancelada');
  assert.equal((await open(token)).status, 404);
  assert.equal((await answer(token, 'si')).status, 404);

  // Cita solo de la ficha, movida de hora: el enlace y el aviso dejan de valer.
  const other = newAnswerToken();
  assert.equal(await answers.createAnswerLink('A', { source: 'app', refId: 2 }, await hashToken(other), chileLocalToIso(day, '12:00')), 'ok');
  await answer(other, 'no');
  assert.deepEqual((await answers.loadWhatsAppAnswers('A')).declined, [-2]);
  sqlite.exec("UPDATE appointments SET time = '16:00' WHERE id = 2");
  assert.deepEqual((await answers.loadWhatsAppAnswers('A')).declined, []);
  assert.equal((await open(other)).status, 404);

  // Cita ya pasada.
  const old = newAnswerToken();
  await answers.createAnswerLink('A', { source: 'app', refId: 3 }, await hashToken(old), chileLocalToIso(past, '10:00'));
  assert.equal((await open(old)).status, 404);
});
