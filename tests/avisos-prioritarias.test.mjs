import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import * as nodeModule from 'node:module';
import { duePriorityMails, googleReminders, isPriorityMailWindow, priorityMail, priorityMailKey, noticeDays, noticeText, cleanRepeatEvery } from '../lib/priority.ts';

const src = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const canRun = typeof nodeModule.registerHooks === 'function' && await import('node:sqlite').then(() => true, () => false);
const skip = !canRun && 'node:sqlite o registerHooks no disponibles';
const item = { eventId: -1, eventIds: [-1], day: '2026-12-11', time: '18:00', who: 'Paciente <Ficticio>', patientId: 1, reason: 'Instalar corona', note: 'Corona pieza 1.6', remindDays: 3, readyAt: null };

test('notificación de Google: los días elegidos (máximo 28) y 30 minutos antes; sin estrella vuelve lo habitual', () => {
  assert.deepEqual(googleReminders(3), { useDefault: false, overrides: [{ method: 'popup', minutes: 4320 }, { method: 'popup', minutes: 30 }] });
  assert.equal(googleReminders(60).overrides[0].minutes, 40320);
  assert.equal(googleReminders(0).overrides[0].minutes, 60);
  assert.deepEqual(googleReminders(null), { useDefault: true, overrides: [] });
});

test('correo: en la mañana de Chile, una vez por cita, día y plazo', () => {
  assert.equal(isPriorityMailWindow(new Date('2026-12-08T10:20:00Z')), false); // 07:20
  assert.equal(isPriorityMailWindow(new Date('2026-12-08T11:20:00Z')), true); // 08:20
  assert.equal(isPriorityMailWindow(new Date('2026-12-08T14:20:00Z')), true); // 11:20
  assert.equal(isPriorityMailWindow(new Date('2026-12-08T15:20:00Z')), false); // 12:20
  const none = new Map();
  assert.equal(duePriorityMails([item], '2026-12-07', none, new Date('2026-12-07T11:20:00Z')).length, 0);
  assert.equal(duePriorityMails([item], '2026-12-08', none, new Date('2026-12-08T11:20:00Z')).length, 1);
  assert.equal(duePriorityMails([{ ...item, readyAt: 'x' }], '2026-12-08', none, new Date('2026-12-08T11:20:00Z')).length, 0);
  const sent = new Map([[priorityMailKey(item), '2026-12-08T11:20:00Z']]);
  assert.equal(duePriorityMails([item], '2026-12-09', sent, new Date('2026-12-09T11:20:00Z')).length, 0);
  assert.equal(duePriorityMails([{ ...item, day: '2026-12-12' }], '2026-12-09', sent, new Date('2026-12-09T11:20:00Z')).length, 1);
  const mail = priorityMail([item], '2026-12-08', 'Clínica de prueba');
  assert.equal(mail.subject, '★ Cita prioritaria en 3 días');
  assert.match(mail.text, /18:00 \(en 3 días\)\n {2}Paciente <Ficticio>\n {2}Corona pieza 1\.6/);
  assert.match(mail.html, /Paciente &lt;Ficticio&gt;/);
  assert.doesNotMatch(mail.html, /<Ficticio>/);
  assert.equal(priorityMail([item, { ...item, eventId: -2 }], '2026-12-08').subject, '★ 2 citas prioritarias por preparar');
});

