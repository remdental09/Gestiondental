import { DEFAULT_FALLBACK_MODEL, DEFAULT_PRIMARY_MODEL, estimateModelCostMicros, isLiveVoiceModel, LIVE_MODEL_SPECS } from "./live-models.ts";

/** Modelo principal de voz por defecto (el efectivo de cada sesión se decide en lib/live-models.ts). */
export const GPT_LIVE_MODEL = DEFAULT_PRIMARY_MODEL;

// Todas las versiones de voz que SpeakDent abre cuentan en el gasto (principal y respaldo).
export function isSpeakDentLiveModel(model: unknown): boolean {
  return isLiveVoiceModel(model);
}
export const GPT_LIVE_ACTIVE_USD_PER_MINUTE = LIVE_MODEL_SPECS[DEFAULT_FALLBACK_MODEL].activeUsdPerMinute;
export const GPT_LIVE_STANDBY_USD_PER_MINUTE = LIVE_MODEL_SPECS[DEFAULT_FALLBACK_MODEL].standbyUsdPerMinute;
export const MAX_LIVE_USAGE_SECONDS = 24 * 60 * 60;

export type LiveUsageSeconds = {
  seconds: number;
  active_seconds: number;
  paused_seconds: number;
};

const wholeSeconds = (value: unknown): number | null => {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= MAX_LIVE_USAGE_SECONDS
    ? Math.floor(number)
    : null;
};

/** Normaliza el evento acumulado de GPT-Live sin sumar eventos anteriores. */
export function normalizeLiveUsage(value: unknown): LiveUsageSeconds | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const seconds = wholeSeconds(input.seconds);
  if (seconds === null) return null;
  const paused = wholeSeconds(input.paused_seconds);
  const active = wholeSeconds(input.active_seconds);
  const pausedSeconds = Math.min(seconds, paused ?? 0);
  const activeSeconds = Math.min(seconds - pausedSeconds, active ?? seconds - pausedSeconds);
  return { seconds, active_seconds: activeSeconds, paused_seconds: pausedSeconds };
}

/** El costo por duración en USD expresado en microdólares para evitar errores de coma flotante al sumar. */
export function estimateLiveCostMicros(activeSeconds: number, standbySeconds: number, model: unknown = DEFAULT_FALLBACK_MODEL): number {
  return estimateModelCostMicros(model, activeSeconds, standbySeconds);
}

export function liveUsdFromMicros(value: unknown): number {
  const micros = Number(value);
  return Number.isFinite(micros) ? micros / 1_000_000 : 0;
}
