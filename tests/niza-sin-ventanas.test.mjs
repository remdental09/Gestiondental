// Regla de Niza: sin ventanas emergentes; confirmar por voz (pedido del usuario, 9-dic-2026: «si estoy con las manos
// ocupadas no puedo sacarme los guantes y aprobar la decisión»). Estas pruebas fallan si una acción de Niza abre una ventana.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  askVoiceConfirmation, describeLiveWrite, settleAlertDialog, takeLateVoiceDialogs, takeVoiceConfirmation,
  voiceActionKey, voiceDialogOutcome, withoutVoiceConfirmation, withVoiceDialogs, VOICE_CONFIRM_INSTRUCTION,
} from '../lib/live-voice-confirm.ts';
import { runLiveUi } from '../lib/live-ui.ts';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

// Una «ventana real» del navegador: si Niza llega a abrirla, la prueba falla.
function fakeWindow() {
  const opened = [];
  const win = {
    confirm: message => { opened.push(['confirm', message]); throw new Error('Niza abrió una ventana: ' + message); },
    alert: message => { opened.push(['alert', message]); throw new Error('Niza abrió una ventana: ' + message); },
    prompt: message => { opened.push(['prompt', message]); throw new Error('Niza abrió una ventana: ' + message); },
  };
  return { win, opened };
}