test('con base real: el correo sale una sola vez, se reintenta si Gmail falla y no sale sin correo conectado', { skip }, async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const root = path.resolve(new URL('..', import.meta.url).pathname);
  const stub = (code) => ({ url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true });
  nodeModule.registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'cloudflare:workers') return stub('export const env = globalThis.__gdTestEnv;');
      if (specifier === '@/app/drive-oauth') return stub('export const sendMailWithSender = async (sender, raw) => { if (globalThis.__gdMailDown) throw new Error("Gmail no aceptó el envío"); globalThis.__gdMails.push({ to: sender.google_email, raw }); };');
      if (specifier === '@/app/appointment-mail-db') return stub('export const getSender = async owner => owner === "A" ? { owner_id: "A", google_email: "dentista@example.test" } : null;');
      if (specifier === '@/app/clinician-profile-db') return stub('export const loadProfile = async () => ({ clinicName: "Clínica de prueba" });');
      if (specifier.startsWith('@/')) return next(pathToFileURL(path.join(root, specifier.slice(2))).href + '.ts', context);
      return next(specifier, context);
    },
  });
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`CREATE TABLE patients (id INTEGER PRIMARY KEY, owner_id TEXT, name TEXT);
    CREATE TABLE appointments (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT, patient_id INTEGER NOT NULL, day TEXT, time TEXT, reason TEXT, created_at TEXT);
    CREATE TABLE calendar_events (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT, calendar_id TEXT, google_event_id TEXT, title TEXT, start_at TEXT, end_at TEXT, status TEXT, patient_id INTEGER, imported_at TEXT NOT NULL DEFAULT '');
    INSERT INTO patients VALUES (1, 'A', 'Paciente Ficticio'), (2, 'B', 'Otra Ficha Ficticia');
    INSERT INTO appointments (owner_id, patient_id, day, time, reason) VALUES ('A', 1, '2026-12-11', '18:00', 'Instalar corona'), ('B', 2, '2026-12-09', '09:00', 'Control');`);
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    run: async () => { sqlite.prepare(sql).run(...values); return {}; },
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
  });
  globalThis.__gdTestEnv = { DB: { prepare: (sql) => statement(sql) } };
  globalThis.__gdMails = [];
  const db = await import('../app/priority-db.ts');
  const { runPriorityMails } = await import('../app/priority-mail.ts');
  await db.savePriority('A', -1, { note: 'Corona pieza 1.6', remindDays: 3 });
  await db.savePriority('B', -2, { note: '', remindDays: 3 });
  const morning = new Date('2026-12-08T11:20:00Z');
  assert.deepEqual(await runPriorityMails(new Date('2026-12-08T20:20:00Z')), []);
  globalThis.__gdMailDown = true;
  assert.match((await runPriorityMails(morning))[0].detail, /^Error/);
  globalThis.__gdMailDown = false;
  assert.deepEqual((await runPriorityMails(morning)).map(r => [r.ownerId, r.detail]), [['A', 'enviado: 1'], ['B', 'sin correo de envío']]);
  await runPriorityMails(new Date('2026-12-08T12:20:00Z'));
  await runPriorityMails(new Date('2026-12-09T11:20:00Z'));
  assert.equal(globalThis.__gdMails.length, 1);
  assert.equal(globalThis.__gdMails[0].to, 'dentista@example.test');
  const migration = src('drizzle/0056_appointment_priority_mails.sql');
  assert.match(migration, /CREATE TABLE IF NOT EXISTS `appointment_priority_mails`/);
});

test('con Google simulado: la notificación va al evento de la cita, sin tocar título ni hora', { skip }, async () => {
  const { clinic } = await import('./helpers/drive-clinic.mjs');
  const c = await clinic();
  await c.setPriorityReminderInGoogle('owner', -1, 3); // crea las tablas
  const refresh = c.sqlite.prepare("SELECT refresh_token_ciphertext AS t FROM google_drive_connections WHERE owner_id = 'owner'").get().t;
  c.sqlite.prepare("INSERT INTO google_calendar_connections (owner_id, google_sub, google_email, refresh_token_ciphertext, can_write, connected_at) VALUES ('owner', 'sub', 'prueba@example.test', ?, 1, '2026-01-01')").run(refresh);
  c.sqlite.exec("INSERT INTO appointments (id, owner_id, patient_id, day, time, reason, created_at) VALUES (1, 'owner', 1, '11-12-2026', '18:00', 'Corona', '2026-01-01')");
  assert.equal(await c.setPriorityReminderInGoogle('owner', -1, 3), 'sin-google');
  c.sqlite.exec("INSERT INTO appointment_google_events (owner_id, appointment_id, google_sub, calendar_id, event_id) VALUES ('owner', 1, 'sub', 'g:sub:agenda@example.test', 'evento1')");
  assert.equal(await c.setPriorityReminderInGoogle('owner', -1, 3), 'ok');
  assert.deepEqual(c.google.calendar, [{ method: 'PATCH', path: '/calendar/v3/calendars/agenda@example.test/events/evento1', body: { reminders: googleReminders(3) } }]);
  assert.equal(await c.setPriorityReminderInGoogle('owner', -1, null), 'ok');
  assert.deepEqual(c.google.calendar[1].body, { reminders: { useDefault: true, overrides: [] } });
  c.google.calendarDown = true;
  assert.equal(await c.setPriorityReminderInGoogle('owner', -1, 3), 'error');
  c.google.calendarDown = false;
  // Otro espacio no llega al evento; sin permiso de escritura no se intenta.
  const before = c.google.calendar.length;
  assert.equal(await c.setPriorityReminderInGoogle('otro', -1, 3), 'sin-google');
  c.sqlite.exec('UPDATE google_calendar_connections SET can_write = 0');
  assert.equal(await c.setPriorityReminderInGoogle('owner', -1, 3), 'solo-lectura');
  assert.equal(c.google.calendar.length, before);
});

