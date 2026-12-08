import { getChatGPTUser } from "@/app/chatgpt-auth";
import { json, sameOrigin, shortText } from "@/app/followup-http";
import { listPriorities, removePriority, savePriority, setPriorityReady } from "@/app/priority-db";
import { chileDay } from "@/lib/chile-day";

export const runtime = "edge";
export const dynamic = "force-dynamic";

/** Citas prioritarias (VIP) del espacio de quien pide. */
export async function GET() {
  const user = await getChatGPTUser();
  if (!user?.userId) return json({ error: "Inicia sesión." }, 401);
  try { return json({ items: await listPriorities(user.userId, chileDay(new Date().toISOString())) }); }
  catch { return json({ error: "No se pudieron leer las citas prioritarias." }, 500); }
}

type Body = { eventId?: unknown; note?: unknown; remindDays?: unknown; ready?: unknown };

async function write(request: Request, action: (ownerId: string, eventId: number, body: Body) => Promise<boolean>) {
  const user = await getChatGPTUser();
  if (!user?.userId) return json({ error: "Inicia sesión." }, 401);
  if (!sameOrigin(request)) return json({ error: "Origen no permitido." }, 403);
  const body = await request.json().catch(() => null) as Body | null;
  const eventId = Number(body?.eventId);
  if (!body || !Number.isSafeInteger(eventId) || eventId === 0) return json({ error: "Solicitud inválida." }, 400);
  try { return await action(user.userId, eventId, body) ? json({ ok: true }) : json({ error: "Cita no encontrada." }, 404); }
  catch { return json({ error: "No se pudo guardar la cita prioritaria." }, 500); }
}

export const PUT = (request: Request) => write(request, (owner, id, body) => savePriority(owner, id, { note: shortText(body.note, 150), remindDays: body.remindDays }));
export const PATCH = (request: Request) => write(request, (owner, id, body) => setPriorityReady(owner, id, body.ready === true));
export const DELETE = (request: Request) => write(request, (owner, id) => removePriority(owner, id));
