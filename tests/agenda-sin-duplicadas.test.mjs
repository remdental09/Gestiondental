import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import * as nodeModule from 'node:module';
import { mergeAgendaEvents, uniqueAgendaEvents, appointmentsAsEvents, attendanceForAgenda, marksForAgenda } from '../lib/appointment-events.ts';

// Una cita de Google cuyo título es solo el nombre salía dos veces: «Nombre» y «Nombre · Cita». Datos ficticios.
const START = '2026-12-09T21:00:00.000Z';
const NAME = 'Paciente Ficticio Prueba';
const google = (over = {}) => ({ id: 50, title: NAME, startAt: START, endAt: '2026-12-09T23:30:00.000Z', sourceTimeZone: 'America/Santiago', htmlLink: null, status: 'confirmed', allDay: false, patientId: 1, ...over });
const ficha = (rows = [{ id: 7, patientId: 1, day: '09-12-2026', time: '18:00', reason: 'Cita', minutes: 150 }]) => appointmentsAsEvents(rows, () => NAME, []);
const agenda = (calendar, own = ficha(), options = {}) => uniqueAgendaEvents(mergeAgendaEvents(calendar, own, options), options.attendance ?? {});

test('evento enlazado: una sola tarjeta, la de Google, que recuerda su cita de la ficha', () => {
  const out = agenda([google({ appointmentId: 7 })]);
  assert.deepEqual(out.map(e => [e.id, e.title, e.appointmentId]), [[50, NAME, 7]]);
});

test('sin enlace: mismo paciente y misma hora también es la misma cita', () => {
  assert.deepEqual(agenda([google()]).map(e => [e.id, e.appointmentId]), [[50, 7]]);
  // El evento sin paciente asignado se reconoce por el nombre (patientOf).
  assert.equal(agenda([google({ patientId: null })], ficha(), { patientOf: e => e.patientId ?? 1 }).length, 1);
  // La hora puede venir escrita con desfase en vez de «Z».
  assert.equal(agenda([google({ startAt: '2026-12-09T18:00:00-03:00' })]).length, 1);
});

test('dos eventos de Google del mismo paciente a la misma hora se ven una vez; gana el enlazado', () => {
  const out = agenda([google({ id: 60, title: `Control ${NAME}` }), google({ appointmentId: 7 })]);
  assert.deepEqual(out.map(e => e.id), [50]);
});

test('no se juntan citas distintas: otra hora u otro paciente', () => {
  assert.equal(agenda([google({ startAt: '2026-12-09T13:00:00.000Z', title: `${NAME} · limpieza` })]).length, 2);
  assert.equal(agenda([google({ patientId: 2, title: 'Otra Persona Inventada' })]).length, 2);
});

test('si la app movió la cita y Google aún no, se muestra la hora de la ficha en la misma tarjeta', () => {
  const moved = ficha([{ id: 7, patientId: 1, day: '09-12-2026', time: '19:00', reason: 'Cita', minutes: 30 }]);
  const pending = agenda([google({ appointmentId: 7 })], moved, { pending: [50] });
  assert.deepEqual(pending.map(e => [e.id, e.startAt]), [[50, '2026-12-09T22:00:00.000Z']]);
  assert.deepEqual(agenda([google({ appointmentId: 7 })], moved).map(e => e.startAt), [START]);
});

test('el estado y el correo marcados en la copia de la ficha se conservan en la tarjeta unida', () => {
  const stored = { 'app:7': 'confirmada' };
  const cards = agenda([google({ appointmentId: 7 })], ficha(), { attendance: stored });
  assert.equal(attendanceForAgenda(cards, stored)['cal:50'], 'confirmada');
  // Si se había marcado «cancelada» solo en una copia para sacar la repetida, vale el estado vigente.
  assert.equal(attendanceForAgenda(cards, { 'cal:50': 'cancelada', 'app:7': 'confirmada' })['cal:50'], 'confirmada');
  assert.equal(attendanceForAgenda(cards, { 'cal:50': 'atendida', 'app:7': 'confirmada' })['cal:50'], 'atendida');
  const marks = marksForAgenda(cards, { confirmed: {}, declined: [-7], sent: { [-7]: '2026-12-08T12:00:00Z' } });
  assert.equal(marks.sent[50], '2026-12-08T12:00:00Z');
  assert.ok(marks.declined.includes(50));
});