test('cableado: la ruta pone la notificación, el cron envía el correo y la ventana lo explica', () => {
  const route = src('app/api/prioridades/route.ts');
  assert.match(route, /setPriorityReminderInGoogle\(ownerId, eventId, item && !item\.readyAt \? item\.remindDays : null, item\?\.repeatEvery\)/);
  assert.match(src('app/scheduled.ts'), /HOURLY_BACKUP_CRON\) \{\s*const \{ runPriorityMails \}/);
  assert.match(src('components/priority.tsx'), /notificación de Google Calendar \(hasta 28 días antes\) y un correo en la mañana/);
  assert.match(src('app/globals.css'), /::-webkit-date-and-time-value/);
});

test('repetición: dice qué días avisa, repite el correo y las notificaciones de Google', () => {
  assert.deepEqual(noticeDays('2026-12-14', 3, 1), ['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14']);
  assert.deepEqual(noticeDays('2026-12-14', 3, 2), ['2026-12-11', '2026-12-13']);
  assert.deepEqual(noticeDays('2026-12-14', 3, 0), ['2026-12-11']);
  assert.deepEqual(noticeDays('2026-12-14', 14, 2, '2026-12-11'), ['2026-12-11', '2026-12-13']);
  assert.match(noticeText('2026-12-14', 3, 2), /cada 2 días: el vie 11 dic y dom 13 dic/);
  assert.match(noticeText('2026-12-14', 14, 1), /\(15 avisos\)/);
  const item = { eventId: -1, eventIds: [-1], day: '2026-12-14', time: '17:00', who: 'Paciente Ficticio', patientId: 1, reason: 'Control', note: '', remindDays: 3, repeatEvery: 2, readyAt: null };
  const sent = new Map([[priorityMailKey(item), '2026-12-11T11:20:00Z']]);
  assert.equal(duePriorityMails([item], '2026-12-12', sent, new Date('2026-12-12T11:20:00Z')).length, 0);
  assert.equal(duePriorityMails([item], '2026-12-13', sent, new Date('2026-12-13T11:20:00Z')).length, 1);
  assert.equal(duePriorityMails([{ ...item, repeatEvery: 0 }], '2026-12-13', sent, new Date('2026-12-13T11:20:00Z')).length, 0);
  assert.deepEqual(googleReminders(3, 1).overrides.map(o => o.minutes), [4320, 2880, 1440, 30]);
  assert.deepEqual(googleReminders(14, 1).overrides.map(o => o.minutes / 1440).slice(0, 4), [14, 3, 2, 1]);
  assert.equal(googleReminders(14, 1).overrides.length, 5);
  assert.match(src('drizzle/0057_appointment_priority_repeat.sql'), /ADD COLUMN `repeat_every`/);
});

test('con la base real: un correo cada día mientras dure el plazo', { skip }, async () => {
  const db = await import('../app/priority-db.ts');
  const { runPriorityMails } = await import('../app/priority-mail.ts');
  await db.savePriority('A', -1, { note: 'Corona pieza 1.6', remindDays: 3, repeatEvery: 1 });
  const before = globalThis.__gdMails.length;
  for (const hour of ['2026-12-10T11:20:00Z', '2026-12-10T12:20:00Z', '2026-12-11T11:20:00Z']) await runPriorityMails(new Date(hour));
  assert.equal(globalThis.__gdMails.length - before, 2);
});

test('ritmo libre: cada N días o cada N horas, sin avisos de noche', () => {
  assert.equal(cleanRepeatEvery(5), 5);
  assert.equal(cleanRepeatEvery(-4), -4);
  for (const value of [31, -24, 1.5, '3', null]) assert.equal(cleanRepeatEvery(value), 0, String(value));
  assert.match(noticeText('2026-12-14', 14, 5), /cada 5 días/);
  assert.match(noticeText('2026-12-14', 1, -4), /cada 4 horas, entre las 8:00 y las 22:00, desde el dom 13 dic/);
  const item = { eventId: -1, eventIds: [-1], day: '2026-12-14', time: '17:00', who: 'Paciente Ficticio', patientId: 1, reason: 'Control', note: '', remindDays: 1, repeatEvery: -4, readyAt: null };
  const sent = new Map([[priorityMailKey(item), '2026-12-13T11:20:00Z']]);
  const due = (iso, map = sent) => duePriorityMails([item], iso.slice(0, 10), map, new Date(iso)).length;
  assert.equal(due('2026-12-13T13:20:00Z'), 0);
  assert.equal(due('2026-12-13T15:20:00Z'), 1); // 12:20 en Chile: sigue después de la mañana
  assert.equal(due('2026-12-13T08:00:00Z', new Map()), 0); // 05:00 en Chile
  assert.equal(due('2026-12-14T20:20:00Z'), 0); // la cita de las 17:00 ya pasó
  assert.deepEqual(googleReminders(1, -4).overrides.map(o => o.minutes), [1440, 720, 480, 240, 30]);
  assert.deepEqual(googleReminders(0, -2).overrides.map(o => o.minutes), [360, 240, 120, 30]);
});
