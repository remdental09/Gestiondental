import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { aiLimitResponse, trackAi } from "@/app/ai-guard";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 96 * 1024;
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
type LiveDb = { prepare(sql: string): { bind(...values: unknown[]): { run(): Promise<unknown> } } };

const LIVE_INSTRUCTIONS = [
  "Habla en español de Chile, de forma natural, clara y breve.",
  "Eres la interfaz de voz de SpeakDent para el cirujano dentista.",
  "En esta etapa solo puedes conversar por voz: aún no tienes herramientas conectadas a fichas, agenda ni imágenes.",
  "No inventes pacientes, datos clínicos, piezas, citas ni resultados. No afirmes que leíste o cambiaste datos ni que algo se guardó.",
  "Si te piden consultar una ficha, revisar una imagen, usar la agenda o guardar un cambio, explica brevemente que esa conexión todavía no está integrada.",
].join(" ");

async function readLimitedText(request: Request): Promise<string | null> {
  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) return null;
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

async function safetyIdentifier(userId: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(userId));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `speakdent_${hex}`;
}

/**
 * Inicia una sesión GPT-Live con la oferta SDP del navegador.
 * La API key nunca sale del Worker; la respuesta contiene solo el SDP answer y metadatos de sesión.
 */
export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return json({ error: "Inicia sesión para usar GPT-Live." }, 401);
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Origen no permitido." }, 403);
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) return json({ error: "Envía la oferta WebRTC en JSON." }, 415);
  if (!env.OPENAI_API_KEY?.trim()) return json({ error: "Falta configurar OPENAI_API_KEY como secreto del Worker." }, 503);

  const limited = await aiLimitResponse(user.userId, "audio", user.email);
  if (limited) return limited;

  const rawBody = await readLimitedText(request);
  if (rawBody === null) return json({ error: "La oferta WebRTC supera el tamaño permitido." }, 413);
  let body: unknown;
  try { body = JSON.parse(rawBody); }
  catch { return json({ error: "Solicitud JSON inválida." }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Solicitud inválida." }, 400);
  const sdp = (body as Record<string, unknown>).sdp;
  if (typeof sdp !== "string" || !sdp.trim() || sdp.length > MAX_BODY_BYTES || !sdp.startsWith("v=")) {
    return json({ error: "Falta una oferta SDP WebRTC válida." }, 400);
  }
  const db = (env as unknown as { DB?: LiveDb }).DB;
  if (!db) return json({ error: "La base de datos no está disponible para registrar el consumo." }, 503);

  try {
    const upstream = await fetch("https://api.openai.com/v1/live/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.OPENAI_API_KEY.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        session: {
          type: "live",
          model: "gpt-live-1.1",
          instructions: LIVE_INSTRUCTIONS,
          audio: { output: { voice: "marin" } },
          wake_policy: { type: "speech" },
          idle_timeout_s: 20,
          delegation: { type: "client", acknowledgement_delay_ms: 400 },
          store: false,
          safety_identifier: await safetyIdentifier(user.userId),
        },
        transport: { type: "webrtc", sdp },
      }),
      signal: AbortSignal.timeout(20_000),
    });

    if (!upstream.ok) {
      // Do not return provider payloads: they can contain configuration details.
      const status = upstream.status === 429 ? 429 : upstream.status === 401 || upstream.status === 403 ? 503 : 502;
      return json({ error: status === 429 ? "GPT-Live alcanzó el límite de uso del proyecto." : "No se pudo iniciar la sesión GPT-Live. Revisa el acceso del proyecto y vuelve a intentar." }, status);
    }

    const result = await upstream.json() as {
      session?: { id?: unknown; expires_at?: unknown };
      transport?: { sdp?: unknown };
    };
    const sessionId = typeof result.session?.id === "string" ? result.session.id : "";
    const answer = result.transport?.sdp;
    if (!sessionId || typeof answer !== "string" || !answer.startsWith("v=")) return json({ error: "OpenAI no devolvió una respuesta WebRTC válida." }, 502);

    const now = new Date();
    try {
      await db.prepare("INSERT INTO live_session_usage (session_id, owner_id, model, day, created_at, updated_at, status) VALUES (?, ?, ?, ?, ?, ?, 'starting')")
        .bind(sessionId, user.userId, "gpt-live-1.1", new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(now), now.toISOString(), now.toISOString())
        .run();
    } catch {
      // Do not leave a running session without an application usage record.
      try {
        await fetch("https://api.openai.com/v1/live/sessions/" + encodeURIComponent(sessionId) + "/hangup", {
          method: "POST",
          headers: { Authorization: "Bearer " + env.OPENAI_API_KEY.trim() },
          signal: AbortSignal.timeout(5_000),
        });
      } catch { /* best-effort close */ }
      return json({ error: "No se pudo registrar la sesión para medir el consumo. Vuelve a intentar." }, 503);
    }

    await trackAi(user.userId, { calls: 1 });
    return json({
      sessionId,
      expiresAt: typeof result.session?.expires_at === "number" ? result.session.expires_at : null,
      sdp: answer,
    }, 201);
  } catch (cause) {
    const timedOut = cause instanceof Error && (cause.name === "TimeoutError" || /timed out|timeout/i.test(cause.message));
    return json({ error: timedOut ? "La conexión tardó demasiado. Vuelve a iniciar la sesión." : "No se pudo conectar con GPT-Live." }, 502);
  }
}
