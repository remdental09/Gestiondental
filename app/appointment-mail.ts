import { chileDay } from "@/lib/chile-day";
import { answerNoticeEmail, buildRawMessage, isSendWindow, reminderEmail, selectReminders, whenParts } from "@/lib/appointment-mail";
import { nextDay, patientForEvent, type TodayEvent, type TodayPatient } from "@/lib/today-agenda";
import { isValidEmail } from "@/lib/appointment-mail";
import { loadHints } from "@/app/calendar-hints-db";
import { loadAttendance } from "@/app/attendance-db";
import { appointmentsAsEvents } from "@/lib/appointment-events";
import { canMarkConfirmed } from "@/lib/confirmacion-whatsapp";
import { loadProfile } from "@/app/clinician-profile-db";
import { deleteReminder, markNotice, pendingNotices, ensureMailTables, getSender, insertReminder, replaceReminder, listEnabledSenders, mailDb, recordRun, sentKeys, type MailSender } from "@/app/appointment-mail-db";
import { sendMailWithSender } from "@/app/drive-oauth";

const MAX_PER_RUN = 30;

const base64Url = (bytes: Uint8Array) => { let bin = ""; for (const byte of bytes) bin += String.fromCharCode(byte); return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
export async function hashToken(token: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
const newToken = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));

type EventRow = TodayEvent;
type PatientRow = TodayPatient & { email: string };

/** Envía los recordatorios pendientes de las citas de mañana. Cada cita recibe un solo correo, y solo si el clínico lo activó. */
export async function runReminderCycle(options: { ownerId?: string; now?: Date; force?: boolean } = {}) {
  const now = options.now ?? new Date();
  const senders = options.ownerId ? [await getSender(options.ownerId)].filter((s): s is MailSender => !!s && s.enabled === 1) : await listEnabledSenders();
  const out: Array<{ ownerId: string; sent: number; detail: string }> = [];
  for (const sender of senders.slice(0, 50)) {
    if (!options.force && !isSendWindow(now, sender.send_hour)) { out.push({ ownerId: sender.owner_id, sent: 0, detail: "fuera de horario" }); continue; }
    try {
      const result = await remindersFor(sender, now);
      await recordRun(sender.owner_id, result.detail);
      out.push({ ownerId: sender.owner_id, sent: result.sent, detail: result.detail });
    } catch (error) {
      const detail = error instanceof Error ? error.message.slice(0, 200) : "error";
      await recordRun(sender.owner_id, "Error: " + detail).catch(() => undefined);
      out.push({ ownerId: sender.owner_id, sent: 0, detail });
    }
  }
  return out;
}

async function remindersFor(sender: MailSender, now: Date) {
  const { candidates, profile } = await candidatesFor(sender, now);
  return sendCandidates(sender, candidates, profile);
}

/** Citas de mañana con paciente reconocido, correo en la ficha, sin confirmar y sin correo enviado. */
async function candidatesFor(sender: MailSender, now: Date) {
  const db = mailDb();
  if (!db) throw new Error("La base de datos no está disponible.");
  await ensureMailTables(db);
  const owner = sender.owner_id;
  const day = nextDay(chileDay(now.toISOString()));
  const from = new Date(`${day}T00:00:00Z`); from.setUTCDate(from.getUTCDate() - 1);
  const to = new Date(`${day}T00:00:00Z`); to.setUTCDate(to.getUTCDate() + 2);
  const [events, patients, hints, confirmed, sent, profile] = await Promise.all([
    db.prepare("SELECT id, title, start_at AS startAt, end_at AS endAt, status, all_day AS allDay, patient_id AS patientId FROM calendar_events WHERE owner_id = ? AND start_at >= ? AND start_at < ?").bind(owner, from.toISOString(), to.toISOString()).all<Omit<EventRow, "allDay"> & { allDay: number }>(),
    db.prepare("SELECT id, name, rut, phone, email FROM patients WHERE owner_id = ?").bind(owner).all<PatientRow>(),
    loadHints(owner).catch(() => ({})),
    db.prepare("SELECT event_id FROM appointment_confirmations WHERE owner_id = ?").bind(owner).all<{ event_id: number }>().catch(() => ({ results: [] as Array<{ event_id: number }> })),
    sentKeys(owner),
    loadProfile(owner).catch(() => null),
  ]);
  const calendar = events.results.map(row => ({ ...row, allDay: Boolean(row.allDay) }));
  const own = await ownEventsFor(db, owner, day, patients.results, calendar.filter(event => event.status === "confirmed"));
  const attendance = await loadAttendance(owner);
  // A una cita cancelada o reagendada en la aplicación no se le pide confirmar.
  const active = calendar.filter(event => !["cancelada", "reagendada"].includes(attendance[`cal:${event.id}`] ?? ""));
  const candidates = selectReminders({
    events: [...active, ...own],
    patients: patients.results, hints, day,
    confirmedEventIds: new Set(confirmed.results.map(row => row.event_id)), alreadySent: sent,
  });
  return { candidates, profile };
}

