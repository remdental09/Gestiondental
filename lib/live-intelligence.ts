// Inteligencia de Niza: la voz (GPT-Live 1.1 o 1.2, lib/live-models.ts) no tiene nivel de razonamiento propio; lo que «piensa»
// (buscar fichas, agenda, pulsar botones) lo hace el modelo de delegación de Responses, y ese sí admite
// `reasoning.effort`. Luis pidió «high» y luego «medium» para que suene fluida (9-dic-2026). Más esfuerzo = mejores decisiones pero más segundos
// antes de responder cuando hay que usar funciones; si se nota lenta, bajar con NIZA_REASONING_EFFORT.
export const LIVE_DELEGATION_MODEL = "gpt-6-luna";
export const LIVE_REASONING_EFFORT = "medium";
/** Configuración anterior (sin razonamiento), usada solo si OpenAI rechaza el modelo nuevo para el proyecto. */
export const LIVE_FALLBACK_DELEGATION_MODEL = "gpt-4.1-mini";

const EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh"] as const;
export type LiveReasoningEffort = (typeof EFFORTS)[number];

export type LiveIntelligence = { model: string; reasoning: { effort: LiveReasoningEffort } | null };

/** Lee los ajustes opcionales del Worker (NIZA_DELEGATION_MODEL, NIZA_REASONING_EFFORT) con valores por defecto seguros. */
export function liveIntelligence(config: { NIZA_DELEGATION_MODEL?: string; NIZA_REASONING_EFFORT?: string } = {}): LiveIntelligence {
  const model = config.NIZA_DELEGATION_MODEL?.trim() || LIVE_DELEGATION_MODEL;
  const requested = config.NIZA_REASONING_EFFORT?.trim().toLowerCase();
  const effort = (EFFORTS as readonly string[]).includes(requested ?? "") ? requested as LiveReasoningEffort : LIVE_REASONING_EFFORT;
  // Los modelos gpt-4.x no razonan: enviarles `reasoning` haría fallar la sesión.
  return { model, reasoning: /^gpt-4/i.test(model) ? null : { effort } };
}

export const fallbackIntelligence = (): LiveIntelligence => ({ model: LIVE_FALLBACK_DELEGATION_MODEL, reasoning: null });

/** ¿El rechazo de OpenAI apunta al modelo de delegación o al razonamiento (y conviene reintentar con el anterior)? */
export function isDelegationConfigRejection(status: number, code: string, param: string): boolean {
  if (![400, 403, 404].includes(status)) return false;
  const field = param.replace(/^session\./, "");
  // A malformed tool, instruction or SDP is not evidence of model incompatibility.
  if (field) return /^(?:delegation\.responses\.)?(?:reasoning(?:\.effort)?)$/.test(field)
    || field === "delegation.responses.model";
  return code === "model_not_found";
}
