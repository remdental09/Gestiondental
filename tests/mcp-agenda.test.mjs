import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../app/mcp-agenda.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const row = (over) => ({ key: 'x', source: 'app', id: 1, patientId: 1, patientName: 'Juan Carlos Pérez', phone: '', day: '2026-12-10', start: '10:00', minutes: 30, reason: 'Control', boxId: 1, professional: 'Luis', professionalId: 1, professionalColor: null, status: 'agendada', google: false, needsPatient: false, ...over });
const agenda = [
  row({ id: 1, day: '2026-12-10', start: '10:00' }),
  row({ source: 'cal', id: 90, patientId: 2, patientName: 'María Soto', day: '2026-12-09', start: '15:30', reason: 'María Soto · Evaluación' }),
  row({ id: 3, patientId: 3, patientName: 'Pedro Rojas', day: '2026-12-11', start: '09:00', status: 'cancelada' }),
  row({ source: 'cal', id: 91, patientId: null, patientName: 'Sin paciente – asignar', day: '2026-12-12', start: '12:00', reason: '' }),
];
const calls = [];
const plain = value => JSON.parse(JSON.stringify(value));
let googleLive = null;
let schedules = [];
let agendaBlocks = [];
let boxes = [{ id: 1, enabled: true }];
const clockMinutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
const clockText = value => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
const imports = {
  '@/app/drive-oauth': {readLiveGoogleAgenda: async () => googleLive},
  '@/lib/calendar-two-way': {chileDayTime: iso => { const d=new Date(Date.parse(iso)-3*3600*1000); return { day:d.toISOString().slice(0,10), time:d.toISOString().slice(11,16) }; }},
  '@/app/agenda-box-db': {
    listSchedules: async () => schedules,
    listBlocks: async (owner, from, to) => agendaBlocks.filter(b => b.day >= from && b.day <= to),
    loadBoxAppointments: async (owner, from, to) => { calls.push([owner, from, to]); return agenda.filter(r => r.day >= from && r.day <= to); },
  },
  '@/app/box-db': { listBoxes: async () => boxes },
  '@/lib/agenda-box': { freeSlots: (items, boxId, day, busy, blocks, durationOverride) => {
    const weekday = new Date(day + 'T00:00:00Z').getUTCDay();
    return items.filter(s => s.boxId === boxId && s.weekdays.includes(weekday)
      && (!s.validFrom || day >= s.validFrom) && (!s.validTo || day <= s.validTo)).flatMap(s => {
      const duration = durationOverride ?? s.blockMinutes;
      const taken = [
        ...busy.filter(b => b.boxId === boxId).map(b => [clockMinutes(b.start), clockMinutes(b.start) + b.minutes]),
        ...blocks.filter(b => b.day === day && (b.boxId === null || b.boxId === boxId)).map(b => [clockMinutes(b.start), clockMinutes(b.end)]),
      ];
      const slots = [];
      for (let start = clockMinutes(s.start); start + duration <= clockMinutes(s.end); start += s.blockMinutes) {
        if (taken.some(([a, b]) => start < b && a < start + duration)) continue;
        slots.push({ boxId, start: clockText(start), minutes: duration, professional: s.professional, professionalId: s.professionalId ?? null });
      }
      return slots;
    });
  } },
  '@/lib/appointment-booking': { isFutureChileAppointment: (day, time) => day > '2026-12-09' || (day === '2026-12-09' && time > '09:15') },
  '@/app/patient-identity': { normalizePatientName: v => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() },
};
const exported = {};
runInNewContext(compiled, { exports: exported, require: name => { assert.ok(name in imports, name); return imports[name]; }, Intl, Date, Number, Math });

test('la agenda incluye las citas de Google Calendar, no solo las de la app', async () => {
  const result = await exported.listAgenda('owner', { from: '2026-12-09', to: '2026-12-15' });
  assert.deepEqual(plain(result.appointments.map(a => [a.source, a.patientName])), [['google', 'María Soto'], ['app', 'Juan Carlos Pérez'], ['google', 'Sin paciente – asignar']]);
  assert.equal(result.appointments[0].appointmentId, null);
  assert.equal(result.appointments[1].appointmentId, 1);
  assert.equal(result.appointments[0].movableOrCancellableByVoice, false);
  assert.equal(result.appointments[1].movableOrCancellableByVoice, true);
});

