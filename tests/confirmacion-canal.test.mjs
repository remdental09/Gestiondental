import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { confirmationVia } from '../lib/confirmation-channel.ts';
import { answerNoticeEmail } from '../lib/appointment-mail.ts';

test('la agenda distingue si confirmó por correo, por WhatsApp o se marcó a mano', () => {
  const via = confirmationVia({
    confirmed: { 10: 'a', 11: 'b', 12: 'c', [-5]: 'd', [-6]: 'e', 13: 'f' },
    byMail: { 10: 'a', [-5]: 'd', 13: 'f' },
    byWhatsApp: { 11: 'b' },
    attendance: { 'app:6': 'confirmada_whatsapp' },
  });
  assert.deepEqual(via, { 10: 'correo', 11: 'whatsapp', 12: 'manual', [-5]: 'correo', [-6]: 'whatsapp', 13: 'correo' });
});

test('WhatsApp manda sobre el correo cuando hay las dos respuestas', () => {
  assert.equal(confirmationVia({ confirmed: { 1: 'x' }, byMail: { 1: 'x' }, byWhatsApp: { 1: 'y' }, attendance: {} })[1], 'whatsapp');
  assert.equal(confirmationVia({ confirmed: { 2: 'x' }, byMail: {}, byWhatsApp: {}, attendance: { 'cal:2': 'confirmada_email' } })[2], 'correo');
});

test('aviso al clínico cuando el paciente responde el correo: nombre, fecha y hora, sin datos clínicos', () => {
  const yes = answerNoticeEmail({ patientName: 'Ana Prueba', startAt: '2026-12-10T21:00:00Z', answer: 'confirmed', respondedAt: '2026-12-09T17:30:00Z', patientEmail: 'ana@example.com' });
  assert.match(yes.subject, /Ana Prueba confirmó por correo su cita del jueves 10 de diciembre a las 18:00/);
  assert.match(yes.text, /Respondió el \S+ 14:30 desde ana@example.com/);
  assert.match(yes.text, /Confirmó por correo/);
  const no = answerNoticeEmail({ patientName: 'Ana <b>Prueba', startAt: '2026-12-10T21:00:00Z', answer: 'declined', respondedAt: '2026-12-09T17:30:00Z', patientEmail: 'ana@example.com' });
  assert.match(no.subject, /avisó por correo que no asistirá/);
  assert.ok(!no.html.includes('<b>Prueba'));
});

test('la respuesta del correo avisa al clínico en su propio correo, una vez por respuesta, y reintenta si Gmail falla', () => {
  const route = readFileSync(new URL('../app/api/confirmar/route.ts', import.meta.url), 'utf8');
  assert.match(route, /sendAnswerNotices\(found\.reminder\.owner_id, found\.hash\)\s*\n?\s*\.catch/);
  const db = readFileSync(new URL('../app/appointment-mail-db.ts', import.meta.url), 'utf8');
  // Solo una respuesta nueva o distinta deja el aviso pendiente; el mismo botón dos veces no avisa de nuevo.
  assert.match(db, /notify_pending = CASE WHEN response IS \? THEN notify_pending ELSE 1 END/);
  // Solo un envío aceptado lo saca de pendientes; un error lo deja pendiente con su motivo.
  assert.match(db, /SET notify_pending = 0, notify_error = NULL/);
  assert.match(db, /SET notify_error = \? WHERE token_hash = \?/);
  const mail = readFileSync(new URL('../app/appointment-mail.ts', import.meta.url), 'utf8');
  assert.match(mail, /to: sender\.google_email/);
  assert.match(mail, /se reintenta cada hora/);
  const scheduled = readFileSync(new URL('../app/scheduled.ts', import.meta.url), 'utf8');
  assert.match(scheduled, /appointment-answer-notices/);
});

test('la agenda semanal muestra el canal y la voz lo recibe', () => {
  const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /✓ Confirmó por correo/);
  assert.match(page, /✓ Confirmó por WhatsApp/);
  assert.match(page, /Correo enviado \{sentLabel\(marks\.sent\[event\.id\]\)\} · sin respuesta/);
  const route = readFileSync(new URL('../app/api/appointment-confirmations/route.ts', import.meta.url), 'utf8');
  assert.match(route, /via, hints/);
  const session = readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8');
  assert.match(session, /confirmedVia/);
});

test('con la cita ya confirmada el botón de WhatsApp sigue para recordar la hora, sin pedir otra confirmación', async () => {
  const { confirmationText } = await import('../lib/confirmacion-whatsapp.ts');
  const text = confirmationText({ patientName: 'Ana Prueba', day: '2026-12-10', start: '18:00', confirmed: true, link: 'https://x.cl/?w=abc' });
  assert.match(text, /Su hora está confirmada/);
  assert.ok(!text.includes('https://x.cl'));
  assert.match(confirmationText({ patientName: 'Ana', day: '2026-12-10', start: '18:00' }), /confirma su asistencia/);
  const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /confirmed=\{confirmed\} appointment=\{refOfEventId\(event\.id\)\}/);
  assert.match(page, /if\(!confirmed&&!canMarkConfirmed\(status\)\)return null/);
  const button = readFileSync(new URL('../components/appointment-whatsapp.tsx', import.meta.url), 'utf8');
  assert.match(button, /Recordar hora por WhatsApp/);
  assert.match(button, /if \(confirmed\) return;/);
});

test('con respuesta por los dos canales vale la más reciente, y un estado viejo de WhatsApp no tapa una respuesta nueva por correo', () => {
  const base = { confirmed: { 1: 'x', 2: 'x' }, attendance: { 'cal:1': 'confirmada_whatsapp', 'cal:2': 'confirmada_whatsapp' } };
  const via = confirmationVia({ ...base, byMail: { 1: '2026-12-10T12:00:00Z', 2: '2026-12-10T10:00:00Z' }, byWhatsApp: { 2: '2026-12-10T11:00:00Z' } });
  assert.equal(via[1], 'correo', 'confirmó por correo después de confirmar por WhatsApp');
  assert.equal(via[2], 'whatsapp', 'el WhatsApp es más reciente');
  assert.equal(confirmationVia({ confirmed: { 3: 'x' }, byMail: {}, byWhatsApp: {}, attendance: { 'cal:3': 'confirmada_whatsapp' } })[3], 'whatsapp');
});

test('si WhatsApp reemplaza el «no» del correo, el aviso pendiente al clínico se descarta', () => {
  const db = readFileSync(new URL('../app/whatsapp-answers-db.ts', import.meta.url), 'utf8');
  assert.match(db, /SET response = 'confirmed', responded_at = \?, notify_pending = 0 WHERE/);
});

test('el canal más reciente también cuenta en eventos de Google: la hora de WhatsApp se expone para ids positivos', () => {
  const db = readFileSync(new URL('../app/whatsapp-answers-db.ts', import.meta.url), 'utf8');
  assert.match(db, /confirmedAt\[id\] \?\?= row\.responded_at/);
  assert.match(readFileSync(new URL('../app/api/appointment-confirmations/route.ts', import.meta.url), 'utf8'), /byWhatsApp: whatsapp\.confirmedAt/);
  assert.match(readFileSync(new URL('../app/agenda-signals.ts', import.meta.url), 'utf8'), /byWhatsApp: whatsappAnswers\.confirmedAt/);
  const via = confirmationVia({ confirmed: { 5: 'x' }, byMail: { 5: '2026-12-10T10:00:00Z' }, byWhatsApp: { 5: '2026-12-10T11:00:00Z' }, attendance: { 'cal:5': 'confirmada_whatsapp' } });
  assert.equal(via[5], 'whatsapp');
});