async function withGlobals(values, run) {
  const keys = Object.keys(values);
  const saved = Object.fromEntries(keys.map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  Object.assign(globalThis, values);
  try { return await run(); } finally { for (const [k, d] of Object.entries(saved)) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
}

test('el «sí» hablado: la primera llamada solo pregunta; el confirmationId sirve una vez y solo para la misma acción', () => {
  const args = { patientId: 7, toothFDI: 36, status: 'ausente' };
  const ask = askVoiceConfirmation('set_tooth_status', args, '¿Dejo la 3.6 como ausente?');
  assert.equal(ask.needsVoiceConfirmation, true);
  assert.equal(ask.done, false);
  assert.match(ask.message, /Pregunta en voz alta/);
  assert.equal(takeVoiceConfirmation('set_tooth_status', { ...args }), false, 'sin confirmationId no se hace');
  assert.equal(takeVoiceConfirmation('set_tooth_status', { ...args, confirmationId: 'inventado' }), false, 'un id inventado no vale');
  assert.equal(takeVoiceConfirmation('set_tooth_status', { ...args, toothFDI: 46, confirmationId: ask.confirmationId }), false, 'otra pieza no usa el sí de la 3.6');
  const again = askVoiceConfirmation('set_tooth_status', args, '¿Dejo la 3.6 como ausente?');
  assert.equal(takeVoiceConfirmation('set_tooth_status', { status: 'ausente', toothFDI: 36, patientId: 7, confirmationId: again.confirmationId }), true, 'mismo pedido, otro orden de claves');
  assert.equal(takeVoiceConfirmation('set_tooth_status', { ...args, confirmationId: again.confirmationId }), false, 'se usa una sola vez');
  const old = askVoiceConfirmation('cancel_app_appointment', { appointmentId: 3 }, '¿Cancelo?', 0);
  assert.equal(takeVoiceConfirmation('cancel_app_appointment', { appointmentId: 3, confirmationId: old.confirmationId }), false, 'vence a los diez minutos');
  assert.equal(voiceActionKey('x', { a: 1, confirmationId: 'z', confirmed: true }), voiceActionKey('x', { a: 1 }));
  assert.deepEqual(withoutVoiceConfirmation({ a: 1, confirmationId: 'z' }), { a: 1 });
  // Lo que la app pidió escribir (prompt) se dicta después de la pregunta: el sí sigue valiendo con answer.
  const reject = askVoiceConfirmation('press_button', { label: 'Rechazar' }, 'Motivo del rechazo');
  assert.equal(takeVoiceConfirmation('press_button', { label: 'Rechazar', answer: 'Documento ilegible', confirmationId: reject.confirmationId }), true);
});

test('los cambios clínicos de Niza se preguntan en voz alta, en palabras y con FDI con punto', () => {
  assert.equal(describeLiveWrite('set_tooth_status', { toothFDI: 36, status: 'ausente', fullName: 'Paciente Prueba' }), 'Voy a dejar la pieza 3.6 de Paciente Prueba como ausente. ¿Lo hago?');
  assert.match(describeLiveWrite('set_tooth_surface', { toothFDI: 14, surface: 'O', finding: { condition: 'caries', depth: 'dentina_superficial' } }), /cara oclusal o incisal de la pieza 1\.4 como caries \(dentina superficial\)\. ¿Lo hago\?$/);
  assert.match(describeLiveWrite('create_appointment', { fullName: 'Paciente Prueba', day: '2026-12-15', time: '10:30', minutes: 45, reason: 'control' }), /^Voy a agendar a Paciente Prueba el martes, 15 de diciembre a las 10:30, 45 minutos, motivo control\. ¿Lo hago\?$/);
  assert.match(describeLiveWrite('move_app_appointment', { day: '2026-12-16', time: '09:00' }), /mover la cita al miércoles, 16 de diciembre a las 09:00/);
  assert.match(describeLiveWrite('cancel_app_appointment', { fullName: 'Paciente Prueba' }), /cancelar la cita de Paciente Prueba\. ¿Lo hago\?/);
  assert.match(describeLiveWrite('update_patient_contact', { phone: '+56 9 1111 1111' }), /teléfono \+56 9 1111 1111/);
  for (const name of ['set_tooth_status', 'set_tooth_surface', 'update_patient_contact', 'create_appointment', 'move_app_appointment', 'cancel_app_appointment']) {
    assert.doesNotMatch(describeLiveWrite(name, {}), /[{}"]/, name + ': nada de JSON en la pregunta');
  }
});

test('agendar con paciente, día y hora no repite el «¿lo hago?»; mover y cancelar sí', async () => {
  const { ordersAppointmentDirectly } = await import('../lib/live-voice-confirm.ts');
  assert.equal(ordersAppointmentDirectly('create_appointment', { fullName: 'Paciente Prueba', day: '2026-12-15', time: '10:30', minutes: 30, reason: 'control' }), true);
  assert.equal(ordersAppointmentDirectly('create_appointment', { patientId: 12, day: '2026-12-15', time: '9:00', minutes: 45, reason: 'limpieza' }), true);
  assert.equal(ordersAppointmentDirectly('create_appointment', { patientId: 12, day: '2026-12-15', time: '9:00' }), false);
  assert.equal(ordersAppointmentDirectly('create_appointment', { fullName: 'Paciente Prueba', day: '2026-12-15', minutes: 30, reason: 'control' }), false);
  assert.equal(ordersAppointmentDirectly('create_appointment', { day: '2026-12-15', time: '10:30', minutes: 30, reason: 'control' }), false);
  assert.equal(ordersAppointmentDirectly('move_app_appointment', { fullName: 'Paciente Prueba', day: '2026-12-15', time: '10:30' }), false);
  assert.equal(ordersAppointmentDirectly('cancel_app_appointment', { fullName: 'Paciente Prueba' }), false);
});

test('mientras actúa Niza, los confirm, alert y prompt de la app no abren ventanas', async () => {
  const { win, opened } = fakeWindow();
  await withGlobals({ window: win, document: undefined }, async () => {
    // Sin el «sí»: la app recibe «no» (no hace nada) y su pregunta pasa a Niza.
    const { result, dialogs } = await withVoiceDialogs(false, async () => window.confirm('¿Enviar el PDF a Paciente Prueba (correo@ejemplo.cl)?'));
    assert.equal(result, false);
    assert.equal(voiceDialogOutcome(dialogs).question, '¿Enviar el PDF a Paciente Prueba (correo@ejemplo.cl)?');
    // Con el «sí» ya oído: la app recibe «sí» y sigue.
    const yes = await withVoiceDialogs(true, async () => window.confirm('¿Eliminar el control?'));
    assert.equal(yes.result, true);
    assert.equal(voiceDialogOutcome(yes.dialogs).question, undefined);
    // Los avisos se leen, no se muestran.
    const notice = await withVoiceDialogs(false, async () => { window.alert('No se pudo eliminar el presupuesto.'); return 1; });
    assert.equal(voiceDialogOutcome(notice.dialogs).notice, 'No se pudo eliminar el presupuesto.');
    // Lo que la app pide escribir se dicta.
    const typed = await withVoiceDialogs(true, async () => window.prompt('Motivo del rechazo'), 'Documento ilegible');
    assert.equal(typed.result, 'Documento ilegible');
    // Al terminar la acción ya no se puede atribuir una pregunta tardía a ese sí.
    await withVoiceDialogs(true, async () => 'pulsado');
    assert.equal(window.confirm('¿Enviar el PDF a Paciente Prueba?'), false, 'el permiso se extingue al terminar su acción');
    assert.equal(window.confirm('¿Otra cosa?'), false, 'tampoco debe aprobarse una segunda pregunta');
    assert.deepEqual(takeLateVoiceDialogs().map(d=>[d.text,d.answered]),[['¿Enviar el PDF a Paciente Prueba?',false],['¿Otra cosa?',false]]);
    // Si la app pregunta después de que la función respondió, tampoco hay ventana: queda para avisar.
    window.confirm('¿Cerrar sin guardar lo escrito?');
    assert.match(voiceDialogOutcome(takeLateVoiceDialogs()).question, /Cerrar sin guardar/);
  });
  assert.deepEqual(opened, [], 'ninguna ventana del navegador se abrió');
});

test('press_button: lo delicado se pregunta en voz alta, no en una ventana, y se pulsa solo con el «sí»', async () => {
  const { win, opened } = fakeWindow();
  const button = label => ({ clicked: 0, isConnected: true, parentElement: null, getAttribute: k => k === 'aria-label' ? label : null, getClientRects: () => [{}], closest: () => null, matches: () => false, scrollIntoView() {}, dispatchEvent() {}, click() { this.clicked++; } });
  const remove = button('Eliminar control');
  const doc = { getElementById: () => null, querySelectorAll: s => s.startsWith('[data-slot') || s.startsWith('[role="alertdialog"]') ? [] : s.startsWith('select,') ? [] : [remove] };
  await withGlobals({ window: win, document: doc, getComputedStyle: () => ({ visibility: 'visible' }), HTMLAnchorElement: class {}, MouseEvent: class {} }, async () => {
    const first = await runLiveUi('press_button', { label: 'Eliminar control' });
    assert.equal(first.pressed, false);
    assert.equal(first.needsVoiceConfirmation, true);
    assert.match(first.question, /Voy a pulsar «Eliminar control»\. ¿Lo hago\?/);
    assert.equal(remove.clicked, 0, 'sin el sí no se pulsa');
    const second = await runLiveUi('press_button', { label: 'Eliminar control', confirmationId: first.confirmationId }, true);
    assert.equal(second.pressed, true);
    assert.equal(remove.clicked, 1);
  });
  assert.deepEqual(opened, []);
});

test('las ventanas de advertencia de la app (AlertDialog) se resuelven por voz', async () => {
  const pressed = [];
  const dialog = { textContent: 'Vas a eliminar una cita  Paciente Prueba  martes 15 a las 10:30 ¿Estás de acuerdo? No, conservar Sí, eliminar', querySelector: s => ({ click: () => pressed.push(s) }), querySelectorAll: () => [{ textContent: 'No, conservar' }, { textContent: 'Sí, eliminar' }] };
  let shown = [];
  await withGlobals({ document: { querySelectorAll: () => shown } }, async () => {
    shown = [dialog];
    const no = await settleAlertDialog([], false, 0);
    assert.equal(no.accepted, false);
    assert.match(no.text, /Vas a eliminar una cita .*¿Estás de acuerdo\?$/);
    assert.match(pressed.at(-1), /alert-dialog-cancel/, 'sin el sí la ventana se cierra con «Cancelar»');
    const yes = await settleAlertDialog([], true, 0);
    assert.equal(yes.accepted, true);
    assert.match(pressed.at(-1), /alert-dialog-action/, 'con el sí se acepta sola');
    assert.equal(await settleAlertDialog([dialog], true, 0), null, 'una ventana que ya estaba no es de Niza');
  });
});

test('auditoría: ninguna herramienta de Niza llama a window.confirm, alert o prompt', () => {
  const files = ['components/gpt-live-panel.tsx', 'components/clinical-voice-assistant.tsx', 'lib/live-document-bridge.ts', ...readdirSync(new URL('../lib/', import.meta.url)).filter(f => /^live-.*\.ts$/.test(f) && f !== 'live-voice-confirm.ts').map(f => 'lib/' + f)];
  for (const file of files) assert.doesNotMatch(read(file), /window\.(confirm|alert|prompt)\(/, file);
  const panel = read('components/gpt-live-panel.tsx');
  assert.match(panel, /withVoiceDialogs\(voiceApproved/, 'toda función de Niza corre con los cuadros interceptados');
  assert.match(panel, /takeVoiceConfirmation\(item\.name, callArgs\)/);
  assert.match(panel, /askVoiceConfirmation\(item\.name, args, describeLiveWrite/);
  assert.match(panel, /runLiveUi\(item\.name, uiArgs, voiceApproved\)/);
  const clinical = read('lib/live-clinical.ts');
  assert.match(clinical, /map\(withVoiceConfirmation\)/, 'toda función acepta confirmationId');
  const session = (read('app/api/live/session/route.ts') + read('lib/niza-instructions.ts'));
  assert.match(session, /VOICE_CONFIRM_INSTRUCTION/);
  assert.match(session, /Sin ventanas emergentes/);
  assert.doesNotMatch(session, /confirmación en pantalla/);
  assert.match(VOICE_CONFIRM_INSTRUCTION, /needsVoiceConfirmation/);
  assert.match(read('docs/NIZA-MANUAL.md'), /Sin ventanas emergentes; confirmar por voz/);
});