type OwnRow = { id: number; patientId: number; day: string; time: string; reason: string; minutes?: number | null };
const OWN_COLUMNS = "SELECT id, patient_id AS patientId, day, time, reason, minutes FROM appointments WHERE owner_id = ?";

/** Citas del día creadas en la aplicación que no están en Google Calendar y siguen por confirmar (id de agenda negativo). */
async function ownEventsFor(db: NonNullable<ReturnType<typeof mailDb>>, owner: string, day: string, patients: PatientRow[], calendar: EventRow[]): Promise<EventRow[]> {
  const [rows, linked, attendance] = await Promise.all([
    db.prepare(OWN_COLUMNS + " AND day = ?").bind(owner, day).all<OwnRow>(),
    // Las que ya tienen su evento en Google van por ese evento; las borradas allá no se avisan. Sin Google conectado no hay tabla de enlace.
    db.prepare("SELECT g.appointment_id AS id FROM appointment_google_events g WHERE g.owner_id = ? AND (g.google_status = 'cancelled' OR EXISTS (SELECT 1 FROM calendar_events e WHERE e.owner_id = g.owner_id AND e.calendar_id = g.calendar_id AND e.google_event_id = g.event_id AND e.status = 'confirmed'))").bind(owner).all<{ id: number }>().catch(() => ({ results: [] as Array<{ id: number }> })),
    loadAttendance(owner),
  ]);
  const skip = new Set(linked.results.map(row => row.id));
  const open = rows.results.filter(row => !skip.has(row.id) && canMarkConfirmed(attendance[`app:${row.id}`] ?? "agendada"))
    .map(row => ({ ...row, minutes: row.minutes ?? undefined }));
  return appointmentsAsEvents(open, id => patients.find(patient => patient.id === id)?.name || "Paciente", calendar);
}

/** La cita elegida a mano: evento de Google (id positivo) o cita creada en la aplicación (id negativo). */
async function eventForMail(db: NonNullable<ReturnType<typeof mailDb>>, ownerId: string, eventId: number): Promise<EventRow | null> {
  if (eventId > 0) return db.prepare("SELECT id, title, start_at AS startAt, end_at AS endAt, status, all_day AS allDay, patient_id AS patientId FROM calendar_events WHERE owner_id = ? AND id = ?").bind(ownerId, eventId).first<EventRow>();
  const row = await db.prepare(OWN_COLUMNS + " AND id = ?").bind(ownerId, -eventId).first<OwnRow>();
  if (!row) return null;
  const status = (await loadAttendance(ownerId))[`app:${row.id}`];
  if (status === "cancelada" || status === "reagendada") return null;
  return appointmentsAsEvents([{ ...row, minutes: row.minutes ?? undefined }], () => "Paciente", [])[0] ?? null;
}

