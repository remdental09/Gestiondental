import { env } from "cloudflare:workers";
import { getChatGPTUser, personalIdOf } from "@/app/chatgpt-auth";
import { aiLimitResponse, trackAi } from "@/app/ai-guard";
import { closeLivePreview, openLivePreview, type PreviewDb } from "@/lib/dictation/live-transcription-server";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  if (Number(request.headers.get("content-length")) > 70_000 || !request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 70_000) { await reader.cancel(); return null; }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch { return null; }
}

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return json({ error: "Inicia sesión para dictar." }, 401);
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Origen no permitido." }, 403);
  if (!request.headers.get("content-type")?.startsWith("application/json")) return json({ error: "Solicitud inválida." }, 415);
  const body = await readBody(request);
  if (!body) return json({ error: "Solicitud inválida." }, 400);
  const key = env.OPENAI_API_KEY?.trim();
  const db = env.DB as unknown as PreviewDb | undefined;
  if (!key || !db) return json({ error: "Vista en vivo no disponible." }, 503);
  try {
    if (body.action === "close" && typeof body.sessionId === "string") {
      const closed = await closeLivePreview(db, user.userId, personalIdOf(user), body.sessionId, key);
      return json({ closed });
    }
    if (body.action !== "open" || typeof body.sdp !== "string" || !body.sdp.startsWith("v=0") || body.sdp.length > 64_000) {
      return json({ error: "Solicitud inválida." }, 400);
    }
    const limited = await aiLimitResponse(user.userId, "audio");
    if (limited) return limited;
    const result = await openLivePreview(db, user.userId, personalIdOf(user), body.sdp, key);
    if (!result) return json({ error: "Ya hay una vista en vivo activa." }, 429);
    await trackAi(user.userId, { calls: 1 });
    return json(result);
  } catch { return json({ error: "Vista en vivo no disponible. El audio seguirá grabándose." }, 503); }
}