test('no muestra canceladas salvo que se pidan', async () => {
  assert.equal((await exported.listAgenda('owner', { from: '2026-12-09', to: '2026-12-15' })).count, 3);
  assert.equal((await exported.listAgenda('owner', { from: '2026-12-09', to: '2026-12-15', includeCancelled: true })).count, 4);
});

test('filtra por paciente o por texto del nombre y del motivo, sin tildes', async () => {
  const byId = await exported.listAgenda('owner', { from: '2026-12-09', to: '2026-12-15', patientId: 2 });
  assert.deepEqual(plain(byId.appointments.map(a => a.patientName)), ['María Soto']);
  const byText = await exported.listAgenda('owner', { from: '2026-12-09', to: '2026-12-15', query: 'perez' });
  assert.deepEqual(plain(byText.appointments.map(a => a.patientName)), ['Juan Carlos Pérez']);
  const byReason = await exported.listAgenda('owner', { from: '2026-12-09', to: '2026-12-15', query: 'evaluacion' });
  assert.equal(byReason.count, 1);
});

test('combina ficha y nombre para encontrar eventos de Google sin ficha vinculada', async () => {
  const result = await exported.listAgenda('owner', { from: '2026-12-09', to: '2026-12-15', patientId: 2, query: 'perez' });
  assert.deepEqual(plain(result.appointments.map(a => a.patientName)), ['María Soto', 'Juan Carlos Pérez']);
});

test('continúa después de la primera página sin perder las siguientes citas', async () => {
  const extra = Array.from({ length: 23 }, (_, i) => row({ id: 100 + i, patientId: 100 + i, patientName: `Paciente ${i}`, day: '2026-12-13', start: `${String(8 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}` }));
  agenda.push(...extra);
  try {
    const base = { from: '2026-12-09', to: '2026-12-15' };
    const first = await exported.listAgenda('owner', base);
    const second = await exported.listAgenda('owner', { ...base, offset: first.nextOffset });
    const third = await exported.listAgenda('owner', { ...base, offset: second.nextOffset });
    assert.equal(first.count, 26);
    assert.equal(first.appointments.length + second.appointments.length + third.appointments.length, 26);
    assert.equal(third.nextOffset, null);
    assert.equal(new Set([...first.appointments, ...second.appointments, ...third.appointments].map(a => `${a.source}:${a.appointmentId ?? a.patientName}`)).size, 26);
  } finally { agenda.splice(-extra.length); }
  assert.ok((await exported.listAgenda('owner', { offset: -1 })).error);
});

test('sin cita encontrada pide revisar un rango más amplio antes de negarla', async () => {
  const none = await exported.listAgenda('owner', { from: '2026-12-09', to: '2026-12-15', query: 'inexistente' });
  assert.equal(none.count, 0);
  assert.match(none.note, /Antes de decir que no existe/);
});

test('valida fechas, permite rangos de varias semanas y limita a 366 días', async () => {
  assert.ok((await exported.listAgenda('owner', { from: 'mañana' })).error);
  assert.ok((await exported.listAgenda('owner', { from: '2026-12-09', to: '2026-12-01' })).error);
  assert.match((await exported.listAgenda('owner', { from: '2026-12-01', to: '2027-12-02' })).error, /366 días/);
  const defaults = await exported.listAgenda('owner', { from: '2026-12-09' });
  assert.equal(defaults.to, '2026-12-15');
});

test('list_agenda recorre internamente un rango de 90 días y encuentra citas de marzo', async () => {
  const future = row({ id: 501, patientId: 501, patientName: 'Paciente Futuro', day: '2027-03-15', start: '10:00' });
  agenda.push(future);
  calls.splice(0);
  try {
    const result = await exported.listAgenda('owner', { from: '2027-01-01', to: '2027-03-31' });
    assert.equal(result.count, 1);
    assert.equal(result.appointments[0].patientName, 'Paciente Futuro');
    assert.deepEqual(calls, [
      ['owner', '2027-01-01', '2027-01-31'],
      ['owner', '2027-02-01', '2027-03-03'],
      ['owner', '2027-03-04', '2027-03-31'],
    ]);
  } finally { agenda.splice(agenda.indexOf(future), 1); calls.splice(0); }
});

