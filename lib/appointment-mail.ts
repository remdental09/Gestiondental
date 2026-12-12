/** Correo de confirmación de cita: solo fecha, hora y clínica (nunca datos clínicos). Funciones puras, sin red. */
import { agendaForDay, type EventHints, type TodayEvent, type TodayPatient } from "./today-agenda.ts";

export const EMAIL_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/;
export const isValidEmail = (value: string | undefined | null): value is string => !!value && value.length <= 254 && EMAIL_RE.test(value.trim());

const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Sin saltos de línea: evita inyectar encabezados en el correo. */
const header = (text: string) => text.replace(/[\r\n]+/g, " ").trim();

export function whenParts(startAt: string) {
  const when = new Date(startAt);
  const parts = Object.fromEntries(new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Santiago" }).formatToParts(when).map(part => [part.type, part.value]));
  const time = new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Santiago" }).format(when);
  return { day: `${parts.weekday} ${parts.day} de ${parts.month}`, time };
}

export type ReminderInput = { patientName: string; startAt: string; clinicName?: string; confirmUrl: string; declineUrl: string; message?: string };
/** Mensaje o firma del clínico: texto plano, sin saltos raros ni exceso de largo. */
export const cleanMessage = (value: string | null | undefined) => (value ?? "").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 600);

export function reminderEmail(input: ReminderInput): { subject: string; text: string; html: string } {
  const first = header(input.patientName).split(/\s+/)[0] ?? "";
  const { day, time } = whenParts(input.startAt);
  const clinic = header(input.clinicName ?? "");
  const place = clinic ? ` en ${clinic}` : "";
  const note = cleanMessage(input.message);
  const subject = `Confirma tu cita del ${day}${clinic ? ` · ${clinic}` : ""}`;
  const text = [
    `Estimado(a) ${first}:`,
    "",
    `Le recordamos su cita el ${day} a las ${time}${place}.`,
    "",
    `Para confirmar su asistencia: ${input.confirmUrl}`,
    `Si no puede asistir: ${input.declineUrl}`,
    ...(note ? ["", note] : []),
    "",
    "Este es un recordatorio automático de su cita y no contiene información clínica.",
  ].join("\n");
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f3f1f7;font-family:Arial,Helvetica,sans-serif;color:#35343f">
<div style="max-width:520px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:12px;padding:28px;border:1px solid #e6e4ee">
<p style="margin:0 0 12px;font-size:16px">Estimado(a) ${esc(first)}:</p>
<p style="margin:0 0 20px;font-size:16px;line-height:1.5">Le recordamos su cita el <strong>${esc(day)}</strong> a las <strong>${esc(time)}</strong>${esc(place)}.</p>
<p style="margin:0 0 20px"><a href="${esc(input.confirmUrl)}" style="display:inline-block;background:#473a6d;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold">Confirmo mi asistencia</a></p>
<p style="margin:0 0 20px;font-size:14px"><a href="${esc(input.declineUrl)}" style="color:#6b6a7c">No podré asistir</a></p>
${note ? `<p style="margin:0 0 20px;font-size:14px;line-height:1.5">${esc(note).replace(/\n/g, "<br>")}</p>\n` : ""}<p style="margin:0;font-size:12px;color:#6b6a7c">Este es un recordatorio automático de su cita y no contiene información clínica.</p>
</div></div></body></html>`;
  return { subject, text, html };
}

export type AnswerNoticeInput = { patientName: string; startAt: string; answer: "confirmed" | "declined"; respondedAt: string; patientEmail: string };
/** Aviso al clínico, a su propio correo de envío, cuando el paciente responde el correo de confirmación. Solo nombre, fecha y hora. */
export function answerNoticeEmail(input: AnswerNoticeInput): { subject: string; text: string; html: string } {
  const name = header(input.patientName) || "Paciente";
  const { day, time } = whenParts(input.startAt);
  const at = new Intl.DateTimeFormat("es-CL", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" }).format(new Date(input.respondedAt)).replace(",", "");
  const yes = input.answer === "confirmed";
  const subject = yes ? `✓ ${name} confirmó por correo su cita del ${day} a las ${time}` : `✗ ${name} avisó por correo que no asistirá el ${day} a las ${time}`;
  const line = yes
    ? `${name} confirmó por correo su cita del ${day} a las ${time}.`
    : `${name} avisó por correo que no podrá asistir a su cita del ${day} a las ${time}. La hora sigue en la agenda hasta que decidas qué hacer.`;
  const agenda = yes ? "En la agenda quedó «✓ Confirmó por correo»." : "En la agenda quedó «✗ Avisó que no asistirá (por correo)».";
  const text = [line, "", `Respondió el ${at} desde ${header(input.patientEmail)}.`, agenda, "", "Aviso automático de SpeakDent; no contiene información clínica."].join("\n");
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f3f1f7;font-family:Arial,Helvetica,sans-serif;color:#35343f">
<div style="max-width:520px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:12px;padding:28px;border:1px solid #e6e4ee">
<p style="margin:0 0 12px;font-size:18px;font-weight:bold;color:${yes ? "#166534" : "#a43542"}">${yes ? "✓ Cita confirmada por correo" : "✗ No asistirá (aviso por correo)"}</p>
<p style="margin:0 0 16px;font-size:16px;line-height:1.5">${esc(line)}</p>
<p style="margin:0 0 8px;font-size:14px;color:#6b6a7c">Respondió el ${esc(at)} desde ${esc(header(input.patientEmail))}.</p>
<p style="margin:0 0 16px;font-size:14px;color:#6b6a7c">${esc(agenda)}</p>
<p style="margin:0;font-size:12px;color:#6b6a7c">Aviso automático de SpeakDent; no contiene información clínica.</p>
</div></div></body></html>`;
  return { subject, text, html };
}

