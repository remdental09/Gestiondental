import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as agendaRef from '../lib/agenda-ref.ts';
import { verifyWrite } from '../lib/live-write-verify.ts';
import { operationPhase } from '../lib/live-orchestrator.ts';
import { dayLoad } from '../lib/day-load.ts';
import { describeLiveWrite } from '../lib/live-voice-confirm.ts';
import { engineHomes } from '../lib/niza-engines.ts';
import { isAppointmentMinutes } from '../lib/agenda-box.ts';

// Datos ficticios: ninguna ficha ni calendario real.
const source = readFileSync(new URL('../app/mcp-agenda-cancel.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const day = '2099-03-10';
const base = { phone: '', minutes: 30, boxId: null, professional: '', professionalId: null, professionalColor: null, needsPatient: false, google: false };
const googleRow = () => ({ ...base, key: 'cal:55', source: 'cal', id: 55, patientId: null, patientName: 'Persona Sin Ficha', reason: '', day, start: '09:30', status: 'agendada', google: true, needsPatient: true, googleCalendarKey: 'g:sub:cal', googleEventKey: 'ev1' });
const appRow = () => ({ ...base, key: 'app:8', source: 'app', id: 8, patientId: null, patientName: 'Paciente', reason: 'Persona Nueva · evaluación', day, start: '11:00', status: 'agendada', calendarEventId: null });
const fichaRow = () => ({ ...base, key: 'app:9', source: 'app', id: 9, patientId: 4, patientName: 'Persona Con Ficha', reason: 'Control', day, start: '12:00', status: 'agendada' });

function setup({ rows = [googleRow(), appRow(), fichaRow()], stored = [], syncBrings = [], deleteResult = { ok: true } } = {}) {
  const state = { rows, stored: new Map(stored), statusCalls: [], moves: [], deleted: [], synced: 0, googleCancels: [], appointmentsLeft: new Set(rows.filter(r => r.source === 'app').map(r => r.id)), calStatus: new Map() };
  const database = { prepare: sql => ({ bind: (...values) => ({ first: async () => {
    if (sql.startsWith('SELECT id FROM calendar_events')) { const id = state.stored.get(values[2]); return id ? { id } : null; }
    if (sql.startsWith('SELECT id FROM appointments')) return state.appointmentsLeft.has(values[1]) ? { id: values[1] } : null;
    if (sql.startsWith('SELECT status FROM calendar_events')) return { status: state.calStatus.get(values[1]) ?? 'confirmed' };
    throw new Error('consulta inesperada: ' + sql);
  } }) }) };
  const imports = {
    '@/lib/agenda-box': { isAppointmentMinutes },
    '@/app/agenda-box-db': {
      loadBoxAppointments: async (owner, from, to) => state.rows.filter(r => r.day >= from && r.day <= to).map(r => ({ ...r })),
      updateBoxAppointment: async (owner, id, change) => { state.moves.push(['app', id, change]); const r = state.rows.find(x => x.source === 'app' && x.id === id); r.day = change.day; r.start = change.time; return { ok: true }; },
      setBoxStatus: async (owner, src, id, status) => { state.statusCalls.push([src, id, status]); const r = state.rows.find(x => x.source === src && x.id === id); if (!r) return false; r.status = status; return true; },
    },
    '@/app/box-db': { db: () => database },
    '@/app/drive-oauth': {
      importGoogleEvent: async (owner, calendarKey, eventId) => { state.synced++; const hit = syncBrings.find(([ev]) => ev === eventId); if (hit) state.stored.set(eventId, hit[1]); return hit ? hit[1] : null; },
      cancelLinkedAppointmentInGoogle: async (owner, id) => { state.googleCancels.push(id); return 'sin-conexion'; },
      updateAgendaEvent: async (owner, id, change) => { state.moves.push(['cal', id, change]); const r = state.rows.find(x => x.source === 'cal' && x.id === id); r.day = change.day; r.start = change.time; return { ok: true }; },
      deleteAgendaEvent: async (owner, id) => { state.deleted.push(id); if (!deleteResult.ok) return deleteResult; if (id < 0) state.appointmentsLeft.delete(-id); else state.calStatus.set(id, 'cancelled'); return deleteResult; },
    },
    '@/lib/agenda-ref': agendaRef,
    '@/lib/day-load': { dayLoad },
    '@/lib/appointment-booking': { isFutureChileAppointment: () => true },
  };
  const exported = {};
  runInNewContext(compiled, { exports: exported, require: name => { assert.ok(name in imports, name); return imports[name]; } });
  return { state, call: input => exported.cancelAgendaEvent('owner-a', input), move: input => exported.moveAgendaEvent('owner-a', input) };
}

test('agendaRef: identifica citas de SpeakDent, de Google ya traídas y de Google en vivo', () => {
  assert.equal(agendaRef.agendaRefOf({ source: 'app', id: 8 }), 'app:8');
  assert.equal(agendaRef.agendaRefOf({ source: 'cal', id: 55 }), 'cal:55');
  const live = agendaRef.agendaRefOf({ source: 'cal', id: 0, googleCalendarKey: 'g:sub:a|b@x', googleEventKey: 'ev 1' });
  assert.deepEqual(agendaRef.parseAgendaRef(live), { kind: 'gcal', calendarKey: 'g:sub:a|b@x', eventId: 'ev 1' });
  assert.equal(agendaRef.parseAgendaRef('app:0'), null);
  assert.equal(agendaRef.parseAgendaRef('cita'), null);
});

test('sin el «sí» no toca nada: devuelve la cita de Google para preguntar', async () => {
  const h = setup();
  const out = await h.call({ agendaRef: 'cal:55', day, time: '09:30', action: 'cancelar', confirmed: false });
  assert.equal(out.needsConfirmation, true);
  assert.equal(out.appointment.title, 'Persona Sin Ficha');
  assert.deepEqual(h.state.statusCalls, []);
});

test('cancela un evento de Google sin ficha (antes «no es una cita nativa»)', async () => {
  const h = setup();
  const out = await h.call({ agendaRef: 'cal:55', day, time: '09:30', action: 'cancelar', confirmed: true });
  assert.equal(out.cancelled, true);
  assert.equal(out.status, 'cancelada');
  assert.deepEqual(h.state.statusCalls, [['cal', 55, 'cancelada']]);
  assert.match(out.note, /sigue en Google/);
});

test('cancela una cita de SpeakDent de un paciente aún sin ficha y avisa a Google', async () => {
  const h = setup();
  const out = await h.call({ agendaRef: 'app:8', day, time: '11:00', action: 'cancelar', confirmed: true });
  assert.equal(out.cancelled, true);
  assert.equal(out.title, 'Persona Nueva · evaluación');
  assert.deepEqual(h.state.googleCancels, [8]);
});

test('elimina un evento de Google y una cita sin ficha, y lo relee', async () => {
  const h = setup();
  const google = await h.call({ agendaRef: 'cal:55', day, time: '09:30', action: 'eliminar', confirmed: true });
  assert.equal(google.deleted, true);
  const app = await h.call({ agendaRef: 'app:8', day, time: '11:00', action: 'eliminar', confirmed: true });
  assert.equal(app.deleted, true);
  assert.deepEqual(h.state.deleted, [55, -8]);
});

test('un evento de Google leído en vivo se trae a SpeakDent antes de cancelarlo', async () => {
  const live = agendaRef.agendaRefOf({ source: 'cal', id: 0, googleCalendarKey: 'g:sub:cal', googleEventKey: 'ev1' });
  const h = setup({ syncBrings: [['ev1', 55]] });
  const out = await h.call({ agendaRef: live, day, time: '09:30', action: 'cancelar', confirmed: true });
  assert.equal(h.state.synced, 1);
  assert.equal(out.cancelled, true);
  assert.equal(out.agendaRef, 'cal:55');
});

test('día u hora que no calzan: no se cancela nada', async () => {
  const h = setup();
  const out = await h.call({ agendaRef: 'cal:55', day, time: '10:00', action: 'cancelar', confirmed: true });
  assert.match(out.error, /No encontré esa cita/);
  assert.deepEqual(h.state.statusCalls, []);
});

test('una cita con ficha se sigue cancelando con cancel_app_appointment', async () => {
  const h = setup();
  const out = await h.call({ agendaRef: 'app:9', day, time: '12:00', action: 'cancelar', confirmed: true });
  assert.match(out.error, /cancel_app_appointment/);
});

test('si Google no deja borrar, se informa y no se dice eliminada', async () => {
  const h = setup({ deleteResult: { ok: false, error: 'Google no permitió borrar la cita (HTTP 403).' } });
  const out = await h.call({ agendaRef: 'cal:55', day, time: '09:30', action: 'eliminar', confirmed: true });
  assert.equal(out.deleted, undefined);
  assert.match(out.error, /403/);
});

test('Niza la tiene en el motor de gestión, con pregunta hablada y relectura', async () => {
  assert.match(readFileSync(new URL('../lib/live-clinical.ts', import.meta.url), 'utf8'), /liveWrites = \[[^\]]*"cancel_agenda_event"/);
  assert.deepEqual(engineHomes('cancel_agenda_event'), ['gestion']);
  assert.match(describeLiveWrite('cancel_agenda_event', { title: 'Persona Sin Ficha', day: '2026-12-16', time: '09:30', action: 'cancelar' }), /cancelar la cita de Persona Sin Ficha del miércoles, 16 de diciembre a las 09:30\. ¿Lo hago\?/);
  assert.match(describeLiveWrite('cancel_agenda_event', { title: 'Persona Sin Ficha', action: 'eliminar' }), /eliminar la cita de Persona Sin Ficha de la agenda y de Google Calendar/);
  const reread = rows => async (name, args) => { assert.equal(name, 'list_agenda'); assert.equal(args.includeCancelled, true); return { appointments: rows, truncated: false }; };
  const cancelled = { changed: true, cancelled: true, action: 'cancelar', agendaRef: 'cal:55', title: 'Persona Sin Ficha', day, time: '09:30', status: 'cancelada' };
  const ok = JSON.parse(await verifyWrite('cancel_agenda_event', {}, JSON.stringify(cancelled), reread([{ agendaRef: 'cal:55', status: 'cancelada' }])));
  assert.equal(operationPhase(ok), 'verified_success');
  const deleted = { changed: true, deleted: true, action: 'eliminar', agendaRef: 'cal:55', day, time: '09:30', status: 'eliminada' };
  assert.equal(JSON.parse(await verifyWrite('cancel_agenda_event', {}, JSON.stringify(deleted), reread([]))).verified, true);
  assert.equal(JSON.parse(await verifyWrite('cancel_agenda_event', {}, JSON.stringify(deleted), reread([{ agendaRef: 'cal:55', status: 'agendada' }]))).verificationFailed, true);
});

test('dayLoad: cuenta pacientes antes y después en la franja y avisa cruces', () => {
  const rows = [
    { key: 'a', start: '08:00', minutes: 30, status: 'agendada' }, { key: 'b', start: '09:00', minutes: 30, status: 'agendada' },
    { key: 'c', start: '10:15', minutes: 30, status: 'agendada' }, { key: 'd', start: '10:00', minutes: 30, status: 'cancelada' },
    { key: 'e', start: '11:30', minutes: 30, status: 'agendada' }, { key: 'f', start: '15:00', minutes: 30, status: 'agendada' },
  ];
  const load = dayLoad(rows, { time: '10:00', minutes: 30 });
  assert.deepEqual(load.sameDay, { before: 2, after: 2 });
  assert.deepEqual(load.inFranja, { before: 2, after: 1 });
  assert.equal(load.overlapping, 1);
  assert.equal(load.previousEndsAt, '09:30');
  assert.equal(load.nextStartsAt, '11:30');
  assert.match(load.summary, /mañana: 2 pacientes antes y 1 paciente después de las 10:00/);
  assert.match(load.summary, /se cruzan/);
  assert.equal(dayLoad(rows, { time: '10:00', minutes: 30, excludeKey: 'c' }).overlapping, 0);
});

test('mueve un evento de Google sin ficha a otra hora, relee y avisa la carga', async () => {
  const h = setup();
  const ask = await h.call({ agendaRef: 'cal:55', day, time: '09:30', action: 'cancelar', confirmed: false });
  assert.equal(ask.needsConfirmation, true);
  const out = await h.move({ agendaRef: 'cal:55', day, time: '09:30', newDay: day, newTime: '15:00', confirmed: true });
  assert.equal(out.moved, true);
  assert.equal(JSON.stringify(h.state.moves), JSON.stringify([['cal', 55, { title: 'Persona Sin Ficha', day, time: '15:00', minutes: 30 }]]));
  assert.equal(out.dayLoad.sameDay.before, 2);
  assert.equal(h.state.rows.find(r => r.id === 55).start, '15:00');
});

test('mueve una cita sin ficha de SpeakDent; sin el «sí» no mueve; con ficha pide move_app_appointment', async () => {
  const h = setup();
  const ask = await h.move({ agendaRef: 'app:8', day, time: '11:00', newDay: day, newTime: '16:00', confirmed: false });
  assert.equal(ask.needsConfirmation, true);
  assert.equal(h.state.moves.length, 0);
  const out = await h.move({ agendaRef: 'app:8', day, time: '11:00', newDay: day, newTime: '16:00', confirmed: true });
  assert.equal(out.moved, true);
  assert.equal(JSON.stringify(h.state.moves[0]), JSON.stringify(['app', 8, { day, time: '16:00', minutes: 30 }]));
  const withFicha = await h.move({ agendaRef: 'app:9', day, time: '12:00', newDay: day, newTime: '16:00', confirmed: true });
  assert.match(withFicha.error, /move_app_appointment/);
});

test('la carga se agrega al crear y mover con ficha, y a la disponibilidad', () => {
  const route = readFileSync(new URL('../app/mcp/route.ts', import.meta.url), 'utf8');
  assert.equal((route.match(/dayLoad: /g) ?? []).length >= 3 || (route.match(/dayLoad/g) ?? []).length >= 6, true);
  assert.match(describeLiveWrite('move_agenda_event', { title: 'Persona Sin Ficha', newDay: '2026-12-16', newTime: '15:00' }), /mover la cita de Persona Sin Ficha al miércoles, 16 de diciembre a las 15:00/);
});