test('busca cupos en un rango de varias fechas, bloquea citas de app y Google y no devuelve horas pasadas', async () => {
  schedules = [{ id: 1, boxId: 1, professional: 'Luis', professionalId: 1, weekdays: [1, 2], start: '09:00', end: '10:30', validFrom: '2027-01-01', validTo: null, blockMinutes: 30 }];
  const monday = row({ id: 601, day: '2027-01-04', start: '09:00', boxId: 1 });
  const google = row({ source: 'cal', id: 602, patientId: null, patientName: 'Google meeting', day: '2027-01-05', start: '09:30', minutes: 30, boxId: null, professional: '', professionalId: null });
  agenda.push(monday, google);
  try {
    const result = await exported.searchAgendaAvailability('owner', { from: '2027-01-04', to: '2027-01-05' }, '2026-12-09');
    assert.deepEqual(plain(result.slots.map(s => [s.day, s.start])), [
      ['2027-01-04', '09:30'], ['2027-01-04', '10:00'], ['2027-01-05', '09:00'], ['2027-01-05', '10:00'],
    ]);
    assert.equal(result.sources.googleCheck, 'imported_only');
    assert.equal(result.sources.googleOnly, 1);
  } finally { agenda.splice(agenda.indexOf(monday), 1); agenda.splice(agenda.indexOf(google), 1); schedules = []; }
});

test('search_agenda_availability excluye días pasados y horas que ya pasaron hoy', async () => {
  assert.ok((await exported.searchAgendaAvailability('owner', { from: '2026-12-08', to: '2026-12-08' }, '2026-12-09')).error);
  schedules = [{ id: 1, boxId: 1, professional: 'Luis', professionalId: 1, weekdays: [3], start: '09:00', end: '10:00', validFrom: null, validTo: null, blockMinutes: 30 }];
  try {
    const result = await exported.searchAgendaAvailability('owner', { from: '2026-12-09', to: '2026-12-09' }, '2026-12-09');
    assert.deepEqual(plain(result.slots.map(s => s.start)), ['09:30']);
  } finally { schedules = []; }
});

test('la voz tiene lectura de agenda y de disponibilidad por rango, y sabe que debe buscar antes de negar una cita', () => {
  assert.match(readFileSync(new URL('../lib/live-clinical.ts', import.meta.url), 'utf8'), /"list_agenda"/);
  assert.match(readFileSync(new URL('../lib/live-clinical.ts', import.meta.url), 'utf8'), /"search_agenda_availability"/);
  const route = readFileSync(new URL('../app/mcp/route.ts', import.meta.url), 'utf8');
  assert.match(route, /agendaAvailabilityTool/);
  assert.match(route, /name === "search_agenda_availability"/);
  const session = readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8');
  assert.match(session, /No digas que una cita no existe sin revisar el rango relevante completo/);
});

test("consulta las dos fuentes, no duplica una copia y conserva otra cita del mismo paciente", async () => {
  const event = (eventId, title, hour) => ({calendarKey:"g:account:calendar",eventId,title,start:"2026-12-10T"+hour+":00-03:00",end:"2026-12-10T"+hour+":30-03:00"});
  googleLive = [event("twin","Juan Pérez · Control","10"), event("other","Juan Pérez · Control","11"), event("only","Matías Soto","12")];
  try {
    const result = await exported.listAgenda("owner",{from:"2026-12-10",to:"2026-12-10"});
    assert.equal(result.sources.googleCheck,"live_enabled_calendars");
    assert.equal(result.sources.speakDent,1);
    assert.equal(result.sources.googleOnly,2);
    assert.deepEqual(plain(result.appointments.map(a=>a.time)),["10:00","11:00","12:00"]);
    assert.equal(result.appointments[0].appointmentId,1);
  } finally { googleLive=null; }
});
test("si no hay lectura directa, declara la cobertura importada", async () => {
  const result = await exported.listAgenda("owner",{from:"2026-12-09",to:"2026-12-15"});
  assert.equal(result.sources.googleCheck,"imported_only");
});
test("respeta el cache vigente en eventos de otras procedencias y omite copias Google obsoletas", () => {
  const base = [row({source:"cal",id:100,googleCalendarKey:"g:account:calendar",googleEventKey:"stale"}),row({source:"cal",id:101,googleCalendarKey:"ics:test",googleEventKey:"on"})];
  assert.deepEqual(plain(exported.combineLiveAgenda(base, [], "2026-12-09","2026-12-15").map(a=>a.id)),[101]);
});
