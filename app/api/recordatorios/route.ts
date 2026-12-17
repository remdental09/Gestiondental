import { getChatGPTUser, personalIdOf } from "@/app/chatgpt-auth";
import { json, ownedPatient, positiveId, sameOrigin } from "@/app/followup-http";
import { actOnReminder, createReminder, listReminders, removeReminder, updateReminder, type Who } from "@/app/reminders-db";
import { cleanReminderInput } from "@/lib/reminders";

export const runtime = "edge";
export const dynamic = "force-dynamic";

/** Recordatorios personales (panel de Inicio, ventana amarilla y Niza). */
export async function GET() {
  const user = await getChatGPTUser();
  if (!user?.userId) return json({ error: "Inicia sesión." }, 401);
  try { return json({ items: await listReminders({ ownerId: user.userId, personId: personalIdOf(user) }) }); }
  catch { return json({ error: "No se pudieron leer los recordatorios." }, 500); }
}

type Body = Record<string, unknown> & { action?: unknown; id?: unknown; minutes?: unknown };

/**
 * POST { action: "create", text, eventDay, time?, remindDays?, repeatEvery?, patientId?, patientName? }
 *      { action: "update", id, …lo mismo } · { action: "seen" | "snooze" | "done" | "undo", id, minutes? } · { action: "remove", id }
 */
export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return json({ error: "Inicia sesión." }, 401);
  if (!sameOrigin(request)) return json({ error: "Origen no permitido." }, 403);
  const body = await request.json().catch(() => null) as Body | null;
  if (!body || typeof body !== "object") return json({ error: "Solicitud inválida." }, 400);
  const who: Who = { ownerId: user.userId, personId: personalIdOf(user) };
  const action = String(body.action ?? "");
  try {
    if (action === "create" || action === "update") {
      const { input, problem } = cleanReminderInput(body);
      if (!input) return json({ error: problem }, 400);
      // Una ficha de otro espacio no se vincula: queda solo el nombre dicho.
      if (input.patientId && !await ownedPatient(user.userId, input.patientId)) input.patientId = null;
      if (action === "create") return json({ item: await createReminder(who, input) });
      const id = positiveId(body.id);
      const item = id ? await updateReminder(who, id, input) : null;
      return item ? json({ item }) : json({ error: "Recordatorio no encontrado." }, 404);
    }
    const id = positiveId(body.id);
    if (!id) return json({ error: "Solicitud inválida." }, 400);
    if (action === "remove") {
      if (body.confirmRemoval !== true) return json({ error: "Confirma expresamente la eliminación del recordatorio." }, 400);
      return await removeReminder(who, id) ? json({ ok: true }) : json({ error: "Recordatorio no encontrado." }, 404);
    }
    if (action !== "seen" && action !== "snooze" && action !== "done" && action !== "undo") return json({ error: "Acción desconocida." }, 400);
    const minutes = Number(body.minutes);
    const item = await actOnReminder(who, id, action, Number.isInteger(minutes) && minutes >= 0 ? minutes : 60);
    return item ? json({ item }) : json({ error: "Recordatorio no encontrado." }, 404);
  } catch { return json({ error: "No se pudo guardar el recordatorio." }, 500); }
}
