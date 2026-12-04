/** One provider budget, including fallback; the client also allows time to upload. */
export const AUDIO_PROVIDER_TIMEOUT_MS = 90_000;
export const AUDIO_UPLOAD_TIMEOUT_MS = 120_000;
export const AUDIO_CONFIG_TIMEOUT_MS = 10_000;
export const AUDIO_BODY_TIMEOUT_MS = 20_000;

/** New clients report elapsed capture time; old clients retain the size estimate. */
export function recordingSeconds(duration: FormDataEntryValue | null, bytes: number): number {
  if (duration === null) return Math.max(1, Math.round(bytes / 8000));
  const ms = typeof duration === "string" && duration.trim() ? Number(duration) : NaN;
  if (!Number.isFinite(ms) || ms < 300 || ms > 250_000) throw new Error("Duración de grabación inválida. Vuelve a dictar.");
  return Math.max(1, Math.ceil(ms / 1000));
}
