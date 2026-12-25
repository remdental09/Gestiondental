import { isFdiTooth } from '../lib/tooth-numbering.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as livePatientIntake from '../lib/live-patient-intake.ts';
import * as pickModule from '../lib/agenda-voice-pick.ts';
import { agendaBlockWriteGuard, isAppointmentMinutes } from '../lib/agenda-box.ts';

const source = readFileSync(new URL('../app/mcp/route.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const columns = Object.fromEntries(['id', 'name', 'ownerId', 'rut', 'birthDate'].map(key => [key, key]));
const patient = { id: 17, name: 'Persona Ficticia de Prueba', ownerId: 'owner-a', rut: '', birthDate: '' };
const when = { day: '2099-04-02', time: '11:00', minutes: 30 };

function setup({ busy = [], blocks = [], calendarStatus = 'ok', refresh = [], googleSync = 'ok', sameName = [] } = {}) {
  const writes = [];
  const sqls = [];
  const cancellations = [];
  let agendaReads = 0, refreshCalls = 0, pushCalls = 0;
  const queued = [];
  const db = { select: fields => ({ from: () => ({ where: conditions => ({ limit: async () => {
    if (conditions.some(({ column, value }) => patient[column] !== value)) return [];
    return [Object.fromEntries(Object.entries(fields).map(([key, column]) => [key, patient[column]]))];
  } }) }) }) };
  const calendarDb = { prepare: sql => ({ bind: (...values) => ({
    all: async () => ({ results: sql.includes('FROM patients') ? sameName : [] }),
    first: async () => {
      if (sql.startsWith('INSERT INTO patients')) { writes.push(['patient', ...values]); return { id: 99 }; }
      if (sql.startsWith('INSERT')) { writes.push(values); sqls.push(sql); return { id: 41 }; }
      if (sql.startsWith('SELECT status FROM appointment_attendance')) return { status: 'cancelada' };
      return { id: 41, patient_id: 17, day: when.day, time: when.time, minutes: when.minutes, reason: 'Control', status: 'agendada', box_id: 1, professional_id: null };
    },
  }) }) };
  const imports = {
    'drizzle-orm': { and: (...values) => values.flat(), eq: (column, value) => ({ column, value }) },
    '@/app/mcp-chart-read': { readDentalChart() {} },
    '@/app/mcp-evolutions': { evolutionReadTools: [], listPatientEvolutions() {}, getEvolution() {} },
    '@/app/mcp-budget-treatments': { budgetTreatmentsTool: { name: 'list_budget_treatments', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } }, listBudgetTreatments() {} },
    '@/app/mcp-agenda': { agendaConfirmationsTool: { name: 'agenda_confirmations', annotations: { readOnlyHint: true } }, listAgendaConfirmations() {}, agendaReadTool: { name: 'list_agenda' }, listAgenda() {} },
    '@/app/mcp-agenda-status': { agendaStatusTool: { name: 'set_appointment_status', annotations: { readOnlyHint: false } }, setAppointmentStatus() {} },
    '@/app/mcp-agenda-cancel': { agendaCancelTool: { name: 'cancel_agenda_event', annotations: { readOnlyHint: false } }, agendaMoveTool: { name: 'move_agenda_event', annotations: { readOnlyHint: false } }, cancelAgendaEvent() {}, moveAgendaEvent() {} },
    '@/lib/day-load': { dayLoad: () => ({ summary: 'carga' }) },
    '@/lib/patient-fuzzy': { fuzzyPatientMatches: () => ({ matches: [], partial: [] }) },
    '@/lib/android-patient-choice': {},
    '@/app/mcp-periodontal': { periodontalExamTool: { name: 'save_periodontal_exam' }, savePeriodontalExam() {} },
    '@/app/mcp-tooth-status': { persistMcpToothStatus() {} },
    '@/lib/tooth-numbering': { isFdiTooth },
    '@/lib/tooth-status': { ALL_TOOTH_STATUSES: [] },
    '@/app/mcp-tooth-surface': { persistMcpToothSurface() {} },
    '@/app/clinical-import': { ClinicalImportError: class extends Error {} },
    '@/app/drive-backup': {},
    '@/app/sync-odontogram': {},
    '@/app/patient-identity': { storedNameMatchScore: () => 1, bestStoredNameMatches: (_name, candidates) => candidates },
    '@/db': { getDb: () => db },
    '@/db/schema': { patients: columns, evolutions: {}, calendarEvents: {} },
    '@/app/agenda-box-db': { listBlocks: async () => blocks, loadBoxAppointments: async () => { agendaReads++; return busy; }, validateAppointmentBooking: async () => null, setBoxStatus: async () => true, updateBoxAppointment: async () => ({ ok: true }) },
    '@/app/box-db': { db: () => calendarDb, listBoxes: async () => [{ id: 1, name: 'Box 1', enabled: true }, { id: 2, name: 'Box 2', enabled: true }] },
    '@/app/professionals-db': { database: async () => ({ prepare: () => ({ bind: () => ({ all: async () => ({ results: [{ id: 5, name: 'Profesional Ficticia Uno' }, { id: 6, name: 'Profesional Ficticio Dos' }] }) }) }) }) },
    '@/lib/agenda-voice-pick': pickModule,
    '@/app/calendar-two-way': { ensureTwoWay: async () => {} },
    '@/app/drive-oauth': { syncAppEventsFromGoogle: async () => { refreshCalls++; return refresh; }, pushAppointmentToGoogle: async () => { pushCalls++; return calendarStatus; }, queueAppointmentForGoogle: async (owner,id) => { queued.push([owner,id]); return "pending"; }, appointmentGoogleSyncState: async () => googleSync, cancelLinkedAppointmentInGoogle: async (owner, id) => { cancellations.push([owner, id]); return googleSync; } },
    '@/lib/appointment-booking': { isFutureChileAppointment: () => true },
    '@/lib/agenda-box': { blocksOn: items => items, isAppointmentMinutes, agendaBlockWriteGuard },
    '@/lib/rich-text': { cleanStoredNoteBody: body => body },
    '@/lib/live-patient-intake': livePatientIntake,
    '@/lib/image-tree': { radiographLeaf: () => 'Sin tipo', cutLeaf: () => 'Sin vista' },
    '@/lib/report-reading': { isMedicalKind: () => false, MEDICAL_KINDS_SQL: "('examen')", MEDICAL_LABEL: {} },
  };
  const exported = {};
  runInNewContext(compiled, { exports: exported, require: name => { assert.ok(name in imports, name); return imports[name]; }, Request, Response, URL, TextEncoder, crypto, Intl, Date });
  return {
    writes, cancellations, sqls, queued, get agendaReads() { return agendaReads; }, get refreshCalls() { return refreshCalls; }, get pushCalls() { return pushCalls; },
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

test('un cruce es aviso, no veto: pide el sí y con acceptOverlap agenda el sobrecupo', async () => {
  const h = setup({ busy: [{ start: '11:00', minutes: 30, source: 'cal', status: 'agendada', boxId: null }] });
  const args = { ...when, patientId: 17, fullName: patient.name, reason: 'Control', confirmed: true };
  assert.equal((await h.call('create_appointment', { ...args, confirmed: false })).needsConfirmation, true);
  const warned = await h.call('create_appointment', args);
  assert.equal(warned.created, false);
  assert.equal(warned.needsOverlapConfirmation, true);
  assert.match(warned.message, /se cruza con otra cita/);
  assert.equal(h.writes.length, 0);
  const booked = await h.call('create_appointment', { ...args, acceptOverlap: true });
  assert.equal(booked.created, true);
  assert.equal(booked.overbooked, true);
  assert.equal(h.writes.length, 1);
  // El sobrecupo sigue siendo atómico, pero solo frena un cruce del mismo paciente.
  assert.match(h.sqls[0], /NOT EXISTS .*a\.patient_id = \?/);
  assert.equal(h.writes[0][12], 17);
  assert.match(h.sqls[0], /NOT EXISTS \(SELECT 1 FROM agenda_blocks/);
});

test('si Google no se pudo comprobar avisa y agenda solo con el sí', async () => {
  const args = { ...when, patientId: 17, fullName: patient.name, reason: 'Control', confirmed: true };
  for (const detail of ['token vencido', 'lectura parcial; sigue en la próxima pasada']) {
    const h = setup({ refresh: [{ ok: detail.startsWith('lectura'), detail }] });
    const result = await h.call('create_appointment', args);
    assert.equal(result.created, false);
    assert.equal(result.needsOverlapConfirmation, true);
    assert.match(result.message, /Google Calendar/);
    assert.equal(h.writes.length, 0);
    assert.equal((await h.call('create_appointment', { ...args, acceptOverlap: true })).created, true);
  }
});

test('agenda a un paciente sin ficha: crea una ficha mínima con nombre y teléfono', async () => {
  const h = setup();
  const result = await h.call('create_appointment', { ...when, newPatient: true, fullName: 'Persona Nueva Ficticia', phone: '+56 9 0000 0000', reason: 'Evaluación', confirmed: true });
  assert.equal(result.created, true);
  assert.equal(result.newPatientCreated, true);
  assert.equal(result.patientId, 99);
  assert.deepEqual(h.writes[0].slice(0, 4), ['patient', 'owner-a', 'Persona Nueva Ficticia', '+56 9 0000 0000']);
  assert.equal(h.writes[1][1], 99);
  assert.match(result.pending, /Editar datos/);
});

test('sin ficha pero con el mismo nombre que una existente, pregunta antes de crear otra', async () => {
  const h = setup({ sameName: [{ id: 17, name: 'Persona Ficticia de Prueba' }] });
  const args = { ...when, newPatient: true, fullName: 'persona ficticia de prueba', reason: 'Control', confirmed: true };
  const asked = await h.call('create_appointment', args);
  assert.equal(asked.created, false);
  assert.deepEqual(asked.existingPatients, [{ patientId: 17, name: 'Persona Ficticia de Prueba' }]);
  assert.equal(h.writes.length, 0);
  assert.equal((await h.call('create_appointment', { ...args, differentPerson: true })).created, true);
});

test('sin ficha ni newPatient explica qué falta en vez de fallar mudo', async () => {
  const h = setup();
  const result = await h.call('create_appointment', { ...when, fullName: 'Alguien', reason: 'Control', confirmed: true });
  assert.equal(result.created, false);
  assert.match(result.error, /newPatient=true/);
});

test('mover a una hora cruzada avisa y con el sí lo deja como sobrecupo', async () => {
  const h = setup({ busy: [{ start: '12:00', minutes: 30, source: 'app', status: 'agendada', boxId: null }] });
  const args = { appointmentId: 41, patientId: 17, fullName: patient.name, day: when.day, time: '12:00', confirmed: true };
  const warned = await h.call('move_app_appointment', args);
  assert.equal(warned.changed, false);
  assert.equal(warned.needsOverlapConfirmation, true);
  assert.equal((await h.call('move_app_appointment', { ...args, acceptOverlap: true })).changed, true);
});

test('mover más tarde dentro de su propia hora no cuenta como cruce consigo misma', async () => {
  const h = setup({ busy: [{ start: '11:00', minutes: 30, source: 'app', status: 'agendada', boxId: null }] });
  const result = await h.call('move_app_appointment', { appointmentId: 41, patientId: 17, fullName: patient.name, day: when.day, time: '11:15', confirmed: true });
  assert.equal(result.changed, true);
});

test('agenda en el box y con el profesional dichos; si no calzan, devuelve las opciones', async () => {
  const h = setup();
  const args = { ...when, patientId: 17, fullName: patient.name, reason: 'Control', confirmed: true };
  const result = await h.call('create_appointment', { ...args, box: 'box dos', professional: 'doctora Uno' });
  assert.equal(result.created, true);
  assert.equal(result.box, 'Box 2');
  assert.equal(result.professional, 'Profesional Ficticia Uno');
  assert.deepEqual(h.writes[0].slice(7, 10), [2, 'Profesional Ficticia Uno', 5]);
  const unknown = await h.call('create_appointment', { ...args, box: 'box nueve' });
  assert.equal(unknown.created, false);
  assert.deepEqual(unknown.options, ['Box 1', 'Box 2']);
});

test("crear cita solo carga una vez la agenda para disponibilidad y carga orientativa, conserva relectura", async () => {
  const h = setup();
  const result = await h.call("create_appointment", {...when,patientId:17,fullName:patient.name,reason:"Control",box:"Box 1",confirmed:true});
  assert.equal(result.created,true);
  assert.equal(h.agendaReads,1);
  assert.equal(h.writes.length,1);
});

test("Niza agenda directo, verifica D1 y deja Google en cola sin esperar la red", async () => {
 const h=setup({refresh:[{ok:false,detail:"Google caído"}]});
 const result=await h.call("create_appointment",{...when,patientId:17,fullName:patient.name,reason:"Control",box:"Box 1",confirmed:true,deferGoogleSync:true});
 assert.equal(result.created,true);assert.equal(result.verified,true);assert.equal(result.verifiedBy,"booking_readback");
 assert.equal(result.calendar,"pending");assert.equal(result.googleCheck,"imported_only");assert.equal(result.syncedToGoogle,false);
 assert.equal(h.refreshCalls,0);assert.equal(h.pushCalls,0);assert.equal(h.agendaReads,1);assert.deepEqual(h.queued,[["owner-a",41]]);
});
test("la ruta rápida conserva el aviso de cruce local y no encola si no guardó",async()=>{
 const h=setup({busy:[{start:"11:00",minutes:30,source:"cal",status:"agendada",boxId:null}]});
 const result=await h.call("create_appointment",{...when,patientId:17,fullName:patient.name,reason:"Control",box:"Box 1",confirmed:true,deferGoogleSync:true});
 assert.equal(result.needsOverlapConfirmation,true);assert.equal(h.writes.length,0);assert.equal(h.queued.length,0);assert.equal(h.refreshCalls,0);
});