test('una cita cancelada y vuelta a tomar a la misma hora no hereda «cancelada»', () => {
  const attendance = { 'app:7': 'cancelada' };
  const cards = agenda([google()], ficha(), { attendance });
  assert.deepEqual(cards.map(e => [e.id, e.appointmentId]), [[50, undefined]]);
  assert.equal(attendanceForAgenda(cards, attendance)['cal:50'], undefined);
});

test('el respaldo antiguo de calendario (id negativo) no reemplaza a la cita de la ficha', () => {
  assert.deepEqual(agenda([google({ id: -3 })]).map(e => e.id), [-7]);
});

test('dos citas el mismo día con el mismo motivo a distinta hora se ven las dos', () => {
  const rows = [{ id: 7, patientId: 1, day: '09-12-2026', time: '09:00', reason: 'Control', minutes: 30 }, { id: 8, patientId: 1, day: '09-12-2026', time: '17:00', reason: 'Control', minutes: 30 }];
  assert.deepEqual(agenda([], ficha(rows)).map(e => e.id), [-7, -8]);
  // También con eventos de Google titulados solo con el nombre.
  const two = [google({ id: 50, startAt: '2026-12-09T12:00:00.000Z' }), google({ id: 51, startAt: '2026-12-09T20:00:00.000Z' })];
  assert.deepEqual(agenda(two, []).map(e => e.id), [50, 51]);
  // La misma hora y el mismo título, aun sin paciente, sigue siendo una sola.
  assert.equal(agenda([google({ patientId: null }), google({ id: 51, patientId: null })], []).length, 1);
});

test('la cancelada o reagendada no vuelve a aparecer si hay otra vigente ese día', () => {
  const rows = [{ id: 7, patientId: 1, day: '09-12-2026', time: '09:00', reason: 'Control', minutes: 30 }, { id: 8, patientId: 1, day: '09-12-2026', time: '17:00', reason: 'Control', minutes: 30 }];
  for (const status of ['cancelada', 'reagendada']) assert.deepEqual(agenda([], ficha(rows), { attendance: { 'app:7': status } }).map(e => e.id), [-8]);
  // Sin otra vigente, la cancelada se sigue viendo.
  assert.deepEqual(agenda([], ficha(rows.slice(0, 1)), { attendance: { 'app:7': 'cancelada' } }).map(e => e.id), [-7]);
});

test('la agenda usa la unión y la ficha recibe el enlace', () => {
  const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /uniqueAgendaEvents\(mergedEvents,attendanceForAgenda\(mergedEvents,storedAttendance\)\)/);
  assert.match(readFileSync(new URL('../app/api/clinical/route.ts', import.meta.url), 'utf8'), /appointmentId: agendaSync\.links\[e\.id\]/);
});

