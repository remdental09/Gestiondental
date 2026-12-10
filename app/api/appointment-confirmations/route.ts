import { getChatGPTUser, spaceRoleOf } from "@/app/chatgpt-auth";
import { statusDenied } from "@/lib/role-policy";
import { hashToken } from "@/app/appointment-mail";
import { closeAnswers, createAnswerLink, loadWhatsAppAnswers } from "@/app/whatsapp-answers-db";
import { ANSWER_TOKEN } from "@/lib/enlace-confirmacion";
import { chileLocalToIso } from "@/lib/appointment-events";
import { loadConfirmations, setConfirmation } from "@/app/appointment-confirmations-db";
import { loadHints } from "@/app/calendar-hints-db";
import { confirmedByMail, confirmedOwnByMail, declinedEvents, sentReminders } from "@/app/appointment-mail-db";
import { loadAttendance } from "@/app/attendance-db";
import { confirmationVia } from "@/lib/confirmation-channel";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET() {
  const user = await getChatGPTUser();
  if (!user?.userId) return json({ error: "Inicia sesión." }, 401);
  try {
    const whatsapp = await loadWhatsAppAnswers(user.userId).catch(() => ({ confirmed: {} as Record<number, string>, declined: [] as number[], confirmedAt: {} as Record<number, string> }));
    const declined = [...new Set([...await declinedEvents(user.userId).catch(() => [] as number[]), ...whatsapp.declined])];
    const ownByMail = await confirmedOwnByMail(user.userId).catch(() => ({}));
    const confirmed = { ...await loadConfirmations(user.userId), ...ownByMail, ...whatsapp.confirmed };
    const via = confirmationVia({ confirmed, byMail: await confirmedByMail(user.userId).catch(() => ({})), byWhatsApp: whatsapp.confirmedAt, attendance: await loadAttendance(user.userId).catch(() => ({})) });
    return json({ confirmed, via, hints: await loadHints(user.userId).catch(() => ({})), declined, sent: await sentReminders(user.userId).catch(() => ({})) });
  }
  catch { return json({ error: "No se pudieron leer las confirmaciones." }, 500); }
}

export async function PUT(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return json({ error: "Inicia sesión." }, 401);
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Origen no permitido." }, 403);
  const body = await request.json().catch(() => null) as { eventId?: unknown; confirmed?: unknown } | null;
  const eventId = Number(body?.eventId);
  if (!Number.isSafeInteger(eventId) || eventId < 1 || typeof body?.confirmed !== "boolean") return json({ error: "Solicitud inválida." }, 400);
  try {
    if (!(await setConfirmation(user.userId, eventId, body.confirmed))) return json({ error: "Cita no encontrada." }, 404);
    if (body.confirmed) await closeAnswers(user.userId, null, eventId).catch(() => undefined);
    return json({ ok: true });
  } catch { return json({ error: "No se pudo guardar la confirmación." }, 500); }
}

/** Activa el enlace «Confirmar / Anular» que va en el mensaje de WhatsApp de una cita propia. */
export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return json({ error: "Inicia sesión." }, 401);
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Origen no permitido." }, 403);
  const denied = statusDenied(spaceRoleOf(user), "notificada_whatsapp");
  if (denied) return json({ error: denied }, 403);
  const body = await request.json().catch(() => null) as { source?: unknown; refId?: unknown; token?: unknown; day?: unknown; start?: unknown } | null;
  const source = body?.source === "cal" || body?.source === "app" ? body.source : null;
  const refId = Number(body?.refId);
  const startAt = typeof body?.day === "string" && typeof body?.start === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.day) && /^\d{2}:\d{2}$/.test(body.start) ? chileLocalToIso(body.day, body.start) : null;
  if (!source || !Number.isSafeInteger(refId) || refId < 1 || typeof body?.token !== "string" || !ANSWER_TOKEN.test(body.token) || !startAt) return json({ error: "Solicitud inválida." }, 400);
  try {
    const result = await createAnswerLink(user.userId, { source, refId }, await hashToken(body.token), startAt);
    if (result === "missing") return json({ error: "Cita no encontrada." }, 404);
    if (result === "changed") return json({ error: "La cita cambió de hora. Actualiza la agenda." }, 409);
    return json({ ok: true });
  } catch { return json({ error: "No se pudo activar el enlace." }, 500); }
}
