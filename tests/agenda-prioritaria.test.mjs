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
    CREATE TABLE calendar_events (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT, calendar_id TEXT, google_event_id TEXT, title TEXT, start_at TEXT, end_at TEXT, status TEXT, patient_id INTEGER, imported_at TEXT NOT NULL DEFAULT '');
    INSERT INTO patients VALUES (1, 'A', 'Paciente Ficticio');
    INSERT INTO appointments (owner_id, patient_id, day, time, reason) VALUES ('A', 1, '2026-12-11', '18:00', 'Instalar corona');
    INSERT INTO calendar_events (owner_id, calendar_id, google_event_id, title, start_at, status, patient_id) VALUES ('A', 'c', 'g1', 'Paciente Ficticio · Instalar corona', '2026-12-11T21:00:00.000Z', 'confirmed', 1), ('A', 'c', 'g2', 'Paciente nuevo · Prótesis', '2026-12-09T13:00:00.000Z', 'confirmed', NULL);`);
  let queries = 0;
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    run: async () => { queries++; sqlite.prepare(sql).run(...values); return {}; },
    first: async () => { queries++; return sqlite.prepare(sql).get(...values) ?? null; },
    all: async () => { queries++; return { results: sqlite.prepare(sql).all(...values) }; },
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
  // Sin nota propia se recuerda el motivo: guardar ese mismo texto solo cambia los días.
  await db.savePriority('A', -1, { note: '', remindDays: 7 });
  await db.setPriorityReady('A', -1, true);
  await db.savePriority('A', -1, { note: 'Instalar corona', remindDays: 14 });
  assert.ok((await db.listPriorities('A', '2026-12-07'))[1].readyAt);
  // «Reagendada» no apaga el aviso de la cita que se movió.
  sqlite.exec("INSERT INTO appointment_attendance VALUES ('A', 'app', 1, 'reagendada', 'x')");
  assert.equal((await db.listPriorities('A', '2026-12-07')).length, 2);
  sqlite.exec("DELETE FROM appointment_attendance");

  // Reagendar mueve la estrella; atendida, cancelada en Google, borrada o pasada dejan de mostrarse.
  sqlite.exec("UPDATE appointments SET day = '2026-12-18' WHERE id = 1");
  assert.equal((await db.listPriorities('A', '2026-12-07'))[1].day, '2026-12-18');
  sqlite.exec("INSERT INTO appointment_attendance VALUES ('A', 'cal', 1, 'atendida', 'x'); UPDATE calendar_events SET status = 'cancelled' WHERE id = 2");
  assert.deepEqual(await db.listPriorities('A', '2026-12-07'), []);
  sqlite.exec("DELETE FROM appointment_attendance");
  assert.deepEqual(await db.listPriorities('A', '2026-12-19'), []);
  assert.equal(await db.removePriority('A', -1), true);
  assert.deepEqual(await db.listPriorities('A', '2026-12-07'), []);

  // Un evento sin ficha que luego se asigna y se mueve a otro calendario conserva la estrella.
  sqlite.exec("INSERT INTO calendar_events (id, owner_id, calendar_id, google_event_id, title, start_at, status, imported_at) VALUES (10, 'A', 'c', 'g3', 'Sin ficha · Corona', '2026-12-10T13:00:00.000Z', 'confirmed', '1')");
  await db.savePriority('A', 10, { note: 'Corona', remindDays: 3 });
  sqlite.exec("UPDATE calendar_events SET status = 'cancelled' WHERE id = 10; INSERT INTO calendar_events (id, owner_id, calendar_id, google_event_id, title, start_at, status, imported_at) VALUES (11, 'A', 'otro', 'g3', 'Sin ficha · Corona', '2026-12-10T14:00:00.000Z', 'confirmed', '2')");
  assert.deepEqual((await db.listPriorities('A', '2026-12-07')).map(i => [i.time, i.eventIds]), [['11:00', [11]]]);
  sqlite.exec("INSERT INTO appointments (id, owner_id, patient_id, day, time, reason) VALUES (7, 'A', 1, '2026-12-12', '09:00', 'Corona'); INSERT INTO appointment_google_events (owner_id, appointment_id, google_sub, calendar_id, event_id) VALUES ('A', 7, 's', 'otro', 'g3')");
  assert.deepEqual((await db.listPriorities('A', '2026-12-07')).map(i => [i.who, i.day, i.eventIds]), [['Paciente Ficticio', '2026-12-12', [-7, 11]]]);
  assert.equal(await db.removePriority('A', 11), true);
  assert.deepEqual(await db.listPriorities('A', '2026-12-07'), []);

  // Muchas marcas antiguas y vigentes no multiplican las consultas.
  for (let i = 100; i < 250; i++) {
    sqlite.exec(`INSERT INTO appointments (id, owner_id, patient_id, day, time, reason) VALUES (${i}, 'A', 1, '${i % 2 ? '2026-01-05' : '2026-12-20'}', '09:00', 'Control')`);
    await db.savePriority('A', -i, { note: '', remindDays: 3 });
  }
  queries = 0;
  assert.equal((await db.listPriorities('A', '2026-12-07')).length, 75);
  assert.equal(queries, 2);
});

test('«Día por box» ofrece la estrella, se refresca al agendar fuera y la lista avisa si no se pudo leer', () => {
  const box = src('components/agenda-box-day.tsx'), page = src('app/page.tsx');
  assert.match(box, /<PriorityField value=\{priority\}/);
  assert.match(box, /data-testid="sheet-star"/);
  assert.match(box, /addEventListener\(AGENDA_CHANGED, onSynced\)/);
  assert.match(page, /<AgendaBoxDay [^>]*onStar=\{starTarget\}/);
  assert.equal(page.match(/<PriorityList mode="avisos" items=\{priorities\.items\} error=\{priorities\.error\}/g).length, 2);
  assert.match(page, /setNewAppt\(null\);\s*await star\(-data\.appointment\.id\)/);
  assert.match(src('components/priority.tsx'), /return error \? <p role="alert"/);
});

test("al editar una cita solo se guarda la prioridad que cambió", async () => {
  const { priorityChange, priorityDraft } = await import("../lib/priority.ts");
  const current = { note: "Corona pieza 1.6", remindDays: 7, repeatEvery: 0 };
  assert.deepEqual(priorityDraft(), { on: false, remindDays: 3, repeatEvery: 0, note: "" });
  assert.deepEqual(priorityDraft(current), { on: true, ...current });
  assert.equal(priorityChange(null, current), null);
  assert.equal(priorityChange(priorityDraft(current), current), null);
  assert.equal(priorityChange({ on: false, remindDays: 3, note: "" }), null);
  assert.deepEqual(priorityChange({ on: false, remindDays: 7, note: "" }, current), { method: "DELETE" });
  assert.deepEqual(priorityChange({ on: true, remindDays: 1, repeatEvery: 0, note: " Prótesis " }), { method: "PUT", note: "Prótesis", remindDays: 1, repeatEvery: 0 });
  assert.deepEqual(priorityChange({ on: true, remindDays: 14, repeatEvery: 0, note: current.note }, current), { method: "PUT", note: current.note, remindDays: 14, repeatEvery: 0 });
  // Cambiar solo la repetición también se guarda.
  assert.deepEqual(priorityChange({ on: true, ...current, repeatEvery: 2 }, current), { method: "PUT", note: current.note, remindDays: 7, repeatEvery: 2 });
});
