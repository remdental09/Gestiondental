import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as agendaRef from '../lib/agenda-ref.ts';
import { cleanRemindDays } from '../lib/priority.ts';
import { DIRECT_WRITES } from '../lib/live-voice-confirm.ts';
import { engineHomes } from '../lib/niza-engines.ts';

// Datos ficticios: ninguna ficha ni calendario real.
const source = readFileSync(new URL('../app/mcp-agenda-status.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const day = '2099-03-10';
const base = { phone: '', minutes: 30, boxId: null, professional: '', day, google: false };
const rows = () => [
  { ...base, key: 'app:9', source: 'app', id: 9, patientId: 4, patientName: 'Persona Con Ficha', reason: 'Control', start: '12:00', status: 'agendada' },
  { ...base, key: 'cal:55', source: 'cal', id: 55, patientId: null, patientName: 'Persona Sin Ficha', reason: '', start: '09:30', status: 'agendada' },
  { ...base, key: 'app:7', source: 'app', id: 7, patientId: 3, patientName: 'Persona Cancelada', reason: 'Control', start: '15:00', status: 'cancelada' },
];

function setup() {
  const state = { rows: rows(), status: [], stars: [], google: [] };
  const imports = {
    '@/app/agenda-box-db': {
      loadBoxAppointments: async () => state.rows.map(r => ({ ...r })),
      setBoxStatus: async (owner, src, id, status) => { state.status.push([src, id, status]); const r = state.rows.find(x => x.source === src && x.id === id); if (!r) return false; r.status = status; return true; },
    },
    '@/app/mcp-agenda-cancel': { storedEventId: async () => null },
    '@/app/priority-db': {
      savePriority: async (owner, id, input) => { state.stars.push(['marcar', id, input.note]); return true; },
      setPriorityReady: async (owner, id, ready) => { state.stars.push(['listo', id, ready]); return true; },
      removePriority: async (owner, id) => { state.stars.push(['quitar', id]); return true; },
    },
    '@/app/drive-oauth': { setPriorityReminderInGoogle: async (owner, id, days) => { state.google.push([id, days]); return 'ok'; } },
    '@/lib/priority': { cleanRemindDays },
    '@/lib/agenda-ref': agendaRef,
  };
  const exported = {};
  runInNewContext(compiled, { exports: exported, require: name => { assert.ok(name in imports, name); return imports[name]; } });
  return { state, call: input => exported.setAppointmentStatus('owner-a', input) };
}

test('llegó, en box, atendida, no vino y confirmada a mano se guardan como en la tarjeta de la Agenda', async () => {
  const h = setup();
  for (const [status, saved] of [['llego', 'en_espera'], ['en_box', 'ingresada'], ['atendida', 'atendida'], ['no_asistio', 'inasistida'], ['confirmada', 'confirmada']]) {
    const result = await h.call({ agendaRef: 'app:9', day, time: '12:00', status });
    assert.equal(result.changed, true);
    assert.equal(result.status, saved);
  }
  const google = await h.call({ agendaRef: 'cal:55', day, time: '09:30', status: 'llego' });
  assert.equal(google.status, 'en_espera');
  assert.deepEqual(h.state.status.at(-1), ['cal', 55, 'en_espera']);
});

test('estrella de prioritaria: marcar con nota, dejar lista y quitar, con el id de la Agenda', async () => {
  const h = setup();
  await h.call({ agendaRef: 'app:9', day, time: '12:00', priority: 'marcar', note: 'tener lista la guía' });
  await h.call({ agendaRef: 'app:9', day, time: '12:00', priority: 'listo' });
  await h.call({ agendaRef: 'cal:55', day, time: '09:30', priority: 'quitar' });
  assert.deepEqual(h.state.stars, [['marcar', -9, 'tener lista la guía'], ['listo', -9, true], ['quitar', 55]]);
  assert.equal(h.state.google[0][0], -9);
  assert.equal(h.state.google[2][1], null);
});

test('no toca una cita que no calza en día y hora, ni cambia el estado de una cancelada', async () => {
  const h = setup();
  assert.equal((await h.call({ agendaRef: 'app:9', day, time: '13:00', status: 'llego' })).changed, false);
  assert.match((await h.call({ agendaRef: 'app:7', day, time: '15:00', status: 'atendida' })).error, /cancelada/);
  assert.match((await h.call({ agendaRef: 'app:9', day, time: '12:00' })).error, /qué marco/);
  assert.equal(h.state.status.length, 0);
});

test('va en el motor de gestión y se hace con la orden, sin un segundo sí', () => {
  assert.deepEqual(engineHomes('set_appointment_status'), ['gestion']);
  assert.equal(DIRECT_WRITES.has('set_appointment_status'), true);
});
