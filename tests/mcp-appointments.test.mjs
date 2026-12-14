import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as livePatientIntake from '../lib/live-patient-intake.ts';

const source = readFileSync(new URL('../app/mcp/route.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const columns = Object.fromEntries(['id', 'name', 'ownerId', 'rut', 'birthDate'].map(key => [key, key]));
const patient = { id: 17, name: 'Persona Ficticia de Prueba', ownerId: 'owner-a', rut: '', birthDate: '' };
const when = { day: '2099-04-02', time: '11:00', minutes: 30 };

function setup({ busy = [], blocks = [], calendarStatus = 'ok', refresh = [], googleSync = 'ok' } = {}) {
  const writes = [];
  const cancellations = [];
  const db = { select: fields => ({ from: () => ({ where: conditions => ({ limit: async () => {
    if (conditions.some(({ column, value }) => patient[column] !== value)) return [];
    return [Object.fromEntries(Object.entries(fields).map(([key, column]) => [key, patient[column]]))];
  } }) }) }) };
  const calendarDb = { prepare: sql => ({ bind: (...values) => ({
    first: async () => {
      if (sql.startsWith('INSERT')) { writes.push(values); return { id: 41 }; }
      if (sql.startsWith('SELECT status FROM appointment_attendance')) return { status: 'cancelada' };
      return { id: 41, patient_id: 17, day: when.day, time: when.time, minutes: when.minutes, reason: 'Control', status: 'agendada' };
    },
  }) }) };
  const imports = {
    'drizzle-orm': { and: (...values) => values.flat(), eq: (column, value) => ({ column, value }) },
    '@/app/mcp-chart-read': { readDentalChart() {} },
    '@/app/mcp-evolutions': { evolutionReadTools: [], listPatientEvolutions() {}, getEvolution() {} },
    '@/app/mcp-agenda': { agendaReadTool: { name: 'list_agenda' }, listAgenda() {} },
    '@/app/mcp-agenda-cancel': { agendaCancelTool: { name: 'cancel_agenda_event', annotations: { readOnlyHint: false } }, agendaMoveTool: { name: 'move_agenda_event', annotations: { readOnlyHint: false } }, cancelAgendaEvent() {}, moveAgendaEvent() {} },
    '@/lib/day-load': { dayLoad: () => ({ summary: 'carga' }) },
    '@/lib/patient-fuzzy': { fuzzyPatientMatches: () => ({ matches: [], partial: [] }) },
    '@/app/mcp-periodontal': { periodontalExamTool: { name: 'save_periodontal_exam' }, savePeriodontalExam() {} },
    '@/app/mcp-tooth-status': { persistMcpToothStatus() {} },
    '@/lib/tooth-status': { ALL_TOOTH_STATUSES: [] },
    '@/app/mcp-tooth-surface': { persistMcpToothSurface() {} },
    '@/app/clinical-import': { ClinicalImportError: class extends Error {} },
    '@/app/drive-backup': {},
    '@/app/sync-odontogram': {},
    '@/app/patient-identity': { storedNameMatchScore: () => 1, bestStoredNameMatches: (_name, candidates) => candidates },
    '@/db': { getDb: () => db },
    '@/db/schema': { patients: columns, evolutions: {}, calendarEvents: {} },
    '@/app/agenda-box-db': { listBlocks: async () => blocks, loadBoxAppointments: async () => busy, validateAppointmentBooking: async () => null, setBoxStatus: async () => true, updateBoxAppointment: async () => ({ ok: true }) },
    '@/app/box-db': { db: () => calendarDb },
    '@/app/calendar-two-way': { ensureTwoWay: async () => {} },
    '@/app/drive-oauth': { syncAppEventsFromGoogle: async () => refresh, pushAppointmentToGoogle: async () => calendarStatus, appointmentGoogleSyncState: async () => googleSync, cancelLinkedAppointmentInGoogle: async (owner, id) => { cancellations.push([owner, id]); return googleSync; } },
    '@/lib/appointment-booking': { isFutureChileAppointment: () => true },
    '@/lib/agenda-box': { blocksOn: items => items },
    '@/lib/rich-text': { cleanStoredNoteBody: body => body },
    '@/lib/live-patient-intake': livePatientIntake,
    '@/lib/image-tree': { radiographLeaf: () => 'Sin tipo', cutLeaf: () => 'Sin vista' },
  };
  const exported = {};
  runInNewContext(compiled, { exports: exported, require: name => { assert.ok(name in imports, name); return imports[name]; }, Request, Response, URL, TextEncoder, crypto, Intl, Date });
  return {
    writes, cancellations,
    async call(name, args, owner = 'owner-a') {
      const response = await exported.POST(new Request('https://example.test/mcp', { method: 'POST', headers: { 'content-type': 'application/json', 'oai-authenticated-user-id': owner }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }));
      return (await response.json()).result.structuredContent;
    },
  };
}

test('informa cita y bloqueo que cruzan el tramo solicitado', async () => {
  const h = setup({ busy: [{ start: '10:45', minutes: 30, source: 'app', status: 'agendada', boxId: null }], blocks: [{ start: '11:15', end: '11:30', boxId: null }] });
  const result = await h.call('get_appointment_availability', when);
  assert.equal(result.available, false);
  assert.equal(result.conflicts, 1);
  assert.equal(result.blocked, 1);
});

test('cancela la cita identificada, pide borrar su evento enlazado y comunica si Google queda pendiente', async () => {
  const h = setup({ googleSync: 'pending' });
  const result = await h.call('cancel_app_appointment', { appointmentId: 41, patientId: 17, fullName: patient.name, confirmed: true });
  assert.equal(result.cancelled, true);
  assert.equal(result.googleSync, 'pending');
  assert.deepEqual(h.cancellations, [['owner-a', 41]]);
});

test('mover informa el estado confirmado de Google tras releer la cita', async () => {
  const h = setup({ googleSync: 'ok' });
  const result = await h.call('move_app_appointment', { appointmentId: 41, patientId: 17, fullName: patient.name, day: when.day, time: when.time, confirmed: true });
  assert.equal(result.changed, true);
  assert.equal(result.googleSync, 'ok');
});

test('crea una cita futura confirmada, relee D1 y comunica el estado de Google', async () => {
  const h = setup({ calendarStatus: 'sin-conexion' });
  const args = { ...when, patientId: 17, fullName: patient.name, reason: 'Control', confirmed: true };
  const result = await h.call('create_appointment', args);
  assert.equal(result.created, true);
  assert.equal(result.appointment.id, 41);
  assert.equal(result.syncedToGoogle, false);
  assert.equal(result.calendar, 'sin-conexion');
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0][0], 'owner-a');
  assert.equal(h.writes[0][1], 17);
});

test('no crea sin confirmación ni si el horario está ocupado', async () => {
  const h = setup({ busy: [{ start: '11:00', minutes: 30, source: 'cal', status: 'agendada', boxId: null }] });
  const args = { ...when, patientId: 17, fullName: patient.name, reason: 'Control', confirmed: true };
  assert.equal((await h.call('create_appointment', { ...args, confirmed: false })).needsConfirmation, true);
  assert.equal((await h.call('create_appointment', args)).created, false);
  assert.equal(h.writes.length, 0);
});

test('rechaza la creación si Google informa error o lectura parcial sin lanzar excepción', async () => {
  const args = { ...when, patientId: 17, fullName: patient.name, reason: 'Control', confirmed: true };
  for (const detail of ['token vencido', 'lectura parcial; sigue en la próxima pasada']) {
    const h = setup({ refresh: [{ ok: detail.startsWith('lectura'), detail }] });
    const result = await h.call('create_appointment', args);
    assert.equal(result.created, false);
    assert.equal(result.availability.calendarRefresh, 'failed');
    assert.equal(h.writes.length, 0);
  }
});
