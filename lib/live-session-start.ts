import { GPT_LIVE_MODEL } from "./live-usage.ts";
import { fallbackIntelligence, isDelegationConfigRejection, type LiveIntelligence } from "./live-intelligence.ts";

export const LIVE_FALLBACK_MODEL = "gpt-live-1.1";
export type LiveVoiceModel = typeof GPT_LIVE_MODEL | typeof LIVE_FALLBACK_MODEL;
const RETRY_AFTER_MS = 5 * 60_000;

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

export function isVoiceModelRejection({ status, code, param }: Rejection): boolean {
  if (![400, 403, 404].includes(status) || code !== "model_not_found") return false;
  const field = param.replace(/^session\./, "");
  // With no field, the provider may mean either model. Try the previous voice with
  // the same backend first: retain intelligence unless it too is rejected.
  return field === "" || field === "model";
}

/** A short in-memory cooldown avoids one known 404 per call on the same Worker.
 * It expires automatically and does not persist API keys or any clinical data. */
export function createLiveSessionStarter(now = Date.now) {
  let preferPreviousUntil = 0;
  return async function start(
    open: OpenSession,
    initial: LiveIntelligence,
    onRetry?: (error: Rejection, nextModel: LiveVoiceModel) => void,
  ): Promise<{ upstream: Response; model: LiveVoiceModel; intelligence: LiveIntelligence }> {
    let model: LiveVoiceModel = now() < preferPreviousUntil ? LIVE_FALLBACK_MODEL : GPT_LIVE_MODEL;
    let intelligence = initial;
    let fellBackVoice = false;
    let fellBackBackend = false;
    // At most one voice fallback and one backend fallback. Never replay a
    // successful start, a network exception, rate limit or unknown server error.
    for (let attempt = 0; ; attempt++) {
      const upstream = await open(model, intelligence);
      if (upstream.ok) {
        if (fellBackVoice) preferPreviousUntil = now() + RETRY_AFTER_MS;
        else if (model === GPT_LIVE_MODEL) preferPreviousUntil = 0;
        return { upstream, model, intelligence };
      }
      if (attempt >= 2) return { upstream, model, intelligence };
      const error = await rejected(upstream);
      if (model === GPT_LIVE_MODEL && isVoiceModelRejection(error)) {
        model = LIVE_FALLBACK_MODEL;
        fellBackVoice = true;
      } else if (!fellBackBackend && isDelegationConfigRejection(error.status, error.code, error.param)
        && (intelligence.model !== fallbackIntelligence().model || intelligence.reasoning !== null)) {
        intelligence = fallbackIntelligence();
        fellBackBackend = true;
      } else {
        return { upstream, model, intelligence };
      }
      onRetry?.(error, model);
    }
  };
}

export const startLiveWithFallback = createLiveSessionStarter();