const b64 = (text: string) => { const bytes = new TextEncoder().encode(text); let bin = ""; for (const byte of bytes) bin += String.fromCharCode(byte); return btoa(bin); };
const wrap76 = (value: string) => value.replace(/(.{76})/g, "$1\r\n");
const base64Url = (text: string) => b64(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const encodedWord = (text: string) => `=?UTF-8?B?${b64(header(text))}?=`;

export type MailAttachment = { filename: string; contentType: string; /** Contenido en base64 estándar. */ base64: string };

/** Mensaje RFC 822 (texto + HTML, con adjuntos opcionales) listo para la API de Gmail (`raw`, base64url). */
export function buildRawMessage(input: { from: string; fromName?: string; to: string; bcc?: string; replyTo?: string; subject: string; text: string; html: string; attachments?: MailAttachment[] }): string {
  if (!isValidEmail(input.from) || !isValidEmail(input.to)) throw new Error("Dirección de correo inválida.");
  const stamp = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const boundary = "gd_" + stamp;
  const mixed = "gm_" + stamp;
  const attachments = input.attachments ?? [];
  const fromName = header(input.fromName ?? "");
  const alternative = [
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(b64(input.text)),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(b64(input.html)),
    `--${boundary}--`,
  ];
  const lines = [
    `From: ${fromName ? `${encodedWord(fromName)} ` : ""}<${input.from.trim()}>`,
    `To: <${input.to.trim()}>`,
    ...(input.bcc && isValidEmail(input.bcc) && input.bcc.trim().toLowerCase() !== input.to.trim().toLowerCase() ? [`Bcc: <${input.bcc.trim()}>`] : []),
    ...(input.replyTo && isValidEmail(input.replyTo) ? [`Reply-To: <${input.replyTo.trim()}>`] : []),
    `Subject: ${encodedWord(input.subject)}`,
    "MIME-Version: 1.0",
    ...(attachments.length
      ? [`Content-Type: multipart/mixed; boundary="${mixed}"`, "", `--${mixed}`, `Content-Type: multipart/alternative; boundary="${boundary}"`, "", ...alternative,
        ...attachments.flatMap(file => {
          const name = header(file.filename).replace(/["\\]/g, "");
          return [`--${mixed}`, `Content-Type: ${file.contentType}; name="${encodedWord(name)}"`, `Content-Disposition: attachment; filename="${encodedWord(name)}"`, "Content-Transfer-Encoding: base64", "", wrap76(file.base64)];
        }),
        `--${mixed}--`]
      : [`Content-Type: multipart/alternative; boundary="${boundary}"`, "", ...alternative]),
    "",
  ];
  return base64Url(lines.join("\r\n"));
}

export type ReminderCandidate<E extends TodayEvent, P extends TodayPatient> = { event: E; patient: P; email: string };

/** Citas de un día a las que corresponde enviar recordatorio: con ficha reconocida, correo válido, sin confirmar y sin envío previo. */
export function selectReminders<E extends TodayEvent, P extends TodayPatient>(input: {
  events: E[]; patients: P[]; hints?: EventHints; day: string; confirmedEventIds: Set<number>; alreadySent: Set<string>;
}): ReminderCandidate<E, P>[] {
  const out: ReminderCandidate<E, P>[] = [];
  const agenda = agendaForDay(input.events, input.patients, input.day, input.hints ?? {});
  // Una cita creada en la aplicación (id negativo) que ya está como evento de Google a esa hora se avisa por el evento: un solo correo.
  const slot = (patientId: number, startAt: string) => `${patientId}|${startAt.slice(0, 16)}`;
  const inCalendar = new Set(agenda.flatMap(({ event, patient }) => event.id > 0 && patient ? [slot(patient.id, event.startAt)] : []));
  for (const { event, patient } of agenda) {
    if (!patient || !isValidEmail(patient.email)) continue;
    if (event.id < 0 && inCalendar.has(slot(patient.id, event.startAt))) continue;
    if (input.confirmedEventIds.has(event.id)) continue;
    if (input.alreadySent.has(`${event.id}|${event.startAt}`)) continue;
    out.push({ event, patient, email: patient.email.trim() });
  }
  return out;
}

/** ¿Toca enviar ahora? Desde la hora elegida (hora de Chile) y hasta las 20:00, para no mandar correos de noche. */
export function isSendWindow(now: Date, sendHour: number): boolean {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "America/Santiago" }).format(now)) % 24;
  return hour >= sendHour && hour < 20;
}

