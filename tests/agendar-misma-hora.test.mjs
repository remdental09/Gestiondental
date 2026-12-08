import test from 'node:test';
import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';

// Dos citas iguales el mismo día: se agendan si son a distinta hora y se bloquean a la misma. Datos ficticios.
const canRun = typeof nodeModule.registerHooks === 'function' && await import('node:sqlite').then(() => true, () => false);
const skip = !canRun && 'node:sqlite o registerHooks no disponibles';
const DAY = '2099-03-02';

const connected = async () => {
  const { clinic } = await import('./helpers/drive-clinic.mjs');
  const c = await clinic();
  await c.load('@/app/calendar-two-way').ensureTwoWay?.();
  return c;
};

test('agenda: el mismo título a otra hora se guarda; a la misma hora no', { skip }, async () => {
  const c = await connected();
  await c.load('@/app/drive-oauth').listCalendarConnections('owner');
  const cipher = c.sqlite.prepare('SELECT refresh_token_ciphertext AS v FROM google_drive_connections').get().v;
  c.sqlite.prepare("INSERT INTO google_calendar_connections (owner_id, google_sub, google_email, refresh_token_ciphertext, can_write, connected_at) VALUES ('owner', 'sub', 'prueba@example.test', ?, 1, '2026-01-01')").run(cipher);
  const create = (time) => c.createAgendaEvent('owner', { title: 'Persona Inventada · Control', day: DAY, time });
  // El Google simulado repite el id: cada evento creado se renombra para que no se pisen.
  let n = 0;
  const keep = () => c.sqlite.prepare('UPDATE calendar_events SET google_event_id = ? WHERE google_event_id = ?').run('e' + (++n), 'events');
  const first = await create('09:00');
  assert.equal(first.error, undefined);
  keep();
  assert.match((await create('09:00')).error, /a esa hora/);
  const second = await create('17:00');
  assert.equal(second.error, undefined);
  keep();
  assert.equal(c.count('calendar_events'), 2);
});

test('reserva con ficha: otra hora sí, misma hora no; lo automático no repite el motivo ese día', { skip }, async () => {
  const c = await connected();
  const { validateAppointmentBooking } = c.load('@/app/agenda-box-db');
  c.sqlite.prepare("INSERT INTO appointments (owner_id, patient_id, day, time, reason, created_at) VALUES ('owner', 1, ?, '09:00', 'Control: prueba', 'x')").run(DAY);
  const book = (time, extra = {}) => validateAppointmentBooking('owner', { patientId: 1, day: DAY, time, reason: 'Control: prueba', minutes: 30, ...extra });
  assert.equal(await book('17:00'), null);
  assert.match(await book('09:00'), /en ese horario/);
  assert.match(await book('17:00', { oncePerDay: true }), /mismo motivo/);
  // Igual cuando la otra cita solo está en Google Calendar.
  const name = c.sqlite.prepare('SELECT name FROM patients WHERE id = 1').get().name;
  const { chileLocalToIso } = await import('../lib/appointment-events.ts');
  c.sqlite.prepare("INSERT INTO calendar_events (owner_id, calendar_id, google_event_id, title, start_at, end_at, source_time_zone, status, all_day, patient_id, imported_at) VALUES ('owner', 'g:sub:x', 'solo-google', ?, ?, ?, 'America/Santiago', 'confirmed', 0, 1, 'x')")
    .run(name + ' · Limpieza', chileLocalToIso(DAY, '12:00'), chileLocalToIso(DAY, '12:30'));
  const clean = (time, extra = {}) => book(time, { reason: 'Limpieza', ...extra });
  assert.equal(await clean('15:00'), null);
  assert.match(await clean('12:00'), /en ese horario/);
  assert.match(await clean('15:00', { oncePerDay: true }), /mismo motivo/);
});
