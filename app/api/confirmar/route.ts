// Página PÚBLICA a la que llega el paciente desde su correo («t») o desde el mensaje de WhatsApp («w»). No usa la sesión del clínico: solo un enlace secreto por cita.
// En Cloudflare Access debe haber una política «Bypass» para esta ruta (/api/confirmar).
import { hashToken, notifyClinicianOfAnswer } from "@/app/appointment-mail";
import { reminderByHash, setResponse } from "@/app/appointment-mail-db";
import { setConfirmation } from "@/app/appointment-confirmations-db";
import { loadProfile } from "@/app/clinician-profile-db";
import { closeAnswers, openAnswerLink, recordAnswer, findAppointment, isOpenStatus } from "@/app/whatsapp-answers-db";
import { setAttendance } from "@/app/attendance-db";
import { whenParts } from "@/lib/appointment-mail";
import { ANSWER_TOKEN } from "@/lib/enlace-confirmacion";
import { env } from "cloudflare:workers";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const page = (title: string, body: string, status = 200) => new Response(
  `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title></head>` +
  `<body style="margin:0;background:#f9f4ef;font-family:Arial,Helvetica,sans-serif;color:#37353e"><div style="max-width:460px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:12px;padding:28px;border:1px solid #efe9e3">${body}</div></div></body></html>`,
  { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "same-origin", "X-Robots-Tag": "noindex" } });
const notFound = () => page("Enlace no válido", "<h1 style=\"font-size:20px;margin:0 0 8px\">Este enlace no es válido</h1><p style=\"margin:0\">Puede haber vencido o la cita cambió. Comunícate con la clínica para confirmar tu hora.</p>", 404);

async function resolve(token: string) {
  if (!/^[A-Za-z0-9_-]{30,80}$/.test(token)) return null;
  const hash = await hashToken(token);
  const reminder = await reminderByHash(hash);
  if (!reminder) return null;
  // Cita creada en la aplicación (id negativo): mismas condiciones, sobre la cita de la ficha.
  if (reminder.event_id < 0) {
    const own = await findAppointment(reminder.owner_id, { source: "app", refId: -reminder.event_id });
    if (!own || own.cancelled || own.startAt !== reminder.start_at || !isOpenStatus(own.status) || Date.parse(own.endAt) < Date.now()) return null;
    const profile = await loadProfile(reminder.owner_id).catch(() => null);
    return { hash, reminder, own, clinic: profile?.clinicName || "" };
  }
  const db = (env as unknown as { DB?: { prepare(sql: string): { bind(...v: unknown[]): { first<T>(): Promise<T | null> } } } }).DB;
  const event = await db?.prepare("SELECT start_at, end_at, status FROM calendar_events WHERE id = ? AND owner_id = ?").bind(reminder.event_id, reminder.owner_id).first<{ start_at: string; end_at: string; status: string }>();
  // La cita debe seguir existiendo, a la misma hora y sin haber pasado.
  if (!event || event.status !== "confirmed" || event.start_at !== reminder.start_at || new Date(event.end_at).getTime() < Date.now()) return null;
  const profile = await loadProfile(reminder.owner_id).catch(() => null);
  return { hash, reminder, own: null, clinic: profile?.clinicName || "" };
}

const thanks = (answer: "si" | "no", clinic: string, test = false) => {
  const note = test ? "<p style=\"margin:16px 0 0;font-size:12px;color:#6e6b7b\">(Correo de prueba: no se registró ninguna respuesta.)</p>" : "";
  const from = clinic ? ` ${esc(clinic)}` : "";
  return answer === "si"
    ? page("Cita confirmada", `<h1 style="font-size:20px;margin:0 0 8px">¡Muchas gracias! Su cita quedó confirmada ✔</h1><p style="margin:0">Le esperamos.${from ? ` Atentamente,${from}.` : ""}</p>${note}`)
    : page("Aviso recibido", `<h1 style="font-size:20px;margin:0 0 8px">Muchas gracias por avisar</h1><p style="margin:0">Registramos que no podrá asistir. Nos pondremos en contacto para reagendar su hora.</p>${note}`);
};

const button = (field: "t" | "w", token: string, answer: string, label: string, primary: boolean) => `<form method="post" style="margin:0 0 10px"><input type="hidden" name="${field}" value="${esc(token)}"><input type="hidden" name="a" value="${answer}"><button style="width:100%;padding:14px;border-radius:8px;font-size:16px;font-weight:bold;cursor:pointer;${primary ? "background:#594775;color:#fff;border:0" : "background:#fff;color:#594775;border:1px solid #c0bcce"}">${label}</button></form>`;
const heading = (clinic: string, startAt: string) => { const { day, time } = whenParts(startAt); return `<h1 style="font-size:20px;margin:0 0 8px">Su cita${clinic ? ` en ${esc(clinic)}` : ""}</h1><p style="font-size:18px;margin:0 0 20px"><strong>${esc(day)}</strong> a las <strong>${esc(time)}</strong></p>`; };