const canRun = typeof nodeModule.registerHooks === 'function' && await import('node:sqlite').then(() => true, () => false);
test('con base real: importar un evento titulado solo con el nombre deja una sola tarjeta', { skip: !canRun && 'node:sqlite o registerHooks no disponibles' }, async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const root = path.resolve(new URL('..', import.meta.url).pathname);
  nodeModule.registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'cloudflare:workers') return { url: 'data:text/javascript,export const env = globalThis.__gdTestEnv;', shortCircuit: true };
      if (specifier.startsWith('@/')) return next(pathToFileURL(path.join(root, specifier.slice(2))).href + '.ts', context);
      return next(specifier, context);
    },
  });
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`CREATE TABLE patients (id INTEGER PRIMARY KEY, owner_id TEXT, name TEXT, phone TEXT DEFAULT '', email TEXT DEFAULT '');
    CREATE TABLE appointments (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT, patient_id INTEGER NOT NULL, day TEXT, time TEXT, reason TEXT, created_at TEXT);
    CREATE TABLE calendar_events (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT, calendar_id TEXT, google_event_id TEXT, title TEXT, start_at TEXT, end_at TEXT, source_time_zone TEXT, html_link TEXT, status TEXT, all_day INTEGER, patient_id INTEGER, imported_at TEXT, source_updated_at TEXT, UNIQUE(owner_id, calendar_id, google_event_id));
    INSERT INTO patients (id, owner_id, name) VALUES (1, 'A', 'Paciente Ficticio Prueba');`);
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    run: async () => { const r = sqlite.prepare(sql).run(...values); return { meta: { changes: Number(r.changes) } }; },
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
  });
  globalThis.__gdTestEnv = { DB: { prepare: (sql) => statement(sql) } };
  await (await import('../app/followup-db.ts')).ensureFollowup();
  const tw = await import('../app/calendar-two-way.ts');
  await tw.ensureTwoWay();
  await tw.applyGoogleEvents('A', 's1', [{ calendarKey: 'g:s1:agenda', importable: true, event: { id: 'n1', status: 'confirmed', updated: '2026-12-08T12:00:00Z', summary: NAME, start: { dateTime: '2026-12-09T18:00:00-03:00' }, end: { dateTime: '2026-12-09T20:30:00-03:00' } } }], new Date('2026-12-08T12:00:00Z'));
  const rows = sqlite.prepare('SELECT id, patient_id AS patientId, day, time, reason, minutes FROM appointments').all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].reason, 'Cita');
  const flags = await tw.agendaSyncFlags('A');
  const events = sqlite.prepare('SELECT id, title, start_at AS startAt, end_at AS endAt, patient_id AS patientId FROM calendar_events').all()
    .map(e => ({ ...google(), ...e, ...(flags.links[e.id] ? { appointmentId: flags.links[e.id] } : {}) }));
  const own = appointmentsAsEvents(rows.map(row => ({ ...row })), () => NAME, []);
  assert.equal(uniqueAgendaEvents([...events, ...own]).length, 2, 'así salía antes: repetida');
  assert.deepEqual(agenda(events, own).map(e => [e.title, e.appointmentId]), [[NAME, rows[0].id]]);
  // Otra cuenta no ve estos enlaces.
  assert.deepEqual((await tw.agendaSyncFlags('B')).links, {});

  // En Google, el mismo motivo: a otra hora es otra cita; a la misma hora o cruzada, la misma.
  const incoming = (id, from, to, summary = NAME) => ({ calendarKey: 'g:s1:agenda', importable: true, event: { id, status: 'confirmed', updated: '2026-12-08T12:00:00Z', summary, start: { dateTime: from }, end: { dateTime: to } } });
  const apply = (...events) => tw.applyGoogleEvents('A', 's1', events, new Date('2026-12-08T12:00:00Z'));
  const times = (day) => sqlite.prepare('SELECT time FROM appointments WHERE day = ? ORDER BY time').all(day).map(row => row.time);
  const extra = [incoming('n2', '2026-12-09T09:00:00-03:00', '2026-12-09T09:30:00-03:00'), incoming('n3', '2026-12-09T18:15:00-03:00', '2026-12-09T18:45:00-03:00'), incoming('n4', '2026-12-09T18:00:00-03:00', '2026-12-09T20:30:00-03:00')];
  await apply(...extra);
  assert.deepEqual(times('2026-12-09'), ['09:00', '18:00']);
  await apply(...extra);
  assert.deepEqual(times('2026-12-09'), ['09:00', '18:00'], 'volver a leer Google no agrega nada');
  assert.equal(Object.keys((await tw.agendaSyncFlags('A')).links).length, 2);
  // Dos controles el mismo día: dos citas, un solo control.
  await apply(incoming('c1', '2026-12-15T10:00:00-03:00', '2026-12-15T10:30:00-03:00', `Control ${NAME}`), incoming('c2', '2026-12-15T16:00:00-03:00', '2026-12-15T16:30:00-03:00', `Control ${NAME}`));
  assert.deepEqual(times('2026-12-15'), ['10:00', '16:00']);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM patient_controls WHERE due_on = '2026-12-15'").get().n, 1);
});
