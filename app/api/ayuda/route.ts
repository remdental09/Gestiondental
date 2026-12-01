// Botón «Ayuda»: responde cómo usar la aplicación. No lee ni guarda fichas; a OpenAI solo va la pregunta y la guía de uso.
import { env } from "cloudflare:workers";
import { getChatGPTUser, personalIdOf } from "@/app/chatgpt-auth";
import { aiWithinLimit, trackAi } from "@/app/ai-guard";
import { HELP_QUESTION_MAX, askHelp, type HelpTurn } from "@/lib/help-assistant";
import { searchTopics, topicsFor } from "@/lib/help-guide";
import { HELP_DAILY_LIMIT, refundHelpQuery, takeHelpQuery } from "@/lib/help-quota";
import type { UsageDb } from "@/lib/ai-usage";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };
const error = (message: string, status = 400) => Response.json({ error: message }, { status, headers });
const text = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return error("Inicia sesión para usar la ayuda.", 401);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return error("Origen no permitido.", 403);

  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return error("Solicitud inválida."); }
  const question = text(body?.question, HELP_QUESTION_MAX);
  if (question.length < 3) return error("Escribe tu pregunta.");
  const history: HelpTurn[] = (Array.isArray(body.history) ? body.history : []).slice(-3)
    .map(turn => ({ question: text((turn as HelpTurn)?.question, HELP_QUESTION_MAX), answer: text((turn as HelpTurn)?.answer, 2000) }))
    .filter(turn => turn.question && turn.answer);
  const topics = topicsFor(text(body.role, 20));
  // Sin IA (sin clave, sin cupo o con falla) se entregan los temas de la guía que coinciden.
  const local = (notice: string, remaining?: number) => Response.json({ answer: "", topics: searchTopics(question, topics).map(topic => topic.id), notice, remaining }, { headers });

  const key = env.OPENAI_API_KEY?.trim();
  if (!key) return local("La IA no está configurada: estos temas de la guía pueden servirte.");
  const account = user.userId;
  if (!(await aiWithinLimit(account))) return local("Llegaste al límite diario de IA: estos temas de la guía pueden servirte.");
  // Tope propio de la Ayuda: por persona, no por clínica.
  const db = (env as unknown as { DB?: UsageDb }).DB, person = personalIdOf(user);
  let remaining: number | null;
  try {
    if (!db) throw new Error("sin base");
    remaining = await takeHelpQuery(db, person);
  } catch {
    return local("No se pudo consultar la IA: estos temas de la guía pueden servirte.");
  }
  if (remaining === null) return local(`Ya usaste tus ${HELP_DAILY_LIMIT} preguntas con IA de hoy (se renuevan a medianoche). Estos temas de la guía pueden servirte.`, 0);
  try {
    void trackAi(account, { calls: 1 });
    const result = await askHelp({ question, history, place: text(body.place, 80), topics }, key, {
      onUsage: usage => void trackAi(account, { calls: 0, inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens }),
    });
    return Response.json({ ...result, remaining }, { headers });
  } catch {
    await refundHelpQuery(db, person);
    return local("La IA no respondió: estos temas de la guía pueden servirte.", remaining + 1);
  }
}
