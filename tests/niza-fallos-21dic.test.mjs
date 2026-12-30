import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fieldProblem, fieldValue } from '../lib/live-ui.ts';
import { mixedRutLabel } from '../lib/live-rut-field.ts';
import { LiveRutGuard } from '../lib/live-rut-guard.ts';
import { liveFailureMessage } from '../lib/live-failures.ts';
import { registeredNameMessage } from '../lib/live-patient-intake.ts';
import { OrderAfterStop } from '../lib/live-order-resume.ts';
import { LiveStopLedger, stopNoticeForScreen, stopOutcome } from '../lib/live-stop-ledger.ts';
import { silenceSummary } from '../lib/live-silence-trace.ts';

// Fallos que Luis copió de Configuración y su captura del 21 de diciembre de 2026. Datos ficticios.
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const search = 'Buscar paciente por nombre o RUT';
const text = { type: 'text' };

test('los buscadores «nombre o RUT» aceptan el nombre; el RUT dictado se ordena', () => {
  for (const label of [search, 'Nombre o RUT', 'Buscar paciente por nombre, RUT, pasaporte o teléfono']) {
    assert.ok(mixedRutLabel(label), label);
    assert.equal(fieldValue({ type: 'search' }, label, 'Ana Prueba'), 'Ana Prueba');
    assert.equal(fieldValue(text, label, '12.345.678 raya 5'), '12.345.678-5');
    assert.equal(fieldValue(text, label, '12.345'), '12.345', 'un RUT a medias también sirve para buscar');
  }
  assert.equal(fieldValue(text, 'Nombre o RUT', '123456785'), '12.345.678-5', 'un RUT completo sin puntos se ordena');
  // 91234567-2 sería un RUT válido, pero la caja también busca teléfonos.
  assert.equal(fieldValue(text, 'Buscar paciente por nombre, RUT, pasaporte o teléfono', '912345672'), '912345672');
});

test('la casilla del RUT sigue exigiendo un RUT válido y el aviso nombra lo que falta', () => {
  for (const label of ['RUN / RUT', 'RUT', 'RUT del tutor']) {
    assert.equal(mixedRutLabel(label), false, label);
    assert.equal(fieldValue(text, label, 'Ana Prueba'), null);
    assert.match(fieldProblem(text, label, 'Ana Prueba'), /RUT válido/);
    assert.doesNotMatch(fieldProblem(text, label, 'Ana Prueba'), /fecha/);
  }
  assert.match(fieldProblem({ type: 'date' }, 'Fecha', 'ayer no'), /fecha válida/);
  assert.match(fieldProblem({ type: 'time' }, 'Hora', 'tarde'), /hora válida/);
});

test('el control del RUT no frena un nombre en el buscador, pero sí en la casilla del RUT', () => {
  const run = label => new LiveRutGuard().check('fill_field', { label, text: 'Ana Prueba' }, 1, 'busca a Ana Prueba, RUT', true);
  assert.equal(run(search).question, undefined);
  assert.ok(run('RUN / RUT').question);
});

test('el aviso de homónimo no es un fallo y distingue la ficha abierta', () => {
  assert.equal(liveFailureMessage(JSON.stringify({ filled: false, created: false, alreadyRegistered: true, message: 'Ya hay ficha' })), null);
  assert.ok(liveFailureMessage(JSON.stringify({ filled: false, created: false, message: 'No se pudo crear la ficha.' })));
  const ana = { id: 7, name: 'Ana Prueba', rut: null };
  assert.match(registeredNameMessage([ana], 7), /abierta en pantalla.*update_patient_contact.*differentPerson=true/);
  for (const open of [8, null]) assert.doesNotMatch(registeredNameMessage([ana], open), /abierta en pantalla/);
  assert.doesNotMatch(registeredNameMessage([ana, { ...ana, id: 9 }], 7), /abierta en pantalla/);
});

