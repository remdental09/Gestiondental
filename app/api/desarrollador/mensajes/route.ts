// Mensajes de «Contáctanos». Solo el desarrollador (DEVELOPER_EMAILS).
import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { CONTACT_REPLY_MAX, getContact, listContacts, pendingContacts, setContactResolved, type ContactDb } from "@/lib/contact";
import { sendContactReply, type ContactMailEnv } from "@/lib/contact-mail";
import { isDeveloperEmail } from "@/lib/developer-dashboard";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const config = env as unknown as { DB?: ContactDb; DEVELOPER_EMAILS?: string };
const denied = async () => {
  const user = await getChatGPTUser();
  if (!user) return json({ error: "Inicia sesión." }, 401);
  if (!isDeveloperEmail(user.email, config.DEVELOPER_EMAILS)) return json({ error: "Solo para el desarrollador." }, 403);
  return null;
};

/** ?resumen=1 entrega solo cuántos están pendientes (para el aviso en la aplicación). */
export async function GET(request: Request) {
  const refused = await denied(); if (refused) return refused;
  if (!config.DB) return json({ error: "Base de datos no disponible." }, 503);
  try {
    if (new URL(request.url).searchParams.get("resumen") === "1") return json({ pending: await pendingContacts(config.DB) });
    return json({ messages: await listContacts(config.DB), pending: await pendingContacts(config.DB) });
  } catch { return json({ error: "No se pudo leer los mensajes." }, 503); }
}

export async function POST(request: Request) {
  const refused = await denied(); if (refused) return refused;
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Origen no permitido." }, 403);
  const body = await request.json().catch(() => null) as { id?: unknown; resolved?: unknown; reply?: unknown } | null;
  const id = Number(body?.id);
  const reply = typeof body?.reply === "string" ? body.reply.replace(/\r\n?/g, "\n").trim() : null;
  if (!Number.isSafeInteger(id) || id <= 0 || (reply === null && typeof body?.resolved !== "boolean")) return json({ error: "Solicitud no válida." }, 400);
  if (!config.DB) return json({ error: "Base de datos no disponible." }, 503);
  if (reply !== null) {
    if (!reply || reply.length > CONTACT_REPLY_MAX) return json({ error: `Escribe una respuesta de hasta ${CONTACT_REPLY_MAX} caracteres.` }, 400);
    // El destinatario sale siempre del mensaje guardado, nunca de la solicitud.
    const message = await getContact(config.DB, id).catch(() => null);
    if (!message) return json({ error: "Mensaje no encontrado." }, 404);
    if (!(await sendContactReply(env as unknown as ContactMailEnv, message, reply))) return json({ error: "No se pudo confirmar el envío. Intenta de nuevo en un momento." }, 502);
    // Ya salió: si no se alcanza a marcar, queda pendiente y se puede marcar a mano.
    await setContactResolved(config.DB, id, true).catch(() => false);
    return json({ ok: true });
  }
  const resolved = body?.resolved === true;
  try { return (await setContactResolved(config.DB, id, resolved)) ? json({ ok: true }) : json({ error: "Mensaje no encontrado." }, 404); }
  catch { return json({ error: "No se pudo guardar." }, 500); }
}
