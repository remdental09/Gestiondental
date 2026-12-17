import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { agendaWriteIntent, liveTaskUpdate, resumeInstruction } from '../lib/live-task.ts';
import { silenceVerdict } from '../lib/live-idle.ts';

test('agenda: protege desde la orden y hasta verificar la operación', () => {
  for (const phrase of ['Agenda a una paciente el lunes', 'Necesito agendar para mañana', 'Reagenda la cita', 'Cancela la hora']) assert.equal(agendaWriteIntent(phrase), true, phrase);
  for (const phrase of ['Muéstrame la agenda', 'Qué citas tengo mañana']) assert.equal(agendaWriteIntent(phrase), false, phrase);
  for (const result of [{ created:false, nextQuestion:'¿Qué hora?' }, { needsVoiceConfirmation:true }, { created:true, verified:false }, { error:'invalid_value' }]) {
    assert.deepEqual(liveTaskUpdate('create_appointment', JSON.stringify(result)), { kind:'agenda', action:'start' });
  }
  assert.deepEqual(liveTaskUpdate('get_appointment_availability', JSON.stringify({bookingSetup:true})), {kind:'agenda',action:'start'});
  assert.deepEqual(liveTaskUpdate('create_appointment', JSON.stringify({created:true, verified:true})), {action:'clear'});
  assert.match(resumeInstruction({kind:'agenda',at:1000},1000), /Nunca crees, muevas ni canceles una cita automáticamente/);
});

test('agenda pendiente: no se corta a los 15 s aunque no haya transcripción', () => {
  const base = {startedAt:1000,lastActivityAt:null,working:false,lastWorkAt:3000,holdSeconds:0,taskOpen:true};
  assert.deepEqual(silenceVerdict({...base,now:18000}),{close:false});
  assert.deepEqual(silenceVerdict({...base,now:47999}),{close:false});
  assert.deepEqual(silenceVerdict({...base,now:48000}),{close:true,reason:'task'});
  assert.deepEqual(silenceVerdict({...base,now:18000,taskOpen:false}),{close:true,reason:'no_speech'});
});

test('el panel protege la intención antes de la primera herramienta y registra el código y campo técnico', () => {
  const panel=readFileSync(new URL('../components/gpt-live-panel.tsx',import.meta.url),'utf8');
  assert.match(panel,/agendaWriteIntent\(said\)/);
  assert.match(panel,/AGENDA_WRITE_TOOLS\.has\(item\.name\)/);
  assert.match(panel,/tool: "error_gpt_live"/);
  assert.match(panel,/liveProviderErrorField\(detail\.param\)/);
  assert.match(panel,/Revisa el resultado en la agenda antes de repetir la operación/);
});
