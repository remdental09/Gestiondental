import { env } from "cloudflare:workers";
import { getChatGPTUser, personalIdOf, spaceRoleOf } from "@/app/chatgpt-auth";
import { beginTurn, conversation, createConversation, deleteConversation, exportTurnPage, listConversations, pageTurns, validChatId, validChatText } from "@/app/niza-chat-history-db";
import { deleteChatAudio, withChatAudio } from "@/app/niza-chat-audio-db";
import { ensureChatHistory } from "@/app/niza-chat-history-schema";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
async function access() {
  const user = await getChatGPTUser();
  if (!user || !["titular", "admin", "dentista"].includes(spaceRoleOf(user))) return null;
  const db = env.DB;
  if (!db) throw new Error("Historial no disponible");
  await ensureChatHistory(db);
  return { db, owner: { space: user.userId, user: personalIdOf(user) } };
}
const sameOrigin = (request: Request) => request.headers.get("origin") === new URL(request.url).origin;
const unavailable = () => json({ error: "No se pudo acceder al historial de Niza." }, 503);
export async function GET(request: Request) {
  try {
    const session = await access();
    if (!session) return json({ error: "Acceso no permitido." }, 403);
    const { db, owner } = session, params = new URL(request.url).searchParams;
    const id = params.get("id");
    if (!id) {
      const offset = Number(params.get("offset") ?? 0);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000000) return json({ error: "Página inválida." }, 400);
      return json(await listConversations(db, owner, offset));
    }
    if (!validChatId(id)) return json({ error: "Conversación inválida." }, 400);
    const item = await conversation(db, owner, id);
    if (!item) return json({ error: "Conversación no encontrada." }, 404);
    if (params.get("since") === item.updated_at) return json({ unchanged: true });
    if (params.get("export") === "1") {
      const encoder = new TextEncoder();
      let cursor = 0, header = true;
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            if (header) { controller.enqueue(encoder.encode(JSON.stringify({ conversation: item }) + "\n")); header = false; return; }
            const rows = await exportTurnPage(db, owner, id, cursor);
            if (!rows.length) { controller.close(); return; }
            cursor = rows[rows.length - 1].seq;
            controller.enqueue(encoder.encode(rows.map(row => JSON.stringify(row)).join("\n") + "\n"));
          } catch (error) { controller.error(error); }
        },
      });
      return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Content-Disposition": 'attachment; filename="niza-conversacion.jsonl"', "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
    }
    const raw = params.get("before"), before = raw === null ? null : Number(raw);
    if (before !== null && (!Number.isSafeInteger(before) || before < 1)) return json({ error: "Página inválida." }, 400);
    const page = await pageTurns(db, owner, id, before);
    return json({ conversation: item, ...page, rows: await withChatAudio(db, owner, id, page.rows) });
  } catch { return unavailable(); }
}
export async function POST(request: Request) {
  if (!sameOrigin(request) || !request.headers.get("content-type")?.includes("application/json")) return json({ error: "Acceso no permitido." }, 403);
  try {
    const session = await access();
    if (!session) return json({ error: "Acceso no permitido." }, 403);
    if (Number(request.headers.get("content-length")) > 20000) return json({ error: "Solicitud demasiado extensa." }, 413);
    const raw = await request.text();
    if (raw.length > 20000) return json({ error: "Solicitud demasiado extensa." }, 413);
    let body: { action?: string; id?: unknown; turnId?: unknown; text?: unknown };
    try { body = JSON.parse(raw); } catch { return json({ error: "Solicitud inválida." }, 400); }
    if (!body || typeof body !== "object") return json({ error: "Solicitud inválida." }, 400);
    const { db, owner } = session;
    if (body.action === "create") return json({ conversation: await createConversation(db, owner) }, 201);
    if (body.action === "begin" && validChatId(body.id) && validChatId(body.turnId) && validChatText(body.text)) {
      if (!await beginTurn(db, owner, body.id, body.turnId, body.text)) return json({ error: "No se pudo guardar este mensaje." }, 409);
      return json({ ok: true });
    }
    return json({ error: "Solicitud inválida." }, 400);
  } catch { return unavailable(); }
}
export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return json({ error: "Acceso no permitido." }, 403);
  try {
    const session = await access();
    if (!session) return json({ error: "Acceso no permitido." }, 403);
    const id = new URL(request.url).searchParams.get("id");
    if (!validChatId(id)) return json({ error: "Conversación inválida." }, 400);
    await deleteChatAudio(session.db, env.BUCKET, session.owner, id);
    if (!await deleteConversation(session.db, session.owner, id)) return json({ error: "Conversación no encontrada." }, 404);
    return json({ ok: true });
  } catch { return unavailable(); }
}
