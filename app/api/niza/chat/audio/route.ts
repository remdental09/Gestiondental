import { env } from "cloudflare:workers";
import { getChatGPTUser, personalIdOf, spaceRoleOf } from "@/app/chatgpt-auth";
import { audioMime, chatAudio, MAX_CHAT_AUDIO_BYTES, saveChatAudio } from "@/app/niza-chat-audio-db";
import { validChatId } from "@/app/niza-chat-history-db";
import { ensureChatHistory } from "@/app/niza-chat-history-schema";
import { byteRange } from "@/lib/byte-range";
import { limitedBody } from "@/lib/limited-body";
import { MAX_RECORDING_MS } from "@/lib/dictation/openai-transcription";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers });
async function access(request: Request) {
  const user = await getChatGPTUser();
  if (!user || !["titular", "admin", "dentista"].includes(spaceRoleOf(user))) return json({ error: "Acceso no permitido." }, 403);
  const params = new URL(request.url).searchParams, id = params.get("id"), turn = params.get("turn");
  if (!validChatId(id) || !validChatId(turn)) return json({ error: "Mensaje inválido." }, 400);
  if (!env.DB || !env.BUCKET) return json({ error: "El audio no está disponible." }, 503);
  await ensureChatHistory(env.DB);
  return { db: env.DB, bucket: env.BUCKET, owner: { space: user.userId, user: personalIdOf(user) }, id, turn, params };
}
export async function GET(request: Request) {
  try {
    const session = await access(request);
    if (session instanceof Response) return session;
    const note = await chatAudio(session.db, session.owner, session.id, session.turn);
    if (!note) return json({ error: "Audio no encontrado." }, 404);
    const range = byteRange(request.headers.get("range"), note.bytes);
    if (range === "invalid") return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${note.bytes}` } });
    const length = range ? range.end - range.start + 1 : note.bytes;
    const object = await session.bucket.get(note.object_key, range ? { range: { offset: range.start, length } } : undefined);
    if (!object) return json({ error: "Audio no encontrado." }, 404);
    return new Response(object.body, { status: range ? 206 : 200, headers: { ...headers, "Content-Type": note.mime, "Content-Length": String(length), "Accept-Ranges": "bytes", ...(range ? { "Content-Range": `bytes ${range.start}-${range.end}/${note.bytes}` } : {}) } });
  } catch { return json({ error: "No se pudo abrir el audio." }, 503); }
}
export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Acceso no permitido." }, 403);
  try {
    const session = await access(request);
    if (session instanceof Response) return session;
    const mime = audioMime(request.headers.get("content-type")), durationMs = Number(session.params.get("ms"));
    if (!mime) return json({ error: "Formato de audio no compatible." }, 415);
    if (!Number.isSafeInteger(durationMs) || durationMs < 1 || durationMs > MAX_RECORDING_MS + 10_000) return json({ error: "Duración inválida." }, 400);
    const bytes = await limitedBody(request, MAX_CHAT_AUDIO_BYTES);
    if (!bytes) return json({ error: "La grabación supera 10 MB." }, 413);
    if (bytes.byteLength < 100) return json({ error: "Audio vacío." }, 400);
    if (!await saveChatAudio(session.db, session.bucket, session.owner, session.id, session.turn, { bytes, mime, durationMs })) return json({ error: "Mensaje no encontrado." }, 404);
    return json({ ok: true });
  } catch { return json({ error: "No se pudo guardar el audio." }, 503); }
}
