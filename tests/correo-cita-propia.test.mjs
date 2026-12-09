// Correo de confirmación de citas creadas en la aplicación (sin evento de Google). Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import nodeModule from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const src = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('la tarjeta semanal ofrece el correo en toda cita futura y no tiene control manual', () => {
  const page = src('app/page.tsx');
  assert.match(page, /onMail&&event\.id!==0&&!\["cancelada","reagendada"\]/);
  assert.doesNotMatch(page, /data-testid="agenda-status"/, 'sin etiqueta de estado en la tarjeta');
  assert.match(page, /Enviar correo de confirmación"\}/);
  assert.doesNotMatch(page, /AttendanceSelect|onStatus=\{setAgendaStatus\}/);
  assert.match(src('app/api/appointment-mail/route.ts'), /eventId === 0/);
});

test('la misma hora como evento de Google y cita propia recibe un solo correo', async () => {
  const { selectReminders } = await import('../lib/appointment-mail.ts');
  const base = { startAt: '2026-11-25T13:00:00.000Z', endAt: '2026-11-25T13:30:00.000Z', status: 'confirmed', allDay: false };
  const patients = [{ id: 1, name: 'Ana Prueba Uno', rut: '', phone: '', email: 'ana@example.com' }];
  const events = [{ ...base, id: -4, title: 'Ana Prueba Uno · Control', patientId: 1 }, { ...base, id: 9, title: 'Ana Prueba Uno', patientId: null }];
  const input = { events, patients, day: '2026-11-25', confirmedEventIds: new Set(), alreadySent: new Set() };
  assert.deepEqual(selectReminders(input).map((c) => c.event.id), [9]);
  assert.deepEqual(selectReminders({ ...input, alreadySent: new Set([`9|${base.startAt}`]) }), []);
});

