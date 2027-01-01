import { parseSensitivity } from "@/lib/dictation/sensitivity";
import { env } from "cloudflare:workers";
import { readExpressionProfile } from "@/lib/dictation/expression-store";
import { writesClinical } from "@/lib/role-policy";
import { getChatGPTUser, personalIdOf, spaceRoleOf } from "@/app/chatgpt-auth";
import { activeTerms, type GlossaryDb } from "@/lib/dictation/personal-glossary-store";
import { aiLimitResponse, trackAi } from "@/app/ai-guard";
import { usageCollector } from "@/lib/ai-usage";
import { focusedToothReview, proposeFromTranscript, sanitizeChart } from "@/lib/dictation/proposal";
import { createWorkersAiModel } from "@/lib/dictation/workers-ai";
import { agentEnabledFor } from "@/lib/dictation/openai-agent";
import { dictationAgentWanted } from "@/lib/live-evolution-fast";
import { dictationWithNumbering, numberingMatters } from "@/lib/dental-numbering-preference";
import { readDentalNumbering } from "@/app/dental-numbering-db";
import { learnFromFeedback, NOTHING_LEARNED } from "@/lib/dictation/learning";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const error = (message: string, status = 400) => Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });

/** Solo sexo (F/M) y edad: nada que identifique a la persona llega al modelo. */
function sanitizePatient(value: unknown): { patient?: { sex: "F" | "M" | null; age: number | null } } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>;
  const sex = raw.sex === "F" || raw.sex === "M" ? raw.sex : null;
  const age = typeof raw.age === "number" && Number.isInteger(raw.age) && raw.age >= 0 && raw.age < 120 ? raw.age : null;
  return sex || age !== null ? { patient: { sex, age } } : {};
}

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return error("Inicia sesión para preparar el dictado.", 401);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return error("Origen no permitido.", 403);
  let body: unknown;
  try { body = await request.json(); }
  catch { return error("Solicitud inválida."); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return error("Solicitud inválida.");
  const record = body as Record<string, unknown>;
  const dictated = typeof record.transcript === "string" ? record.transcript : "";
  // Un número suelto se lee con la nomenclatura de Configuración; el motor, sin punto, supone la chilena.
  const numbering = await readDentalNumbering(personalIdOf(user)).catch(() => null);
  if (!numbering && numberingMatters(dictated)) return error("No se pudo leer tu nomenclatura de Configuración y el dictado trae piezas que cambian según ella. Reintenta, o di el sistema junto al número («pieza FDI 14» o «pieza chilena 14»).", 503);
  const transcript = dictationWithNumbering(dictated, numbering);
  // El uso de IA cuenta contra la cuenta (espacio) en que se trabaja: en una clínica, la del titular.
  const account = user.userId;
  const limited = await aiLimitResponse(account, "text", user.email);
  if (limited) return limited;
  const usage = usageCollector();
  try {
    const openAiKey = env.OPENAI_API_KEY?.trim();
    // La nota clínica se redacta primero con OpenAI cuando hay clave; Workers AI queda como respaldo.
    const sensitivity = parseSensitivity(record.sensitivity);
    const agent = Boolean(openAiKey) && dictationAgentWanted({ sensitivity, voice: record.origin === "voice", listed: agentEnabledFor(user.email, env.DICTATION_AGENT_EMAILS), flag: (env as unknown as { NIZA_DICTATION_AGENT?: string }).NIZA_DICTATION_AGENT });
    // El agente puede dar varias vueltas: se le da más tiempo total y, si falla, queda la pasada única.
    const model = env.AI || openAiKey ? createWorkersAiModel(env.AI, { openAi: { apiKey: openAiKey, model: env.OPENAI_STRUCTURE_MODEL, onUsage: usage.onUsage }, preferOpenAi: Boolean(openAiKey), agent, ...(agent ? { totalMs: 75_000 } : {}) }) : null;
    // Aprendizaje de este profesional (sus correcciones previas): si falla, se sigue sin él.
    const db = (env as unknown as { DB?: { prepare(sql: string): { bind(...v: unknown[]): { all<T>(): Promise<{ results: T[] }> } } } }).DB;
    // Consultas independientes. Se mantiene el ámbito de cada usuario y el respaldo de cada lectura.
    const [learned, personalTerms, style] = await Promise.all([
      db ? db.prepare("SELECT entries FROM dictation_feedback WHERE owner_id = ? ORDER BY id DESC LIMIT 400").bind(user.userId).all<{ entries: string }>().then((r) => learnFromFeedback(r.results)).catch(() => NOTHING_LEARNED) : NOTHING_LEARNED,
      db ? activeTerms(db as unknown as GlossaryDb, personalIdOf(user)).catch(() => []) : [],
      db && writesClinical(spaceRoleOf(user)) && !record.sessionContext && !record.focused
        ? readExpressionProfile(db as unknown as GlossaryDb,user.userId,personalIdOf(user)).catch(()=>null) : null,
    ]);
    const expressionHints = style?.reinforceFidelity ? [...style.hints, "fidelity" as const] : style?.hints;
    const chart = sanitizeChart(record.chart);
    const target = chart[0];
    const review = record.focused === true && chart.length === 1 && target ? focusedToothReview(transcript, target.tooth) : undefined;
    const outcome = await proposeFromTranscript({ transcript, chart, expressionHints, ...sanitizePatient(record.patient), ...(typeof record.sessionContext === "string" && record.sessionContext.trim() ? { sessionContext: record.sessionContext.slice(0, 6000) } : {}) }, model, undefined, { ...(agent ? { timeoutMs: 80_000 } : {}), learned, personalTerms, sensitivity });
    await trackAi(account, { calls: Math.max(1, usage.total.calls), inputTokens: usage.total.inputTokens, outputTokens: usage.total.outputTokens });
    return Response.json({ ...outcome, review, expressionGuided: Boolean(expressionHints?.length && outcome.model && !outcome.aiError) }, { headers: { "Cache-Control": "no-store" } });
  } catch (cause) {
    const message = cause instanceof Error && cause.message ? cause.message : "No se pudo preparar la propuesta.";
    return error(message);
  }
}
