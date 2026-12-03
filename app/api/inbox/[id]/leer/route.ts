import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { readInboxItem, type InboxReadEnv } from "@/app/inbox-reading";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const fail = (error: string, status = 400) => Response.json({ error }, { status });

/** Vuelve a leer con IA un archivo de la bandeja (cuando la lectura automática falló o no hubo cupo). */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión.", 401);
  if (request.headers.get("origin") !== new URL(request.url).origin) return fail("Origen no permitido.", 403);
  const id = Number((await context.params).id);
  if (!Number.isSafeInteger(id) || id < 1 || !env.DB || !env.BUCKET) return fail("Archivo no válido.");
  const ok = await readInboxItem(env as unknown as InboxReadEnv, user.personalId ?? user.userId, id, user.email);
  return ok ? Response.json({ ok: true }) : fail("No se pudo leer el archivo. Intenta otra vez.", 502);
}
