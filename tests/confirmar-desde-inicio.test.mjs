import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { todayConfirmation } from '../lib/today-agenda.ts';
const read = path => readFileSync(new URL('../'+path, import.meta.url),'utf8');
test('Inicio reconoce confirmación manual de cita propia con id negativo y de Google con id positivo', () => {
  assert.equal(todayConfirmation({id:-7},{'app:7':'confirmada'},{},new Set()).done,true);
  assert.equal(todayConfirmation({id:21},{'cal:21':'confirmada'},{},new Set()).done,true);
  assert.equal(todayConfirmation({id:21,appointmentId:7},{'app:7':'confirmada'},{},new Set()).done,true);
  assert.equal(todayConfirmation({id:21,appointmentId:7},{},{[-7]:'fecha'},new Set()).done,true);
  assert.equal(todayConfirmation({id:-7},{},{},new Set()).canConfirm,true);
});
test('Inicio no rebaja estados de atención ni vuelve a confirmar canceladas o rechazadas', () => {
  for (const status of ['atendida','ingresada','en_espera','confirmada_email','confirmada_whatsapp','cancelada','reagendada','inasistida']) assert.equal(todayConfirmation({id:-7},{'app:7':status},{},new Set()).canConfirm,false,status);
  assert.equal(todayConfirmation({id:-7},{},{},new Set([-7])).canConfirm,false);
  assert.equal(todayConfirmation({id:21,appointmentId:7},{},{},new Set([-7])).declined,true);
});
test('Inicio delega en la agenda general y no usa PUT antiguo solo de Calendar', () => {
  const panel=read('components/today-panel.tsx');
  const page=read('app/page.tsx');
  assert.match(panel,/await onConfirm\(event\)/);
  assert.doesNotMatch(panel,/method: "PUT"/);
  assert.match(panel,/confirmationLock\.current/);
  assert.match(panel,/todayConfirmation\(item.event, attendance, confirmed, declined\).done/);
  assert.match(page,/onConfirm=\{event=>\{const current=agendaEvents.find/);
  assert.match(page,/setAgendaStatus\(current,"confirmada"\)/);
  assert.match(page,/fetch\("\/api\/asistencia",\{method:"PUT"/);
});