async function sendCandidates(sender: MailSender, candidates: Awaited<ReturnType<typeof candidatesFor>>["candidates"], profile: Awaited<ReturnType<typeof candidatesFor>>["profile"]) {
  const owner = sender.owner_id;
  let sentCount = 0, failed = 0;
  let lastError = "";
  for (const item of candidates.slice(0, MAX_PER_RUN)) {
    const token = newToken();
    const hash = await hashToken(token);
    if (!(await insertReminder(owner, item.event.id, item.event.startAt, hash, item.email))) continue;
    try {
      const link = (answer: "si" | "no") => `${sender.base_url}/api/confirmar?t=${token}&a=${answer}`;
      const mail = reminderEmail({ patientName: item.patient.name, startAt: item.event.startAt, clinicName: profile?.clinicName, confirmUrl: link("si"), declineUrl: link("no"), message: sender.custom_message ?? undefined });
      await sendMailWithSender(sender, buildRawMessage({ from: sender.google_email, fromName: profile?.clinicName || undefined, to: item.email, replyTo: sender.google_email, ...mail }));
      sentCount++;
    } catch (error) {
      failed++;
      lastError = error instanceof Error ? error.message : "error";
      await deleteReminder(owner, item.event.id, item.event.startAt); // se reintenta en la próxima revisión
      if (/Gmail API|venció|rechazada/.test(lastError)) break; // un fallo de cuenta se repetiría con cada correo
    }
  }
  const pending = Math.max(0, candidates.length - sentCount - failed);
  const detail = candidates.length === 0 ? "Sin recordatorios pendientes para mañana." : `Enviados ${sentCount}${failed ? `, con error ${failed} (${lastError.slice(0, 120)})` : ""}${pending ? `, pendientes ${pending}` : ""}.`;
  return { sent: sentCount, detail };
}

/** A quién iría el correo manual de una cita: paciente reconocido, su correo y la hora. Lanza un error claro si no se puede. */
async function manualTarget(ownerId: string, eventId: number, past = false) {
  const sender = await getSender(ownerId);
  if (!sender) throw new Error("Primero conecta el correo de envío.");
  const db = mailDb();
  if (!db) throw new Error("La base de datos no está disponible.");
  await ensureMailTables(db);
  const event = await eventForMail(db, ownerId, eventId);
  if (!event || event.status !== "confirmed") throw new Error("No encontré esa cita en la agenda.");
  const end = Date.parse(event.endAt);
  if (!Number.isFinite(end) || event.allDay) throw new Error("La cita no tiene un horario válido.");
  if ((end <= Date.now()) !== past) throw new Error(past ? "La cita cambió. Revisa el horario." : "Esa cita ya pasó. Activa el envío desde la agenda.");
  if (past && eventId > 0) {
    const status = (await loadAttendance(ownerId))[`cal:${eventId}`];
    if (status === "cancelada" || status === "reagendada") throw new Error("La cita está cancelada o reagendada.");
  }
  const [patients, hints, profile] = await Promise.all([
    db.prepare("SELECT id, name, rut, phone, email FROM patients WHERE owner_id = ?").bind(ownerId).all<PatientRow>(),
    loadHints(ownerId).catch(() => ({} as Record<number, string>)),
    loadProfile(ownerId).catch(() => null),
  ]);
  const patient = patientForEvent({ ...event, allDay: Boolean(event.allDay) }, patients.results, (hints as Record<number, string>)[event.id]);
  if (!patient) throw new Error("No reconozco la ficha del paciente de esta cita. Escribe su nombre completo en la cita o su correo.");
  if (!isValidEmail(patient.email)) throw new Error(`La ficha de ${patient.name} no tiene correo electrónico. Agrégalo en «Editar datos».`);
  return { sender, event, patient, email: patient.email.trim(), profile };
}