const canRun = typeof nodeModule.registerHooks === 'function' && await import('node:sqlite').then(() => true, () => false);
test('con base real: envío automático, confirmación del paciente y aislamiento', { skip: !canRun && 'node:sqlite o registerHooks no disponibles' }, async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const root = path.resolve(new URL('..', import.meta.url).pathname);
  const sentMails = [];
  globalThis.__gdSentMails = sentMails;
  nodeModule.registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'cloudflare:workers') return { url: 'data:text/javascript,export const env = globalThis.__gdTestEnv;', shortCircuit: true };
      if (specifier === '@/app/drive-oauth') return { url: 'data:text/javascript,export const sendMailWithSender = async (sender, raw) => { if (globalThis.__gdFailMail) throw new Error("Gmail no aceptó el envío"); globalThis.__gdSentMails.push(raw); };', shortCircuit: true };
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
  const { chileDay } = await import('../lib/chile-day.ts');
  const { nextDay } = await import('../lib/today-agenda.ts');
  const { chileLocalToIso } = await import('../lib/appointment-events.ts');
  const now = new Date();
  const day = nextDay(chileDay(now.toISOString()));
  sqlite.exec(`CREATE TABLE appointments (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT, patient_id INTEGER, day TEXT, time TEXT, reason TEXT, minutes INTEGER);
    CREATE TABLE patients (id INTEGER PRIMARY KEY, owner_id TEXT, name TEXT, rut TEXT, phone TEXT, email TEXT);
    CREATE TABLE calendar_events (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT, calendar_id TEXT, google_event_id TEXT, title TEXT, start_at TEXT, end_at TEXT, status TEXT, all_day INTEGER, patient_id INTEGER);
    INSERT INTO patients VALUES (1, 'A', 'Ana Prueba Uno', '', '', 'ana@example.com'), (2, 'A', 'Berta Prueba Dos', '', '', 'berta@example.com'), (3, 'A', 'Carla Prueba Tres', '', '', '');
    INSERT INTO appointments (owner_id, patient_id, day, time, reason) VALUES ('A', 1, '${day}', '10:00', 'x'), ('A', 2, '${day}', '12:00', 'x'), ('A', 3, '${day}', '15:00', 'x');`);
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    run: async () => { const r = sqlite.prepare(sql).run(...values); return { meta: { changes: Number(r.changes) } }; },
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
  });
  globalThis.__gdTestEnv = { DB: { prepare: (sql) => statement(sql) } };

  const db = await import('../app/appointment-mail-db.ts');
  const mail = await import('../app/appointment-mail.ts');
  const attendance = await import('../app/attendance-db.ts');
  const route = await import('../app/api/confirmar/route.ts');
  await db.saveSender('A', 'sub', 'clinica@example.com', 'x', 'https://speakdent.cl');
  await db.updateSettings('A', { enabled: true });
  // La de las 12:00 ya está confirmada: no se le vuelve a preguntar.
  await attendance.setAttendance('A', 'app', 2, 'confirmada');

  const run = await mail.runReminderCycle({ ownerId: 'A', now, force: true });
  assert.equal(run[0].sent, 1, run[0].detail);
  assert.equal((await mail.runReminderCycle({ ownerId: 'A', now, force: true }))[0].sent, 0, 'un solo correo por cita');
  assert.ok((await db.sentReminders('A'))[-1]);
  assert.deepEqual(await db.sentReminders('B'), {}, 'aislamiento');
  assert.equal((await mail.previewReminder('A', -1)).email, 'ana@example.com');
  const firstSentAt = (await mail.previewReminder('A', -1)).previousSentAt;
  await assert.rejects(mail.sendReminderNow('A', -1), /Ya se envió/, 'no reenvía sin orden explícita');
  globalThis.__gdFailMail = true;
  await assert.rejects(mail.sendReminderNow('A', -1, false, { previousSentAt: firstSentAt }), /Gmail no aceptó/);
  globalThis.__gdFailMail = false;
  assert.equal((await mail.previewReminder('A', -1)).previousSentAt, firstSentAt, 'un fallo de Gmail conserva el envío previo y su enlace');
  await assert.rejects(mail.previewReminder('B', -1), /Primero conecta|No encontré/);
  await assert.rejects(mail.previewReminder('A', -3), /no tiene correo/);

  // Un evento de Google cancelado en la aplicación no recibe correo.
  const at = chileLocalToIso(day, '17:00');
  sqlite.prepare("INSERT INTO calendar_events (id, owner_id, calendar_id, google_event_id, title, start_at, end_at, status, all_day, patient_id) VALUES (50, 'A', 'c', 'g50', 'x', ?, ?, 'confirmed', 0, 2)").run(at, new Date(Date.parse(at) + 1800000).toISOString());
  await attendance.setAttendance('A', 'cal', 50, 'cancelada');
  assert.equal((await mail.runReminderCycle({ ownerId: 'A', now, force: true }))[0].sent, 0, 'cancelada');

  // El paciente responde con el botón de su correo.
  const raw = Buffer.from(sentMails[0].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  const parts = [raw, ...[...raw.matchAll(/\r?\n\r?\n([A-Za-z0-9+/=\r\n]{40,})/g)].map(m => Buffer.from(m[1], 'base64').toString('utf8'))].join('\n');
  const token = parts.match(/confirmar\?t=([A-Za-z0-9_-]{30,80})/)?.[1];
  assert.ok(token, 'el correo lleva el enlace');
  const answer = (a) => route.POST(new Request('https://speakdent.cl/api/confirmar', { method: 'POST', headers: { origin: 'https://speakdent.cl', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ t: token, a }).toString() }));
  assert.equal((await answer('si')).status, 200);
  assert.equal((await attendance.loadAttendance('A'))['app:1'], 'confirmada_email');
  assert.ok((await db.confirmedOwnByMail('A'))[-1]);
  assert.deepEqual(await db.declinedEvents('A'), []);

  assert.equal((await answer('no')).status, 200);
  assert.equal((await attendance.loadAttendance('A'))['app:1'], 'notificada_email');
  assert.deepEqual(await db.declinedEvents('A'), [-1]);
  assert.deepEqual(await db.confirmedOwnByMail('A'), {});

  // Si la cita cambia de hora, el enlace y las marcas dejan de valer.
  sqlite.exec("UPDATE appointments SET time = '16:00' WHERE id = 1");
  assert.equal((await answer('si')).status, 404);
  assert.deepEqual(await db.declinedEvents('A'), []);
  assert.equal((await db.sentReminders('A'))[-1], undefined);
  assert.ok(chileLocalToIso(day, '16:00'));
});

test('sin correo de envío, el diálogo explica dónde conectarlo y quién puede hacerlo', () => {
  const route = src('app/api/appointment-mail/route.ts');
  assert.match(route, /needsSender: true, canConnect: managesSpace\(user\)/);
  const page = src('app/page.tsx');
  assert.match(page, /data-testid="appointment-mail-needs-sender"/);
  assert.match(page, /mailDialog\.canConnect\?[\s\S]*?href="\/api\/drive\/connect\?mail=1"/);
  assert.match(page, /Pídele al titular o a un administrador/);
});
