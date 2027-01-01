import { fallbackIntelligence, isDelegationConfigRejection, type LiveIntelligence } from "./live-intelligence.ts";
import { isVoiceModelRejection, type LiveModelChoice, type LiveRejection, type LiveVoiceModelId } from "./live-models.ts";

export type LiveVoiceModel = LiveVoiceModelId;
type OpenSession = (model: LiveVoiceModel, intelligence: LiveIntelligence) => Promise<Response>;

export type LiveStartAttempt = { model: LiveVoiceModel; ok: boolean; status: number; code: string; param: string; latencyMs: number };

async function rejected(response: Response): Promise<LiveRejection> {
  let error: Record<string, unknown> = {};
  try {
    const payload = await response.clone().json() as { error?: unknown };
    if (payload?.error && typeof payload.error === "object" && !Array.isArray(payload.error)) {
      error = payload.error as Record<string, unknown>;
    }
  } catch { /* Non-JSON upstream rejection. */ }
  return { status: response.status, code: String(error.code ?? ""), param: String(error.param ?? "") };
}

/**
 * Abre la sesión con el modelo elegido (lib/live-models.ts chooseLiveModel) y, como máximo, una vez con el respaldo
 * y una vez con la delegación anterior. Solo se cambia ante un rechazo HTTP explícito, cuando OpenAI no creó nada:
 * así nunca hay dos sesiones facturables. Una excepción de red se propaga (la ruta conserva la reserva).
 */
export async function startLiveWithFallback(
  open: OpenSession,
  initial: LiveIntelligence,
  choice: Pick<LiveModelChoice, "model" | "fallback">,
  onRetry?: (error: LiveRejection, nextModel: LiveVoiceModel, kind: "voice" | "delegation") => void,
  clock: () => number = () => Date.now(),
): Promise<{ upstream: Response; model: LiveVoiceModel; intelligence: LiveIntelligence; fellBack: boolean; attempts: LiveStartAttempt[] }> {
  let model = choice.model;
  let intelligence = initial;
  let fellBack = false;
  let backendFellBack = false;
  const attempts: LiveStartAttempt[] = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    const began = clock();
    const upstream = await open(model, intelligence);
    const latencyMs = clock() - began;
    if (upstream.ok) {
      attempts.push({ model, ok: true, status: upstream.status, code: "", param: "", latencyMs });
      return { upstream, model, intelligence, fellBack, attempts };
    }
    const error = await rejected(upstream);
    attempts.push({ model, ok: false, ...error, latencyMs });
    if (attempt === 2) return { upstream, model, intelligence, fellBack, attempts };
    if (!fellBack && choice.fallback && choice.fallback !== model && isVoiceModelRejection(error)) {
      model = choice.fallback;
      fellBack = true;
      onRetry?.(error, model, "voice");
    } else if (!backendFellBack && isDelegationConfigRejection(error.status, error.code, error.param)
      && (intelligence.model !== fallbackIntelligence().model || intelligence.reasoning !== null)) {
      intelligence = fallbackIntelligence();
      backendFellBack = true;
      onRetry?.(error, model, "delegation");
    } else {
      return { upstream, model, intelligence, fellBack, attempts };
    }
  }
  throw new Error("unreachable");
}
