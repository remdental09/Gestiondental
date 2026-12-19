import { GPT_LIVE_MODEL } from "./live-usage.ts";
import { fallbackIntelligence, isDelegationConfigRejection, type LiveIntelligence } from "./live-intelligence.ts";

export type LiveVoiceModel = typeof GPT_LIVE_MODEL;
type Rejection = { status: number; code: string; param: string };
type OpenSession = (model: LiveVoiceModel, intelligence: LiveIntelligence) => Promise<Response>;

async function rejected(response: Response): Promise<Rejection> {
  let error: Record<string, unknown> = {};
  try {
    const payload = await response.clone().json() as { error?: unknown };
    if (payload?.error && typeof payload.error === "object" && !Array.isArray(payload.error)) {
      error = payload.error as Record<string, unknown>;
    }
  } catch { /* Non-JSON upstream rejection. */ }
  return { status: response.status, code: String(error.code ?? ""), param: String(error.param ?? "") };
}

/** Solo Live 1.1: no sondear 1.2 hasta una futura autorización explícita. */
export async function startLiveWithFallback(
  open: OpenSession,
  initial: LiveIntelligence,
  onRetry?: (error: Rejection, nextModel: LiveVoiceModel) => void,
): Promise<{ upstream: Response; model: LiveVoiceModel; intelligence: LiveIntelligence }> {
  const model = GPT_LIVE_MODEL;
  let intelligence = initial;
  let upstream = await open(model, intelligence);
  if (!upstream.ok) {
    const error = await rejected(upstream);
    if (isDelegationConfigRejection(error.status, error.code, error.param)
      && (intelligence.model !== fallbackIntelligence().model || intelligence.reasoning !== null)) {
      intelligence = fallbackIntelligence();
      onRetry?.(error, model);
      upstream = await open(model, intelligence);
    }
  }
  return { upstream, model, intelligence };
}