export type BudgetEmailInput = { patientName: string; clinicName?: string; professionalName?: string; title: string; isAlternative?: boolean; message?: string };
/** Correo que acompaña al PDF del presupuesto: breve, sin datos clínicos en el cuerpo (el detalle va en el adjunto). */
export function budgetEmail(input: BudgetEmailInput): { subject: string; text: string; html: string } {
  const first = header(input.patientName).split(/\s+/)[0] ?? "";
  const clinic = header(input.clinicName ?? "");
  const what = input.isAlternative ? "alternativa de tratamiento" : "plan de tratamiento";
  const who = header(input.professionalName ?? "");
  const note = cleanMessage(input.message);
  const subject = `Su ${what}${clinic ? ` · ${clinic}` : ""}`;
  const text = [
    `Estimado(a) ${first}:`,
    "",
    `Adjuntamos en PDF su ${what}${clinic ? ` de ${clinic}` : ""}.`,
    "Si tiene dudas, responda a este correo o consulte en su próxima cita.",
    ...(note ? ["", note] : []),
    "",
    who ? `Saludos cordiales,\n${who}` : "Saludos cordiales.",
  ].join("\n");
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f3f1f7;font-family:Arial,Helvetica,sans-serif;color:#35343f">
<div style="max-width:520px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:12px;padding:28px;border:1px solid #e6e4ee">
<p style="margin:0 0 12px;font-size:16px">Estimado(a) ${esc(first)}:</p>
<p style="margin:0 0 16px;font-size:16px;line-height:1.5">Adjuntamos en PDF su <strong>${esc(what)}</strong>${clinic ? ` de ${esc(clinic)}` : ""}.</p>
<p style="margin:0 0 20px;font-size:14px;line-height:1.5">Si tiene dudas, responda a este correo o consulte en su próxima cita.</p>
${note ? `<p style="margin:0 0 20px;font-size:14px;line-height:1.5">${esc(note).replace(/\n/g, "<br>")}</p>\n` : ""}<p style="margin:0;font-size:14px;color:#6b6a7c">${who ? `Saludos cordiales,<br>${esc(who)}` : "Saludos cordiales."}</p>
</div></div></body></html>`;
  return { subject, text, html };
}

export type DocumentEmailInput = { patientName: string; clinicName?: string; doctorName?: string; kind?: string; folio?: string };
const DOCUMENT_EMAIL_NAME: Record<string, string> = { consentimiento: "consentimiento informado", orden: "orden médica", certificado: "certificado médico", receta_magistral: "receta magistral" };

/** Correo con el PDF de una receta o consentimiento emitido. */
export function documentEmail(input: DocumentEmailInput): { subject: string; text: string; html: string } {
  const first = header(input.patientName).split(/\s+/)[0] ?? "";
  const clinic = header(input.clinicName ?? "");
  const who = header(input.doctorName ?? "");
  const what = DOCUMENT_EMAIL_NAME[input.kind ?? ""] ?? "receta médica";
  const folio = /^\d+$/.test(input.folio ?? "") ? ` · Folio ${input.folio}` : "";
  const subject = `Su ${what}${folio}${clinic ? ` · ${clinic}` : ""}`;
  const text = [`Estimado(a) ${first}:`, "", `Adjuntamos en PDF su ${what}${clinic ? ` de ${clinic}` : ""}.`, "Puede verificar su autenticidad escaneando el código QR del documento.", "", who ? `Saludos cordiales,\n${who}` : "Saludos cordiales."].join("\n");
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f3f1f7;font-family:Arial,Helvetica,sans-serif;color:#35343f">
<div style="max-width:520px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:12px;padding:28px;border:1px solid #e6e4ee">
<p style="margin:0 0 12px;font-size:16px">Estimado(a) ${esc(first)}:</p>
<p style="margin:0 0 16px;font-size:16px;line-height:1.5">Adjuntamos en PDF su <strong>${esc(what)}</strong>${clinic ? ` de ${esc(clinic)}` : ""}.</p>
<p style="margin:0 0 20px;font-size:14px;line-height:1.5">Puede verificar su autenticidad escaneando el código QR del documento.</p>
<p style="margin:0;font-size:14px;color:#6b6a7c">${who ? `Saludos cordiales,<br>${esc(who)}` : "Saludos cordiales."}</p>
</div></div></body></html>`;
  return { subject, text, html };
}