/** Vista previa para que el clínico vea a quién le enviará el correo antes de hacerlo. */
export async function previewReminder(ownerId: string, eventId: number, past = false) {
  const { event, patient, email, sender } = await manualTarget(ownerId, eventId, past);
  const { day, time } = whenParts(event.startAt);
  const previous = await mailDb()?.prepare("SELECT sent_at, response FROM appointment_reminders WHERE owner_id = ? AND event_id = ? AND start_at = ?").bind(ownerId, event.id, event.startAt).first<{ sent_at: string; response: string | null }>();
  return { past, eventId: event.id, patientId: patient.id, startAt: event.startAt, patientName: patient.name, email, day, time, from: sender.google_email, previousSentAt: previous?.sent_at ?? null, previousResponse: previous?.response ?? null };
}

/** Envía ya el correo de una cita (de cualquier día) con enlaces reales: al responder, la cita queda marcada en la agenda.
 * toSelf: llega al correo de envío del clínico (prueba) en vez del paciente. */
export type AppointmentMailExpectation = { patientId: number; startAt: string; email: string; from: string; previousSentAt: string | null };
export async function sendReminderNow(ownerId: string, eventId: number, toSelf = false, resend?: { previousSentAt: string }, expected?: AppointmentMailExpectation, past = false): Promise<string> {
  if (past && (!expected || toSelf)) throw new Error("Abre la vista previa desde la agenda antes de enviar.");
  const { sender, event, patient, email, profile } = await manualTarget(ownerId, eventId, past);
  const previous = await mailDb()?.prepare("SELECT sent_at FROM appointment_reminders WHERE owner_id = ? AND event_id = ? AND start_at = ?").bind(ownerId, event.id, event.startAt).first<{ sent_at: string }>();
  if (expected && (expected.patientId !== patient.id || expected.startAt !== event.startAt || expected.email !== email ||
      expected.from !== sender.google_email || expected.previousSentAt !== (previous?.sent_at ?? null))) {
    throw new Error("La cita o el destinatario cambió. Revisa los datos antes de enviar.");
  }
  if (!toSelf && previous && (!resend || resend.previousSentAt !== previous.sent_at)) throw new Error("Ya se envió un correo para esta cita. Revisa el destinatario y autoriza expresamente el reenvío.");
  if (!toSelf && !previous && resend) throw new Error("El estado del correo cambió. Vuelve a abrir la vista previa.");
  const to = toSelf ? sender.google_email : email;
  const token = newToken();
  // El correo conserva su plantilla. El token tardío nunca es canjeable, incluso si cambia la hora de fin.
  const hash = (past ? "expired:" : "") + await hashToken(token);
  const link = (answer: "si" | "no") => `${sender.base_url}/api/confirmar?t=${token}&a=${answer}`;
  const mail = reminderEmail({ patientName: patient.name, startAt: event.startAt, clinicName: profile?.clinicName, confirmUrl: link("si"), declineUrl: link("no"), message: sender.custom_message ?? undefined });
  await sendMailWithSender(sender, buildRawMessage({ from: sender.google_email, fromName: profile?.clinicName || undefined, to, replyTo: sender.google_email, ...mail, subject: (toSelf ? "[Prueba] " : "") + mail.subject }));
  // Gmail aceptó el mensaje. Ahora registramos el enlace sin borrar el anterior si Gmail falló.
  try { await replaceReminder(ownerId, event.id, event.startAt, hash, to, past); }
  catch { throw new Error("Gmail aceptó el mensaje, pero no se pudo registrar el envío. Revisa la cita antes de volver a enviar."); }
  return toSelf ? `Prueba con la cita real de ${patient.name} (sus botones sí la confirman)` : `Correo enviado a ${patient.name} (${to})`;
}

/** Correo de prueba a la propia cuenta de envío. Si mañana hay una cita que recibirá correo, la prueba muestra ese paciente y esa hora
 * (pero llega solo al clínico); sus botones abren la página de agradecimiento sin registrar ninguna respuesta. */
