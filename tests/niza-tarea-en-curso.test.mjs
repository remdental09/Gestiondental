import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIVE_TASK_IDLE_SECONDS, LIVE_TASK_TTL_MS, liveTaskUpdate, readLiveTask, resumeInstruction, taskIsActive, writeLiveTask } from '../lib/live-task.ts';
import { LIVE_IDLE_SECONDS } from '../lib/live-idle.ts';

// Regla actual: cerrar la voz a los 15 s sin trabajo activo y retomar la tarea donde quedó.
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const memory = () => { const data = {}; return { getItem: key => data[key] ?? null, setItem: (key, value) => { data[key] = String(value); }, removeItem: key => { delete data[key]; } }; };

test('una ficha pendiente no prolonga la conexión de voz', () => {
  assert.equal(LIVE_IDLE_SECONDS, 15);
  assert.equal(LIVE_TASK_IDLE_SECONDS, LIVE_IDLE_SECONDS);
  const panel = read('../components/gpt-live-panel.tsx');
  assert.doesNotMatch(panel, /taskIsActive\(taskRef\.current\) \? LIVE_TASK_IDLE_SECONDS/);
  assert.match(panel, /holdSeconds: 0/);
  assert.match(panel, /const working = workingNow\(\)/);
});

test('una receta o certificado guiado por voz también es tarea en curso (11-dic-2026)', () => {
  assert.deepEqual(liveTaskUpdate('fill_clinical_document', JSON.stringify({ kind: 'receta', ready: false, nextQuestion: '¿Qué dosis?' })), { kind: 'documento', action: 'start' });
  assert.deepEqual(liveTaskUpdate('fill_clinical_document', JSON.stringify({ kind: 'certificado', ready: true, summary: 'Certificado…' })), { kind: 'documento', action: 'start' });
  assert.deepEqual(liveTaskUpdate('fill_clinical_document', JSON.stringify({ saved: true, documentId: 7 })), { kind: 'documento', action: 'start' }, 'tras guardar aún falta el «¿la emito?»');
  assert.deepEqual(liveTaskUpdate('fill_clinical_document', JSON.stringify({ done: true, emitted: true, printed: true })), { action: 'clear' });
  assert.deepEqual(liveTaskUpdate('fill_clinical_document', JSON.stringify({ done: true, emitted: true, emailed: true })), { action: 'clear' });
  const store = memory();
  writeLiveTask({ kind: 'documento', at: Date.now() }, store);
  assert.equal(readLiveTask(store)?.kind, 'documento');
  assert.match(resumeInstruction({ kind: 'documento', at: Date.now() }), /RETOMAR[\s\S]*fill_clinical_document/);
});

test('el ingreso y los formularios en curso inician la tarea y guardar o cancelar la terminan', () => {
  const started = liveTaskUpdate('fill_new_patient_form', JSON.stringify({ filled: true, created: false, inProgress: true, nextQuestion: '¿RUT?' }));
  assert.deepEqual(started, { kind: 'ingreso', action: 'start' });
  assert.deepEqual(liveTaskUpdate('fill_new_patient_form', JSON.stringify({ filled: true, created: true })), { action: 'clear' });
  assert.deepEqual(liveTaskUpdate('fill_new_patient_form', JSON.stringify({filled:true,created:true,saved:true,inProgress:true,nextQuestion:'¿Género?'})), {kind:'ingreso',action:'start'});
  assert.deepEqual(liveTaskUpdate('fill_new_patient_form', JSON.stringify({filled:false,created:true,saved:false,inProgress:true,error:'red'})), {kind:'ingreso',action:'start'});
  assert.deepEqual(liveTaskUpdate('fill_new_patient_form', JSON.stringify({resumeUnavailable:true})), {action:'clear'});
  assert.deepEqual(liveTaskUpdate('fill_new_patient_form', JSON.stringify({ filled: false, alreadyRegistered: true })), { action: 'clear' });
  assert.equal(liveTaskUpdate('fill_new_patient_form', JSON.stringify({ filled: false, created: false, message: 'Tu rol no permite' })), null);
  assert.deepEqual(liveTaskUpdate('fill_form', JSON.stringify({ done: false, inProgress: true, nextQuestion: 'Motivo' })), { kind: 'formulario', action: 'start' });
  assert.deepEqual(liveTaskUpdate('press_button', JSON.stringify({ pressed: true }), { label: 'Guardar anamnesis' }), { action: 'clear' });
  assert.deepEqual(liveTaskUpdate('press_button', JSON.stringify({ pressed: true }), { label: 'Cancelar' }), { action: 'clear' });
  assert.equal(liveTaskUpdate('press_button', JSON.stringify({ pressed: true }), { label: 'Comprimir todo' }), null);
  assert.equal(liveTaskUpdate('find_patient', JSON.stringify({ found: true })), null);
  assert.equal(liveTaskUpdate('fill_form', 'no es json'), null);
});

test('si la llamada se corta, al volver Niza retoma donde quedó (y caduca)', () => {
  const now = Date.now();
  const ingreso = { kind: 'ingreso', at: now - 30_000 };
  assert.equal(taskIsActive(ingreso, now), true);
  assert.equal(taskIsActive({ kind: 'ingreso', at: now - LIVE_TASK_TTL_MS - 1 }, now), false);
  const text = resumeInstruction(ingreso, now);
  assert.match(text, /RETOMAR/);
  assert.match(text, /fill_new_patient_form sin datos/);
  assert.match(text, /nextQuestion/);
  assert.match(text, /get_screen_state/);
  assert.match(resumeInstruction({ kind: 'formulario', at: now }, now), /fill_form sin datos/);
  assert.equal(resumeInstruction(null, now), '');
  assert.equal(resumeInstruction({ kind: 'ingreso', at: now - LIVE_TASK_TTL_MS - 1 }, now), '');
  const panel = read('../components/gpt-live-panel.tsx');
  assert.match(panel, /resumeInstruction\(taskRef\.current\)/);
  assert.match(panel, /liveTaskUpdate\(item\.name, output, taskArgs\)/);
});

test('la tarea se guarda sin datos de pacientes y sobrevive a recargar la página', () => {
  const storage = memory();
  writeLiveTask({ kind: 'ingreso', at: 1234 }, storage);
  assert.deepEqual(readLiveTask(storage), { kind: 'ingreso', at: 1234 });
  assert.equal(JSON.stringify(storage.getItem('speakdent-niza-tarea')).includes('name'), false);
  writeLiveTask(null, storage);
  assert.equal(readLiveTask(storage), null);
  assert.equal(readLiveTask(memory()), null);
});

test('el celular no apaga la pantalla mientras hay conversación con Niza', () => {
  const panel = read('../components/gpt-live-panel.tsx');
  assert.match(panel, /import \{ useKeepAwake \} from "@\/components\/use-keep-awake"/);
  assert.match(panel, /useKeepAwake\(sessionOpen \|\| \(phoneWake && anyWakeArmed && handsFreeScreen && pageVisible\)\)/);
  assert.match(read('../components/use-keep-awake.ts'), /wakeLock\.request\("screen"\)/);
});