export type SignRequestEmailInput = { patientName: string; clinicName?: string; doctorName?: string; url: string; hours: number };

/** Correo con el botón «Revisar y firmar»: abre la página donde el paciente lee, firma con el dedo y envía. */
export function signRequestEmail(input: SignRequestEmailInput): { subject: string; text: string; html: string } {
  const first = header(input.patientName).split(/\s+/)[0] ?? "";
  const clinic = header(input.clinicName ?? "");
  const who = header(input.doctorName ?? "");
  const subject = `Consentimiento informado para firmar${clinic ? ` · ${clinic}` : ""}`;
  const text = [`Estimado(a) ${first}:`, "", `Le enviamos${clinic ? ` desde ${clinic}` : ""} su consentimiento informado para que lo lea y lo firme desde su teléfono.`, `Abra este enlace personal (sirve una sola vez y vence en ${input.hours} horas):`, input.url, "", who ? `Saludos cordiales,\n${who}` : "Saludos cordiales."].join("\n");
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f3f1f7;font-family:Arial,Helvetica,sans-serif;color:#35343f">
<div style="max-width:520px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:12px;padding:28px;border:1px solid #e6e4ee">
<p style="margin:0 0 12px;font-size:16px">Estimado(a) ${esc(first)}:</p>
<p style="margin:0 0 20px;font-size:16px;line-height:1.5">Le enviamos${clinic ? ` desde ${esc(clinic)}` : ""} su <strong>consentimiento informado</strong> para que lo lea y lo firme con el dedo desde su teléfono.</p>
<p style="margin:0 0 20px;text-align:center"><a href="${esc(input.url)}" style="display:inline-block;background:#473a6d;color:#fff;text-decoration:none;font-weight:bold;font-size:16px;padding:14px 26px;border-radius:8px">Revisar y firmar</a></p>
<p style="margin:0 0 20px;font-size:13px;line-height:1.5;color:#6b6a7c">El enlace es personal, sirve una sola vez y vence en ${input.hours} horas. Al firmar, recibirá una copia en PDF en este mismo correo.</p>
<p style="margin:0;font-size:14px;color:#6b6a7c">${who ? `Saludos cordiales,<br>${esc(who)}` : "Saludos cordiales."}</p>
</div></div></body></html>`;
  return { subject, text, html };
}

export type SignedCopyEmailInput = { patientName: string; clinicName?: string; doctorName?: string; code: string };

/** Correo con la copia firmada en PDF, enviado al paciente apenas firma. */
export function signedCopyEmail(input: SignedCopyEmailInput): { subject: string; text: string; html: string } {
  const first = header(input.patientName).split(/\s+/)[0] ?? "";
  const clinic = header(input.clinicName ?? "");
  const who = header(input.doctorName ?? "");
  const code = header(input.code);
  const subject = `Copia de su consentimiento informado firmado${clinic ? ` · ${clinic}` : ""}`;
  const text = [`Estimado(a) ${first}:`, "", `Recibimos su firma. Adjuntamos en PDF su consentimiento informado firmado${clinic ? ` de ${clinic}` : ""}.`, code ? `Código de verificación de la firma: ${code}` : "", "", who ? `Saludos cordiales,\n${who}` : "Saludos cordiales."].filter((line, index, all) => line || all[index - 1] !== "").join("\n");
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f3f1f7;font-family:Arial,Helvetica,sans-serif;color:#35343f">
<div style="max-width:520px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:12px;padding:28px;border:1px solid #e6e4ee">
<p style="margin:0 0 12px;font-size:16px">Estimado(a) ${esc(first)}:</p>
<p style="margin:0 0 16px;font-size:16px;line-height:1.5">Recibimos su firma. Adjuntamos en PDF su <strong>consentimiento informado firmado</strong>${clinic ? ` de ${esc(clinic)}` : ""}.</p>
${code ? `<p style="margin:0 0 20px;font-size:14px;line-height:1.5">Código de verificación de la firma: <strong style="font-family:monospace">${esc(code)}</strong></p>\n` : ""}<p style="margin:0;font-size:14px;color:#6b6a7c">${who ? `Saludos cordiales,<br>${esc(who)}` : "Saludos cordiales."}</p>
</div></div></body></html>`;
  return { subject, text, html };
}

