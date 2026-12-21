import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { isAppointmentMinutes } from '../lib/agenda-box.ts';
import * as liveCache from '../lib/google-live-cache.ts';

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
const noSignals = () => ({ confirmed: {}, byMail: {}, byWhatsApp: {}, sent: {}, priorities: [], unavailable: [] });
let signals = noSignals();
const clockMinutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
const clockText = value => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
const imports = {
  '@/app/drive-oauth': {readLiveGoogleAgenda: async () => googleLive},
  '@/lib/google-live-cache': liveCache,
  '@/lib/calendar-two-way': {chileDayTime: iso => { const d=new Date(Date.parse(iso)-3*3600*1000); return { day:d.toISOString().slice(0,10), time:d.toISOString().slice(11,16) }; }},
  '@/app/agenda-box-db': {
    listSchedules: async () => schedules,
    listBlocks: async (owner, from, to) => agendaBlocks.filter(b => b.day >= from && b.day <= to),
    loadBoxAppointments: async (owner, from, to) => { calls.push([owner, from, to]); return agenda.filter(r => r.day >= from && r.day <= to); },
  },
  '@/app/box-db': { listBoxes: async () => boxes },
  '@/app/professionals-db': { principalProfessionalName: async () => 'Luis' },
  '@/app/agenda-signals': { loadAgendaSignals: async () => signals },
  '@/lib/agenda-ref': { agendaRefOf: row => row.source === 'app' ? `app:${row.id}` : `cal:${row.id}` },
  '@/lib/agenda-box': { isAppointmentMinutes, freeSlots: (items, boxId, day, busy, blocks, durationOverride) => {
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

test('sin horarios base, la búsqueda de cupos no declara cerrada la agenda de 2027', async () => {
  const result = await exported.searchAgendaAvailability('owner', { from: '2027-01-04', to: '2027-01-04' }, '2026-12-17');
  assert.equal(result.count, 0);
  assert.equal(result.scheduleStatus, 'not_configured');
  assert.match(result.note, /create_appointment/);
  assert.match(result.note, /no impide agendar/);
});

test('distingue horario vencido al cambiar de año de una agenda sin cupos', async () => {
  schedules = [{ id: 1, boxId: 1, professional: 'Luis', professionalId: 1, weekdays: [1], start: '09:00', end: '10:00', validFrom: '2026-01-01', validTo: '2026-12-31', blockMinutes: 30 }];
  try {
    const result = await exported.searchAgendaAvailability('owner', { from: '2027-01-04', to: '2027-01-04' }, '2026-12-17');
    assert.equal(result.count, 0);
    assert.equal(result.scheduleStatus, 'not_applicable');
    assert.match(result.note, /create_appointment/);
    schedules[0].validTo = null;
    const current = await exported.searchAgendaAvailability('owner', { from: '2027-01-04', to: '2027-01-04' }, '2026-12-17');
    assert.equal(current.scheduleStatus, 'configured');
    assert.equal(current.count, 2);
  } finally { schedules = []; }
});

test('Niza distingue búsqueda de cupos de reserva exacta cuando falta horario base', () => {
  const instructions = readFileSync(new URL('../lib/niza-instructions.ts', import.meta.url), 'utf8');
  assert.match(instructions, /scheduleStatus=not_configured o not_applicable/);
  assert.match(instructions, /procede directamente por create_appointment/);
  assert.match(instructions, /No inventes jornadas ni prolongues horarios vencidos/);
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
  const session = (readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8') + readFileSync(new URL('../lib/niza-instructions.ts', import.meta.url), 'utf8'));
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

test('Niza ve la confirmación por correo, el correo sin respuesta y las prioritarias como la agenda semanal', async () => {
  const day = '2026-12-10';
  const extra = [
    // Cita de la ficha enlazada a Google: el paciente confirmó por correo en el evento de Google (id positivo).
    row({ id: 700, patientId: 700, patientName: 'Paciente Confirma', day, start: '18:00', reason: 'Control', calendarEventId: 9700 }),
    // Cita de la ficha: correo enviado, sin respuesta.
    row({ id: 701, patientId: 701, patientName: 'Paciente Espera', day, start: '16:00' }),
    // Evento de Google sin cita en la app, confirmado a mano.
    row({ source: 'cal', id: 9702, patientId: 702, patientName: 'Paciente Google', day, start: '17:00' }),
    // Avisó que no viene.
    row({ id: 703, patientId: 703, patientName: 'Paciente No Viene', day, start: '19:00', declined: true }),
    // Ya en box: la confirmación no aplica.
    row({ id: 704, patientId: 704, patientName: 'Paciente En Box', day, start: '09:00', status: 'ingresada' }),
    // Estado del ciclo «Confirmada por WhatsApp».
    row({ id: 705, patientId: 705, patientName: 'Paciente Whatsapp', day, start: '20:00', status: 'confirmada_whatsapp' }),
  ];
  agenda.push(...extra);
  signals = {
    confirmed: { 9700: '2026-12-09T22:00:00Z', 9702: '2026-12-09T12:00:00Z' },
    sent: { [-701]: '2026-12-08T15:00:00Z', [-700]: '2026-12-08T15:00:00Z' },
    unavailable: [], byMail: { 9700: '2026-12-09T22:00:00Z' }, byWhatsApp: {},
    priorities: [{ eventId: -700, eventIds: [-700, 9700], day, time: '18:00', who: 'Paciente Confirma', patientId: 700, reason: 'Control', note: 'Llevar provisorio', remindDays: 2, repeatEvery: 0, readyAt: null }],
  };
  try {
    const all = await exported.listAgenda('owner', { from: day, to: day });
    const by = Object.fromEntries(all.appointments.map(a => [a.patientName, a]));
    assert.equal(by['Paciente Confirma'].confirmation, 'confirmada');
    assert.equal(by['Paciente Confirma'].confirmedAt, '2026-12-09T22:00:00Z');
    assert.equal(by['Paciente Confirma'].confirmedVia, 'correo');
    assert.equal(by['Paciente Confirma'].mailSentAt, '2026-12-08T15:00:00Z');
    assert.equal(by['Paciente Google'].confirmedVia, 'a_mano');
    assert.equal(by['Paciente Whatsapp'].confirmedVia, 'whatsapp');
    assert.equal(by['Paciente Espera'].confirmedVia, undefined);
    assert.deepEqual(plain(by['Paciente Confirma'].priority), { ready: false, note: 'Llevar provisorio' });
    assert.equal(by['Paciente Espera'].confirmation, 'correo_sin_respuesta');
    assert.equal(by['Paciente Google'].confirmation, 'confirmada');
    assert.equal(by['Paciente No Viene'].confirmation, 'no_asistira');
    assert.equal(by['Paciente En Box'].confirmation, 'no_aplica');
    assert.equal(by['Paciente Whatsapp'].confirmation, 'confirmada');
    assert.equal(by['Juan Carlos Pérez'].confirmation, 'sin_confirmar');
    assert.equal(by['Juan Carlos Pérez'].priority, undefined);
    assert.deepEqual(plain(all.summary), { confirmed: 3, pending: 2, mailWithoutReply: 1, declined: 1, priority: 1, priorityNotReady: 1 });

    const confirmed = await exported.listAgenda('owner', { from: day, to: day, confirmation: 'confirmadas' });
    assert.deepEqual(plain(confirmed.appointments.map(a => a.patientName)), ['Paciente Google', 'Paciente Confirma', 'Paciente Whatsapp']);
    const pending = await exported.listAgenda('owner', { from: day, to: day, confirmation: 'por_confirmar' });
    assert.deepEqual(plain(pending.appointments.map(a => a.patientName)), ['Juan Carlos Pérez', 'Paciente Espera']);
    const declined = await exported.listAgenda('owner', { from: day, to: day, confirmation: 'no_asistiran' });
    assert.deepEqual(plain(declined.appointments.map(a => a.patientName)), ['Paciente No Viene']);
    const stars = await exported.listAgenda('owner', { from: day, to: day, priorityOnly: true });
    assert.deepEqual(plain(stars.appointments.map(a => a.patientName)), ['Paciente Confirma']);
    const byName = await exported.listAgenda('owner', { from: '2026-12-07', to: '2026-12-13', query: 'confirma' });
    assert.equal(byName.appointments[0].confirmation, 'confirmada');
    assert.ok((await exported.listAgenda('owner', { confirmation: 'quizas' })).error);
  } finally { agenda.splice(-extra.length); signals = noSignals(); }
});

test('una página con muchos datos se acorta bajo el límite de la voz sin perder citas', async () => {
  const long = 'x'.repeat(170);
  const extra = Array.from({ length: 12 }, (_, i) => row({ id: 800 + i, patientId: 800 + i, patientName: `Paciente Largo ${i} ${long}`, reason: long, day: '2026-12-14', start: `${String(8 + i).padStart(2, '0')}:00`, professional: long }));
  agenda.push(...extra);
  signals = { ...noSignals(), sent: Object.fromEntries(extra.map(r => [-r.id, '2026-12-08T15:00:00Z'])), priorities: extra.map(r => ({ eventId: -r.id, eventIds: [-r.id], note: long, readyAt: null })) };
  try {
    const seen = [];
    let offset = 0, pages = 0;
    do {
      const page = await exported.listAgenda('owner', { from: '2026-12-14', to: '2026-12-14', offset });
      assert.ok(JSON.stringify(page).length <= 6000, 'cabe en el transporte de la voz');
      seen.push(...page.appointments.map(a => a.appointmentId));
      offset = page.nextOffset; pages++;
    } while (offset !== null && pages < 20);
    assert.equal(new Set(seen).size, 12);
  } finally { agenda.splice(-extra.length); signals = noSignals(); }
});

test('una cita de Google movida en vivo no hereda la confirmación de la hora anterior; la estrella sí la sigue', async () => {
  const cached = row({ source: 'cal', id: 9900, patientId: null, patientName: 'Evento Movido', reason: '', day: '2026-12-10', start: '10:00', googleCalendarKey: 'g:account:calendar', googleEventKey: 'moved', declined: true });
  agenda.push(cached);
  googleLive = [{ calendarKey: 'g:account:calendar', eventId: 'moved', title: 'Evento Movido', start: '2026-12-10T15:00:00-03:00', end: '2026-12-10T15:30:00-03:00' }];
  signals = { ...noSignals(), confirmed: { 9900: '2026-12-09T10:00:00Z' }, sent: { 9900: '2026-12-08T10:00:00Z' }, priorities: [{ eventId: 9900, eventIds: [9900], note: '', readyAt: null }] };
  try {
    const result = await exported.listAgenda('owner', { from: '2026-12-10', to: '2026-12-10', query: 'movido' });
    assert.equal(result.appointments[0].time, '15:00');
    assert.equal(result.appointments[0].confirmation, 'sin_confirmar');
    assert.equal(result.appointments[0].confirmedAt, undefined);
    assert.equal(result.appointments[0].mailSentAt, undefined);
    assert.ok(result.appointments[0].priority);
  } finally { agenda.splice(agenda.indexOf(cached), 1); googleLive = null; signals = noSignals(); }
});

test('si una fuente de confirmaciones o prioritarias falla, lo dice en vez de darlas por ausentes', async () => {
  signals = { ...noSignals(), unavailable: ['prioritarias'] };
  try {
    const result = await exported.listAgenda('owner', { from: '2026-12-09', to: '2026-12-15', priorityOnly: true });
    assert.equal(result.signalsCheck, 'partial');
    assert.deepEqual(plain(result.unavailableSignals), ['prioritarias']);
    assert.match(result.signalsNote, /no afirmes/);
  } finally { signals = noSignals(); }
  assert.equal((await exported.listAgenda('owner', { from: '2026-12-09', to: '2026-12-15' })).signalsCheck, 'complete');
});

test('Niza: con correo y WhatsApp vale el canal más reciente', async () => {
  const mixed = row({ id: 950, patientId: 950, patientName: 'Paciente Mixto', day: '2026-12-10', start: '14:00', status: 'confirmada_whatsapp' });
  agenda.push(mixed);
  signals = { ...noSignals(), confirmed: { [-950]: 'x' }, byMail: { [-950]: '2026-12-10T12:00:00Z' }, byWhatsApp: {} };
  try {
    assert.equal((await exported.listAgenda('owner', { from: '2026-12-10', to: '2026-12-10', query: 'mixto' })).appointments[0].confirmedVia, 'correo');
    signals = { ...noSignals(), confirmed: { [-950]: 'x' }, byMail: { [-950]: '2026-12-10T12:00:00Z' }, byWhatsApp: { [-950]: '2026-12-10T13:00:00Z' } };
    assert.equal((await exported.listAgenda('owner', { from: '2026-12-10', to: '2026-12-10', query: 'mixto' })).appointments[0].confirmedVia, 'whatsapp');
  } finally { agenda.splice(agenda.indexOf(mixed), 1); signals = noSignals(); }
});

test('agenda_confirmations: quién confirmó y por dónde, quién falta y con qué aviso, y quién no viene, en una sola llamada', async () => {
  const day = '2026-12-15';
  const extra = [
    row({ id: 1100, patientId: 1100, patientName: 'Ana Correo', day, start: '09:00', calendarEventId: 9100 }),
    row({ id: 1101, patientId: 1101, patientName: 'Beto Whatsapp', day, start: '10:00', status: 'confirmada_whatsapp' }),
    row({ source: 'cal', id: 9102, patientId: 1102, patientName: 'Carla Mano', day, start: '11:00' }),
    row({ id: 1103, patientId: 1103, patientName: 'Dani Espera Correo', day, start: '12:00' }),
    row({ id: 1104, patientId: 1104, patientName: 'Eli Espera Whatsapp', day, start: '13:00', status: 'notificada_whatsapp' }),
    row({ id: 1105, patientId: 1105, patientName: 'Fede Sin Aviso', day, start: '14:00' }),
    row({ id: 1106, patientId: 1106, patientName: 'Gabi No Viene', day, start: '15:00', declined: true, status: 'notificada_whatsapp' }),
    row({ id: 1107, patientId: 1107, patientName: 'Hugo No Viene Correo', day, start: '16:00', declined: true }),
    row({ id: 1108, patientId: 1108, patientName: 'Iris Atendida', day, start: '08:00', status: 'atendida' }),
    row({ id: 1109, patientId: 1109, patientName: 'Juan Cancelado', day, start: '17:00', status: 'cancelada' }),
  ];
  agenda.push(...extra);
  signals = { ...noSignals(),
    confirmed: { 9100: '2026-12-14T13:05:00Z', 9102: '2026-12-14T15:00:00Z' },
    byMail: { 9100: '2026-12-14T13:05:00Z' }, byWhatsApp: { [-1101]: '2026-12-14T14:00:00Z' },
    sent: { [-1103]: '2026-12-14T12:00:00Z' },
    declinedByWhatsApp: [-1106], declinedByMail: [-1107],
  };
  try {
    const now = new Date('2026-12-14T17:40:00Z');
    const result = await exported.listAgendaConfirmations('owner', { day: 'manana' }, now);
    assert.equal(result.from, day); assert.equal(result.to, day);
    assert.equal(result.checkedAt, '2026-12-14T17:40:00.000Z');
    assert.equal(result.checkedAtChile, '14:40');
    assert.deepEqual(plain(result.totals), { citas: 9, confirmadas: 3, porConfirmar: 3, noVienen: 2, yaLlegaronOPasaron: 1 });
    assert.deepEqual(plain(result.confirmadasPor), { correo: 1, whatsapp: 1, a_mano: 1 });
    assert.deepEqual(plain(result.confirmadas.map(c => [c.paciente, c.via])), [['Ana Correo', 'correo'], ['Beto Whatsapp', 'whatsapp'], ['Carla Mano', 'a_mano']]);
    assert.match(result.confirmadas[0].cuando, /10:05/);
    assert.deepEqual(plain(result.porConfirmar.map(c => [c.paciente, c.avisos])), [['Dani Espera Correo', ['correo']], ['Eli Espera Whatsapp', ['whatsapp']], ['Fede Sin Aviso', ['ninguno']]]);
    assert.match(result.porConfirmar[0].correoEnviado, /09:00/);
    assert.deepEqual(plain(result.noVienen.map(c => [c.paciente, c.via])), [['Gabi No Viene', 'whatsapp'], ['Hugo No Viene Correo', 'correo']]);
    assert.equal(result.confirmadas[0].ref, 'app:1100');
    assert.equal(result.confirmadas[0].dia, undefined, 'un solo día: no repite la fecha');
    assert.equal(result.signalsCheck, 'complete');
    assert.equal(result.truncated, false);
    assert.match(result.freshness, /en vivo/);

    // Una respuesta nueva se ve en la siguiente llamada: nada queda guardado de la anterior.
    signals = { ...signals, confirmed: { ...signals.confirmed, [-1105]: '2026-12-14T17:45:00Z' }, byWhatsApp: { ...signals.byWhatsApp, [-1105]: '2026-12-14T17:45:00Z' } };
    const again = await exported.listAgendaConfirmations('owner', { day }, new Date('2026-12-14T17:50:00Z'));
    assert.equal(again.totals.confirmadas, 4);
    assert.equal(again.checkedAtChile, '14:50');
    assert.ok(again.confirmadas.some(c => c.paciente === 'Fede Sin Aviso' && c.via === 'whatsapp'));

    // list_agenda también dice por dónde avisó que no viene.
    const viaList = await exported.listAgenda('owner', { from: day, to: day, confirmation: 'no_asistiran' });
    assert.deepEqual(plain(viaList.appointments.map(a => a.declinedVia)), ['whatsapp', 'correo']);
  } finally { agenda.splice(-extra.length); signals = noSignals(); }
});

test('agenda_confirmations: un día con todos ya atendidos NO se lee como «no hay pacientes» (Niza, 15-dic-2026)', async () => {
  const day = '2026-12-15';
  const extra = [
    row({ id: 1200, patientId: 1200, patientName: 'Paciente Ficticio Uno', day, start: '09:00', status: 'atendida' }),
    row({ id: 1201, patientId: 1201, patientName: 'Paciente Ficticio Dos', day, start: '10:00', status: 'en_espera' }),
    row({ id: 1202, patientId: 1202, patientName: 'Paciente Ficticio Tres', day, start: '11:00', status: 'ingresada' }),
  ];
  agenda.push(...extra);
  try {
    const result = await exported.listAgendaConfirmations('owner', { day }, new Date('2026-12-15T18:00:00Z'));
    assert.equal(result.totals.citas, 3, 'las citas existen aunque ya no haya nada por confirmar');
    assert.equal(result.totals.yaLlegaronOPasaron, 3);
    assert.equal(result.confirmadas.length + result.porConfirmar.length + result.noVienen.length, 0);
    assert.deepEqual(plain(result.yaLlegaron.map(c => [c.paciente, c.hora, c.estado])), [
      ['Paciente Ficticio Uno', '09:00', 'atendida'], ['Paciente Ficticio Dos', '10:00', 'en_espera'], ['Paciente Ficticio Tres', '11:00', 'ingresada'],
    ]);
    assert.match(result.note, /3 citas/);
    assert.match(result.note, /NO digas que no hay pacientes/);
    assert.doesNotMatch(result.note, /No hay citas en ese rango/);
    assert.match(exported.agendaConfirmationsTool.description, /NO incluyen a quienes ya llegaron o ya pasaron/);
  } finally { agenda.splice(-extra.length); }

  // Un día realmente vacío sigue diciéndolo.
  const empty = await exported.listAgendaConfirmations('owner', { day: '2026-12-20' }, new Date('2026-12-15T18:00:00Z'));
  assert.equal(empty.totals.citas, 0);
  assert.equal(empty.yaLlegaron, undefined);
  assert.match(empty.note, /No hay citas en ese rango/);
});

test('agenda_confirmations: con pendientes y ya atendidos mezclados nombra a ambos', async () => {
  const day = '2026-12-15';
  const extra = [
    row({ id: 1210, patientId: 1210, patientName: 'Paciente Ficticio Cuatro', day, start: '09:00', status: 'atendida' }),
    row({ id: 1211, patientId: 1211, patientName: 'Paciente Ficticio Cinco', day, start: '15:00' }),
  ];
  agenda.push(...extra);
  try {
    const result = await exported.listAgendaConfirmations('owner', { day }, new Date('2026-12-15T18:00:00Z'));
    assert.deepEqual(plain(result.porConfirmar.map(c => c.paciente)), ['Paciente Ficticio Cinco']);
    assert.deepEqual(plain(result.yaLlegaron.map(c => c.paciente)), ['Paciente Ficticio Cuatro']);
    assert.match(result.note, /1 que ya llegaron o pasaron/);
  } finally { agenda.splice(-extra.length); }
});

test('Niza: para «qué pacientes tengo» se usa list_agenda, no agenda_confirmations', async () => {
  const { readFileSync } = await import('node:fs');
  const text = readFileSync(new URL('../lib/niza-instructions.ts', import.meta.url), 'utf8');
  assert.match(text, /qué pacientes o citas tengo hoy[^"]*usa list_agenda/);
  assert.match(text, /nunca digas que no hay pacientes ni que no encuentras la agenda sin haber leído list_agenda/);
  assert.doesNotMatch(text, /usa primero agenda_confirmations/);
});

test('Niza: list_agenda y agenda_confirmations filtran por profesional (nombre o apellido); sin indicarlo traen a todos', async () => {
  const day = '2026-12-16';
  const extra = [
    row({ id: 1300, patientId: 1300, patientName: 'Paciente Ficticio Seis', day, start: '09:00', professional: 'Dra. Camila Soto', professionalId: 2 }),
    row({ id: 1301, patientId: 1301, patientName: 'Paciente Ficticio Siete', day, start: '10:00', professional: 'Dr. Luis Rodríguez', professionalId: 1 }),
    row({ source: 'cal', id: 9300, patientId: null, patientName: 'Evento Google sin profesional', day, start: '11:00', professional: '', professionalId: null }),
  ];
  agenda.push(...extra);
  try {
    const todos = await exported.listAgenda('owner', { from: day, to: day });
    assert.equal(todos.appointments.length, 3);
    const camila = await exported.listAgenda('owner', { from: day, to: day, professional: 'Dra. Soto' });
    assert.deepEqual(plain(camila.appointments.map(a => a.patientName)), ['Paciente Ficticio Seis']);
    assert.equal(camila.summary !== undefined, true);
    const sinTilde = await exported.listAgenda('owner', { from: day, to: day, professional: 'rodriguez' });
    assert.deepEqual(plain(sinTilde.appointments.map(a => a.patientName)), ['Paciente Ficticio Siete'], 'sin tildes ni «Dr.»');
    // Lo que no indica profesional es del principal (aquí «Luis»): no se pierde al filtrar por él.
    const principal = await exported.listAgenda('owner', { from: day, to: day, professional: 'Luis' });
    assert.deepEqual(plain(principal.appointments.map(a => a.patientName)), ['Paciente Ficticio Siete', 'Evento Google sin profesional']);
    const ninguno = await exported.listAgenda('owner', { from: day, to: day, professional: 'Nadie' });
    assert.equal(ninguno.appointments.length, 0);
    assert.equal((await exported.listAgenda('owner', { from: day, to: day, professional: 123 })).error, 'Indica el nombre o apellido del profesional.');
    assert.equal((await exported.listAgenda('owner', { from: day, to: day, professional: 'Dra.' })).error, 'Indica el nombre o apellido del profesional.');

    const now = new Date('2026-12-15T18:00:00Z');
    const confCamila = await exported.listAgendaConfirmations('owner', { day, professional: 'Soto' }, now);
    assert.equal(confCamila.totals.citas, 1);
    assert.deepEqual(plain(confCamila.porConfirmar.map(c => c.paciente)), ['Paciente Ficticio Seis']);
    assert.equal((await exported.listAgendaConfirmations('owner', { day }, now)).totals.citas, 3);
    assert.equal((await exported.listAgendaConfirmations('owner', { day, professional: '' }, now)).error, 'Indica el nombre o apellido del profesional.');
    assert.match(exported.agendaReadTool.description, /professional/);
    assert.ok('professional' in exported.agendaReadTool.inputSchema.properties);
    assert.ok('professional' in exported.agendaConfirmationsTool.inputSchema.properties);
  } finally { agenda.splice(-extra.length); }
});

test('agenda_confirmations: sin fechas lee hoy y mañana; valida y limita el rango; avisa si una fuente falla', async () => {
  const now = new Date('2026-12-14T17:40:00Z');
  const plainRange = await exported.listAgendaConfirmations('owner', {}, now);
  assert.equal(plainRange.from, '2026-12-14'); assert.equal(plainRange.to, '2026-12-15');
  assert.equal((await exported.listAgendaConfirmations('owner', { day: 'hoy' }, now)).from, '2026-12-14');
  assert.equal((await exported.listAgendaConfirmations('owner', { day: 'mañana' }, now)).from, '2026-12-15');
  assert.ok((await exported.listAgendaConfirmations('owner', { day: 'ayer por la tarde' }, now)).error);
  assert.ok((await exported.listAgendaConfirmations('owner', { day: 'hoy', from: '2026-12-14' }, now)).error);
  assert.ok((await exported.listAgendaConfirmations('owner', { from: '2026-12-01', to: '2027-02-01' }, now)).error);
  signals = { ...noSignals(), unavailable: ['whatsapp'] };
  try {
    const partial = await exported.listAgendaConfirmations('owner', { day: '2026-12-10' }, now);
    assert.equal(partial.signalsCheck, 'partial');
    assert.match(partial.signalsNote, /no afirmes/);
  } finally { signals = noSignals(); }
});

test('agenda_confirmations: un día lleno cabe en una o pocas llamadas, bajo el límite de la voz, sin perder citas', async () => {
  const day = '2026-12-16';
  const extra = Array.from({ length: 45 }, (_, i) => row({ id: 1200 + i, patientId: 1200 + i, patientName: `Paciente Número ${i} Con Apellidos Largos`, day, start: `${String(8 + Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}` }));
  agenda.push(...extra);
  signals = { ...noSignals(), sent: Object.fromEntries(extra.map(r => [-r.id, '2026-12-15T12:00:00Z'])) };
  try {
    const seen = [];
    let offset = 0, calls = 0;
    do {
      const page = await exported.listAgendaConfirmations('owner', { day, offset }, new Date('2026-12-15T13:00:00Z'));
      assert.ok(JSON.stringify(page).length <= 6000);
      seen.push(...page.porConfirmar.map(c => c.ref));
      offset = page.nextOffset; calls++;
    } while (offset !== null && calls < 10);
    assert.equal(new Set(seen).size, 45);
    assert.ok(calls <= 2, `bastan ${calls} llamadas para 45 citas`);
  } finally { agenda.splice(-extra.length); signals = noSignals(); }
});
