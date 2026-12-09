import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { aiLimitResponse, trackAi } from "@/app/ai-guard";
import { DOCUMENT_DICTATION_MAX_CHARS, isDictatableDocumentKind, localDocumentFromText } from "@/lib/document-dictation";
import { structureDocumentDictation } from "@/lib/dictation/openai-document";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Ordena el dictado de una receta o certificado en sus campos; con `written` mejora el texto que el clínico escribió.
 * No guarda: el clínico revisa y guarda el borrador. Si la IA falla con texto escrito, se responde error y ese texto no se toca.
 */
export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return json({ error: "Inicia sesión." }, 401);
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Origen no permitido." }, 403);
  const body = await request.json().catch(() => null) as { kind?: unknown; transcript?: unknown; written?: unknown } | null;
  if (!isDictatableDocumentKind(body?.kind)) return json({ error: "Este documento aún no se puede dictar." }, 400);
  const written = body.written === true;
  const transcript = typeof body?.transcript === "string" ? body.transcript.trim() : "";
  if (transcript.length < 3) return json({ error: written ? "Escribe el texto primero." : body.kind === "receta" ? "Dicta la receta primero." : "Dicta el certificado primero." }, 400);
  if (transcript.length > DOCUMENT_DICTATION_MAX_CHARS) return json({ error: `${written ? "El texto" : "El dictado"} supera ${DOCUMENT_DICTATION_MAX_CHARS} caracteres.` }, 400);
  const account = user.userId;
  const limited = await aiLimitResponse(account, "text", user.email);
  if (limited) return limited;
  const key = env.OPENAI_API_KEY?.trim();
  if (!key && written) return json({ error: "Falta configurar la IA. Tu texto no se cambió." }, 503);
  if (!key) return json({ content: localDocumentFromText(body.kind, transcript), warning: body.kind === "receta" ? "Falta configurar la IA: el dictado quedó en prescripción libre. Ordénalo y distribúyelo en los campos." : "Falta configurar la IA: lo dictado quedó como motivo. Ordénalo a mano." });
  void trackAi(account, { calls: 1 });
  try {
    return json({ content: await structureDocumentDictation(body.kind, transcript, key, { model: env.OPENAI_TEXT_MODEL, written }) });
  } catch {
    if (written) return json({ error: "La IA no respondió. Tu texto no se cambió; intenta de nuevo." }, 502);
    return json({ content: localDocumentFromText(body.kind, transcript), warning: body.kind === "receta" ? "La IA no respondió: el dictado quedó en prescripción libre. Ordénalo y distribúyelo en los campos." : "La IA no respondió: lo dictado quedó como motivo. Ordénalo a mano." });
  }
}