export type IntakeReceiptEmailInput = { patientName: string; clinicName?: string; receivedAt: string };

/** Acuse de recibo al paciente cuando envía su preingreso y declaración de salud: solo nombre, clínica y fecha (nunca sus respuestas). */
export function intakeReceiptEmail(input: IntakeReceiptEmailInput): { subject: string; text: string; html: string } {
  const first = header(input.patientName).split(/\s+/)[0] ?? "";
  const clinic = header(input.clinicName ?? "");
  const { day, time } = whenParts(input.receivedAt);
  const subject = `Recibimos tu declaración de salud${clinic ? ` · ${clinic}` : ""}`;
  const line = `Recibimos correctamente tus datos de ingreso y tu declaración de salud${clinic ? ` en ${clinic}` : ""} el ${day} a las ${time}.`;
  const next = "La clínica los revisará y los agregará a tu ficha. En la consulta, el cirujano dentista confirmará contigo tus antecedentes.";
  const foot = "Este es un aviso automático de recepción y no contiene información clínica. Si no completaste este formulario, puedes ignorar este correo.";
  const text = [`Hola ${first}:`, "", line, "", next, "", foot].join("\n");
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f3f1f7;font-family:Arial,Helvetica,sans-serif;color:#35343f">
<div style="max-width:520px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:12px;padding:28px;border:1px solid #e6e4ee">
<p style="margin:0 0 12px;font-size:16px">Hola ${esc(first)}:</p>
<p style="margin:0 0 16px;font-size:16px;line-height:1.5">Recibimos correctamente tus <strong>datos de ingreso y tu declaración de salud</strong>${clinic ? ` en ${esc(clinic)}` : ""} el <strong>${esc(day)}</strong> a las <strong>${esc(time)}</strong>.</p>
<p style="margin:0 0 20px;font-size:15px;line-height:1.5">${esc(next)}</p>
<p style="margin:0;font-size:12px;color:#6b6a7c">${esc(foot)}</p>
</div></div></body></html>`;
  return { subject, text, html };
}