export async function sendTestMail(ownerId: string) {
  const sender = await getSender(ownerId);
  if (!sender) throw new Error("Primero conecta el correo de envío.");
  const found = await candidatesFor(sender, new Date()).catch(() => null);
  const sample = found?.candidates[0];
  const profile = found?.profile ?? await loadProfile(ownerId).catch(() => null);
  // Con una cita real, la prueba lleva enlaces reales: confirmar desde la prueba marca la cita, para probar todo el circuito.
  if (sample) return sendReminderNow(ownerId, sample.event.id, true);
  const mail = reminderEmail({
    patientName: "Paciente de prueba",
    startAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
    clinicName: profile?.clinicName,
    confirmUrl: `${sender.base_url}/api/confirmar?prueba=si`, declineUrl: `${sender.base_url}/api/confirmar?prueba=no`,
    message: sender.custom_message ?? undefined,
  });
  await sendMailWithSender(sender, buildRawMessage({ from: sender.google_email, fromName: profile?.clinicName || undefined, to: sender.google_email, ...mail, subject: "[Prueba] " + mail.subject }));
  return "Prueba con datos de ejemplo (mañana no hay citas pendientes con correo en la ficha)";
}

/** Nombre que se ve en la agenda para la cita del correo: ficha de la cita propia o del evento de Google, o el título del evento. */
async function patientNameOf(ownerId: string, eventId: number): Promise<string> {
  const db = mailDb();
  if (!db) return "";
  const row = eventId < 0
    ? await db.prepare("SELECT p.name AS name FROM appointments a LEFT JOIN patients p ON p.id = a.patient_id AND p.owner_id = a.owner_id WHERE a.owner_id = ? AND a.id = ?").bind(ownerId, -eventId).first<{ name: string | null }>()
    : await db.prepare("SELECT COALESCE(p.name, e.title) AS name FROM calendar_events e LEFT JOIN patients p ON p.id = e.patient_id AND p.owner_id = e.owner_id WHERE e.owner_id = ? AND e.id = ?").bind(ownerId, eventId).first<{ name: string | null }>();
  return row?.name ?? "";
}

/** Avisa al clínico, en su propio correo de envío (el mismo que mandó la confirmación), las respuestas de pacientes pendientes.
 * Una sola vez por respuesta: si Gmail falla, el aviso sigue pendiente, se reintenta cada hora y el error queda en el estado
 * del correo de envío (Configuración). Con tokenHash, solo la respuesta recién recibida. */
export async function sendAnswerNotices(ownerId: string | null = null, tokenHash?: string) {
  const out = { sent: 0, failed: 0 };
  const senders = new Map<string, MailSender | null>();
  for (const notice of await pendingNotices(ownerId, tokenHash)) {
    if (!senders.has(notice.owner_id)) senders.set(notice.owner_id, await getSender(notice.owner_id).catch(() => null));
    const sender = senders.get(notice.owner_id);
    if (!sender || !isValidEmail(sender.google_email)) continue; // sin correo de envío no hay a dónde avisar; queda pendiente
    const answer = notice.response === "declined" ? "declined" : "confirmed";
    try {
      const patientName = await patientNameOf(notice.owner_id, notice.event_id).catch(() => "");
      const mail = answerNoticeEmail({ patientName, startAt: notice.start_at, answer, respondedAt: notice.responded_at ?? new Date().toISOString(), patientEmail: notice.to_email });
      await sendMailWithSender(sender, buildRawMessage({ from: sender.google_email, fromName: "SpeakDent", to: sender.google_email, ...mail }));
      await markNotice(notice.token_hash, answer, null);
      out.sent++;
    } catch (error) {
      const detail = error instanceof Error ? error.message : "error";
      out.failed++;
      await markNotice(notice.token_hash, answer, detail).catch(() => undefined);
      await recordRun(notice.owner_id, "Error al avisarte una respuesta de paciente (se reintenta cada hora): " + detail.slice(0, 160)).catch(() => undefined);
    }
  }
  return out;
}
