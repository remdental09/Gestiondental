export const GPT_LIVE_MODEL = "gpt-live-1.2";

// Conservar el gasto del modelo anterior durante el mes de la migración.
export function isSpeakDentLiveModel(model: unknown): boolean {
  return model === GPT_LIVE_MODEL || model === "gpt-live-1.1";
}
export const GPT_LIVE_ACTIVE_USD_PER_MINUTE = 0.05;
export const GPT_LIVE_STANDBY_USD_PER_MINUTE = 0.02;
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
export function estimateLiveCostMicros(activeSeconds: number, standbySeconds: number): number {
  const active = Math.max(0, Math.floor(activeSeconds));
  const standby = Math.max(0, Math.floor(standbySeconds));
  const usd = active * GPT_LIVE_ACTIVE_USD_PER_MINUTE / 60
    + standby * GPT_LIVE_STANDBY_USD_PER_MINUTE / 60;
  return Math.round(usd * 1_000_000);
}

export function liveUsdFromMicros(value: unknown): number {
  const micros = Number(value);
  return Number.isFinite(micros) ? micros / 1_000_000 : 0;
}
