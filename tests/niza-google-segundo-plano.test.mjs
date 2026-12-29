import test from 'node:test';
import assert from 'node:assert/strict';
import { clinic } from './helpers/drive-clinic.mjs';

// Ficha, citas y Google sintéticos. La base es SQLite con las migraciones reales y app/drive-oauth.ts sin sustituir.
const DAY = '2099-03-10', NEW_DAY = '2099-03-11';
async function linked() {
  const c = await clinic(1);
  await c.load('@/app/calendar-two-way').ensureTwoWay();
  await c.appointmentGoogleSyncState('owner', 1);
  await c.load('@/app/attendance-db').ensureAttendance();
  c.sqlite.prepare("INSERT INTO google_calendar_connections (owner_id, google_sub, google_email, refresh_token_ciphertext, connected_at, ok, can_write) SELECT owner_id, google_sub, google_email, refresh_token_ciphertext, connected_at, 1, 1 FROM google_drive_connections").run();
  c.sqlite.prepare("INSERT INTO appointments (id, owner_id, patient_id, day, time, minutes, reason, created_at) VALUES (1, 'owner', 1, ?, '10:00', 30, 'Control', '2026-01-01')").run(DAY);
  c.sqlite.prepare("INSERT INTO appointment_google_events (owner_id, appointment_id, google_sub, calendar_id, event_id) VALUES ('owner', 1, 'principal-sub', 'g:principal-sub:cal@example.test', 'ev1')").run();
  const move = (day, time) => { c.sqlite.prepare('UPDATE appointments SET day = ?, time = ? WHERE id = 1').run(day, time); return c.load('@/app/calendar-two-way').enqueuePending('owner', 1, 'upsert', 'mover'); };
  const cancel = () => c.sqlite.prepare("INSERT INTO appointment_attendance (owner_id, source, ref_id, status, updated_at) VALUES ('owner', 'app', 1, 'cancelada', '2026-01-01')").run();
  const writes = () => (c.google.calendar ?? []).filter(x => x.method !== 'GET');
  // Ejecuta `during` una sola vez mientras Google responde a la primera escritura.
  const whilePatching = during => { let done = false; c.google.delay = (url, method) => { if (method === 'PATCH' && !done) { done = true; during(); } return 5; }; };
  return { ...c, move, cancel, writes, whilePatching, pending: () => c.count('google_pending_writes') };
}

test('cancelar con trabajo en segundo plano responde sin esperar a Google y deja la cola escrita', async () => {
  const c = await linked();
  const jobs = [];
  assert.equal(await c.cancelLinkedAppointmentInGoogle('owner', 1, job => jobs.push(job)), 'pending');
  assert.equal(jobs.length, 1);
  await Promise.all(jobs);
  assert.deepEqual(c.writes().map(x => x.method), ['DELETE']);
  assert.equal(c.pending(), 0);
});

test('si Google falla, la escritura queda pendiente y se reintenta', async () => {
  const c = await linked();
  c.google.calendarDown = true;
  const jobs = [];
  await c.cancelLinkedAppointmentInGoogle('owner', 1, job => jobs.push(job));
  await Promise.all(jobs);
  assert.equal(c.pending(), 1);
  c.google.calendarDown = false;
  await c.processPendingWrites('owner');
  assert.equal(c.pending(), 0);
});

test('mover dos veces seguidas: Google termina con la última hora', async () => {
  const c = await linked();
  await c.move(NEW_DAY, '11:00');
  c.whilePatching(() => { c.move(NEW_DAY, '16:30'); });
  await c.processPendingWrites('owner');
  const patches = c.writes().filter(x => x.method === 'PATCH');
  assert.deepEqual(patches.map(x => x.body.start.dateTime), [NEW_DAY + 'T11:00:00', NEW_DAY + 'T16:30:00']);
  assert.equal(c.pending(), 0);
});

test('cancelar mientras Google recibe el cambio de hora: el evento no revive', async () => {
  const c = await linked();
  await c.move(NEW_DAY, '11:00');
  c.whilePatching(() => c.cancel());
  await c.processPendingWrites('owner');
  assert.deepEqual(c.writes().map(x => x.method), ['PATCH', 'DELETE']);
  assert.equal(c.pending(), 0);
});
