// «Contáctanos» dentro de la aplicación: el mensaje queda en la plataforma y se avisa por correo al desarrollador.
import { env } from "cloudflare:workers";
import { getChatGPTUser, personalIdOf } from "@/app/chatgpt-auth";
import { loadProfile } from "@/app/clinician-profile-db";
import { cleanContact, saveContact, type ContactDb } from "@/lib/contact";
import { notifyContact, type ContactMailEnv } from "@/lib/contact-mail";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return json({ error: "Inicia sesión." }, 401);
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Origen no permitido." }, 403);
  const body = await request.json().catch(() => null) as { topic?: unknown; message?: unknown } | null;
  const profile = await loadProfile(personalIdOf(user)).catch(() => null);
  // Nombre y correo salen de la sesión: no se pueden escribir a nombre de otra persona.
  const name = [profile?.firstName, profile?.lastName].filter(Boolean).join(" ") || user.displayName || user.email;
  const checked = cleanContact({ name, email: user.email, topic: body?.topic, message: body?.message });
  if (!checked.ok) return json({ error: checked.error }, 400);
  const db = (env as unknown as { DB?: ContactDb }).DB;
  if (!db) return json({ error: "No se pudo guardar el mensaje. Inténtalo de nuevo." }, 503);
  try {
    if ((await saveContact(db, checked.value, { source: "app", ownerId: personalIdOf(user) })) === "limit") return json({ error: "Ya recibimos varios mensajes tuyos. Espera unos minutos antes de enviar otro." }, 429);
  } catch { return json({ error: "No se pudo guardar el mensaje. Inténtalo de nuevo." }, 503); }
  await notifyContact(env as unknown as ContactMailEnv, checked.value, "app");
  return json({ ok: true });
}