test('tras detenerse, una orden nueva entregada solo por trozos reanuda', () => {
  const order = new OrderAfterStop();
  order.heard('Necesito un presupuesto', 1000);
  order.stop();
  assert.equal(order.ready(5000), false);
  order.heard(' para Ana', 1800);
  assert.equal(order.ready(5000), false, 'es la cola de la frase anterior');
  order.heard('Abre', 9000); order.heard(' el presupuesto', 9300);
  assert.equal(order.ready(9400), false, 'la frase aún no termina');
  assert.equal(order.ready(10300), true);
  order.resume();
  assert.equal(order.ready(20000), false);
});

test('otro «detente», el ruido o la cola del «detente» no reanudan', () => {
  const order = new OrderAfterStop();
  order.heard('Detente', 1000); order.stop();
  order.heard(' por favor', 1400);
  assert.equal(order.ready(8000), false);
  order.heard('Niza, ', 9000);
  assert.equal(order.ready(9100), false, '«Niza, …» todavía puede ser un «detente» (Codex)');
  order.heard('detente', 9400);
  assert.equal(order.ready(12000), false);
  order.stop(); order.heard(' … ', 20000);
  assert.equal(order.ready(30000), false);
});

test('el caso de la captura: detenida, luego orden nueva → la llamada corre', () => {
  const ledger = new LiveStopLedger(), order = new OrderAfterStop();
  ledger.queued('a', 'open_budget_draft'); ledger.stop(); order.stop();
  assert.equal(ledger.blocks('a', 'write', 'open_budget_draft'), true);
  order.heard('Ahora abre el presupuesto', 60000);
  assert.equal(order.mayBelong(59000), false, 'una respuesta anterior a la frase es de la orden detenida');
  assert.equal(order.mayBelong(60500), true);
  ledger.queued('c', 'open_budget_draft'); // llega antes de que la frase termine
  ledger.release('c');
  assert.equal(ledger.blocks('c', 'write', 'open_budget_draft'), true, 'detenida no se libera nada');
  if (order.ready(61000)) { ledger.newOrder(); order.resume(); }
  ledger.queued('b', 'open_budget_draft');
  assert.equal(ledger.blocks('b', 'write', 'open_budget_draft'), false);
  ledger.release('c');
  assert.equal(ledger.blocks('c', 'write', 'open_budget_draft'), false);
  ledger.release('a');
  assert.equal(ledger.blocks('a', 'write', 'open_budget_draft'), true, 'lo cancelado no revive');
});

test('la pantalla no muestra funciones y select_engine no se informa como fallo', () => {
  const ledger = new LiveStopLedger();
  ledger.queued('m', 'select_engine'); ledger.started('m'); ledger.finished('m', 'unknown');
  ledger.queued('a', 'open_budget_draft');
  const report = ledger.stop();
  assert.deepEqual(report.failed, []);
  assert.doesNotMatch(stopNoticeForScreen(report), /_|No hagas|dile/);
  assert.match(stopOutcome(report, false).message, /open_budget_draft/, 'Niza sí recibe el detalle');
});

test('el panel usa todo lo anterior y el registro dice si había pregunta o tarea', () => {
  const panel = read('../components/gpt-live-panel.tsx');
  assert.match(panel, /if \(item\.name !== "stop_ui_actions"\) resumeIfNewOrder\(\);[\s\S]{0,800}stopLedgerRef\.current\.queued/);
  assert.match(panel, /hearOrderAfterStop\(delta,!!message\.item_id,inputTurns\.responseInput\)/);
  assert.match(panel, /askedByVoiceRef\.current = endsWithQuestion\(nizaSaidRef\.current\)/);
  assert.match(panel, /awaitingAnswer: awaitingAnswerRef\.current \|\| askedByVoiceRef\.current/);
  assert.match(panel, /setNavigationMessage\(stopNoticeForScreen\(/);
  const line = silenceSummary({ now: 30000, reason: 'idle', userVoiceAt: 13000, nizaVoiceAt: 15000, lastWorkAt: 6000, pendingCalls: 0, responseBusy: false, asked: false, task: true, entries: [] });
  assert.match(line, /resp 0, preg 0, tarea 1\./);
});
