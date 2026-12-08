import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import * as nodeModule from 'node:module';
import { cleanRemindDays, countdownLabel, daysUntil, priorityState } from '../lib/priority.ts';
import { apiDenied } from '../lib/role-policy.ts';

const src = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('avisa desde los días elegidos hasta el mismo día, hasta que quede listo', () => {
  const item = { day: '2026-12-11', remindDays: 3, readyAt: null };
  assert.equal(priorityState(item, '2026-12-07'), 'programada');
  assert.equal(priorityState(item, '2026-12-08'), 'avisar');
  assert.equal(priorityState(item, '2026-12-11'), 'avisar');
  assert.equal(priorityState({ ...item, readyAt: 'x' }, '2026-12-10'), 'listo');
  assert.equal(daysUntil('2026-12-31', '2027-01-02'), 2);
  assert.deepEqual([countdownLabel(0), countdownLabel(1), countdownLabel(4)], ['hoy', 'mañana', 'en 4 días']);
  assert.deepEqual([cleanRemindDays(0), cleanRemindDays('7'), cleanRemindDays(900), cleanRemindDays(-1), cleanRemindDays(undefined)], [0, 7, 60, 3, 3]);
});

test('recepción marca; la asistente solo ve', () => {
  assert.equal(apiDenied('recepcion', 'PUT', '/api/prioridades'), null);
  assert.equal(apiDenied('asistente', 'GET', '/api/prioridades'), null);
  assert.ok(apiDenied('asistente', 'PUT', '/api/prioridades'));
});

test('la agenda ofrece la estrella, la vista de prioritarias y agendar tocando el día', () => {
  const page = src('app/page.tsx');
  assert.match(page, /\["vip","★ Prioritarias"\]/);
  assert.match(page, /<PriorityField value=\{newAppt\.priority\}/);
  assert.match(page, /onClick=\{\(\)=>onPickDay\(day\.key\)\}/);
  assert.equal(page.match(/onPickDay=\{spaceRole==="asistente"\?undefined:openNewApptOn\}/g).length, 3);
  assert.match(page, /section==="Agenda"\?openNewAppt\(\)/);
});

const canRun = typeof nodeModule.registerHooks === 'function' && await import('node:sqlite').then(() => true, () => false);
test('con base real: la estrella sigue a la cita, se cierra sola y no cruza espacios', { skip: !canRun && 'node:sqlite o registerHooks no disponibles' }, async () => {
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
  sqlite.exec(`CREATE TABLE patients (id INTEGER PRIMARY KEY, owner_id TEXT, name TEXT);
    CREATE TABLE appointments (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT, patient_id INTEGER NOT NULL, day TEXT, time TEXT, reason TEXT, created_at TEXT);
    CREATE TABLE calendar_events (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT, calendar_id TEXT, google_event_id TEXT, title TEXT, start_at TEXT, end_at TEXT, status TEXT, patient_id INTEGER);
    INSERT INTO patients VALUES (1, 'A', 'Paciente Ficticio');
    INSERT INTO appointments (owner_id, patient_id, day, time, reason) VALUES ('A', 1, '2026-12-11', '18:00', 'Instalar corona');
    INSERT INTO calendar_events (owner_id, calendar_id, google_event_id, title, start_at, status, patient_id) VALUES ('A', 'c', 'g1', 'Paciente Ficticio · Instalar corona', '2026-12-11T21:00:00.000Z', 'confirmed', 1), ('A', 'c', 'g2', 'Paciente nuevo · Prótesis', '2026-12-09T13:00:00.000Z', 'confirmed', NULL);`);
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    run: async () => { sqlite.prepare(sql).run(...values); return {}; },
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
  });
  globalThis.__gdTestEnv = { DB: { prepare: (sql) => statement(sql) } };
  const db = await import('../app/priority-db.ts');
  await db.listPriorities('A', '2026-12-07');
  sqlite.exec("INSERT INTO appointment_google_events (owner_id, appointment_id, google_sub, calendar_id, event_id) VALUES ('A', 1, 's', 'c', 'g1')");

  // Marcada desde la tarjeta de Google: queda en la cita de la ficha y se reconoce con ambos ids.
  assert.equal(await db.savePriority('A', 1, { note: 'Corona pieza 1.6', remindDays: 3 }), true);
  assert.equal(await db.savePriority('A', 2, { note: '', remindDays: 1 }), true);
  assert.equal(await db.savePriority('B', 1, { note: 'ajena', remindDays: 3 }), false);
  let items = await db.listPriorities('A', '2026-12-07');
  assert.deepEqual(items.map(i => [i.who, i.day, i.time, i.eventIds]), [['Paciente nuevo · Prótesis', '2026-12-09', '10:00', [2]], ['Paciente Ficticio', '2026-12-11', '18:00', [-1, 1]]]);
  assert.deepEqual(await db.listPriorities('B', '2026-12-07'), []);

  // «Listo» se conserva al cambiar solo los días, y se pierde si cambia lo que hay que asegurar.
  await db.setPriorityReady('A', -1, true);
  await db.savePriority('A', -1, { note: 'Corona pieza 1.6', remindDays: 7 });
  assert.ok((await db.listPriorities('A', '2026-12-07'))[1].readyAt);
  await db.savePriority('A', -1, { note: 'Corona y perno', remindDays: 7 });
  assert.equal((await db.listPriorities('A', '2026-12-07'))[1].readyAt, null);

  // Reagendar mueve la estrella; atendida, cancelada en Google, borrada o pasada dejan de mostrarse.
  sqlite.exec("UPDATE appointments SET day = '2026-12-18' WHERE id = 1");
  assert.equal((await db.listPriorities('A', '2026-12-07'))[1].day, '2026-12-18');
  sqlite.exec("INSERT INTO appointment_attendance VALUES ('A', 'cal', 1, 'atendida', 'x'); UPDATE calendar_events SET status = 'cancelled' WHERE id = 2");
  assert.deepEqual(await db.listPriorities('A', '2026-12-07'), []);
  sqlite.exec("DELETE FROM appointment_attendance");
  assert.deepEqual(await db.listPriorities('A', '2026-12-19'), []);
  assert.equal(await db.removePriority('A', -1), true);
  assert.deepEqual(await db.listPriorities('A', '2026-12-07'), []);
});