/** Enlace de WhatsApp: la respuesta se registra solo cuando el paciente toca un botón (abrirlo o previsualizarlo no hace nada). */
async function resolveWhatsApp(token: string) {
  if (!ANSWER_TOKEN.test(token)) return null;
  const found = await openAnswerLink(await hashToken(token));
  if (!found) return null;
  const profile = await loadProfile(found.link.owner_id).catch(() => null);
  return { ...found, clinic: profile?.clinicName || "" };
}

async function showWhatsApp(token: string) {
  const found = await resolveWhatsApp(token);
  if (!found) return notFound();
  const previous = found.link.response ? `<p style="margin:0 0 16px;font-size:14px;color:#6e6b7b">Ya respondió: <strong>${found.link.response === "confirmed" ? "confirmó su hora" : "avisó que no asistirá"}</strong>. Puede cambiar su respuesta.</p>` : "";
  return page("Confirme o anule su cita", heading(found.clinic, found.appointment.startAt) + previous + button("w", token, "si", "Confirmar mi hora", true) + button("w", token, "no", "Anular mi hora", false));
}

// El GET muestra la cita con los botones. «Confirmo» se envía solo al abrir la página (en un navegador real) y el paciente ve el agradecimiento;
// «No podré asistir» pide un toque más, para que un programa que revisa enlaces nunca registre una inasistencia por error.
export async function GET(request: Request) {
  const url = new URL(request.url);
  // Botones del correo de prueba: muestran lo que verá el paciente, sin registrar nada.
  const test = url.searchParams.get("prueba");
  if (test === "si" || test === "no") return thanks(test, "", true);
  if (url.searchParams.has("w")) return showWhatsApp(url.searchParams.get("w") || "");
  const found = await resolve(url.searchParams.get("t") || "");
  if (!found) return notFound();
  const token = url.searchParams.get("t") || "";
  const decline = url.searchParams.get("a") === "no";
  const btn = (answer: string, label: string, primary: boolean) => button("t", token, answer, label, primary);
  return page("Confirma tu cita", `${heading(found.clinic, found.reminder.start_at)}${decline ? btn("no", "No podré asistir", true) + btn("si", "Confirmo mi asistencia", false) : btn("si", "Confirmo mi asistencia", true) + btn("no", "No podré asistir", false)}${decline ? "" : "<p style=\"margin:8px 0 0;font-size:13px;color:#6e6b7b\">Confirmando…</p><script>document.forms[0].submit()</script>"}`);
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return page("No permitido", "<p>Solicitud no permitida.</p>", 403);
  const form = await request.formData().catch(() => null);
  const token = String(form?.get("t") ?? "");
  const answer = String(form?.get("a") ?? "");
  if (answer !== "si" && answer !== "no") return notFound();
  const whatsapp = form?.get("w");
  if (whatsapp !== null && whatsapp !== undefined) {
    const found = await resolveWhatsApp(String(whatsapp));
    if (!found) return notFound();
    try { await recordAnswer(found, answer === "si"); }
    catch { return page("Error", "<p>No pudimos registrar tu respuesta. Intenta de nuevo o comunícate con la clínica.</p>", 500); }
    return thanks(answer, found.clinic);
  }
  const found = await resolve(token);
  if (!found) return notFound();
  try {
    await setResponse(found.hash, answer === "si" ? "confirmed" : "declined");
    // Confirmar marca la cita como confirmada en la agenda del clínico; avisar que no asiste la deja desmarcada y visible.
    const owner = found.reminder.owner_id;
    if (found.own) {
      const status = answer === "si" ? "confirmada_email" : "notificada_email";
      await setAttendance(owner, "app", -found.reminder.event_id, status);
      // Si entretanto la cita se escribió en Google, su evento queda igual.
      if (found.own.eventId) { await setAttendance(owner, "cal", found.own.eventId, status); await setConfirmation(owner, found.own.eventId, answer === "si"); }
    } else {
      await setConfirmation(owner, found.reminder.event_id, answer === "si");
      await closeAnswers(owner, null, found.reminder.event_id).catch(() => undefined);
    }
  } catch { return page("Error", "<p>No pudimos registrar tu respuesta. Intenta de nuevo o comunícate con la clínica.</p>", 500); }
  // Aviso al clínico en su correo de envío. Si Gmail falla, la respuesta ya quedó registrada y se ve igual en la agenda.
  await notifyClinicianOfAnswer(found.reminder, answer === "si" ? "confirmed" : "declined")
    .catch(error => console.warn("aviso de respuesta por correo no enviado", error instanceof Error ? error.message.slice(0, 120) : "error"));
  return thanks(answer, found.clinic);
}
