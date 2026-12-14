/**
 * Medidor del micrófono durante la conversación con Niza (14-dic-2026: «Niza no me escucha en mi PC»,
 * Niza saludaba pero no oía). Muestra qué micrófono usa el navegador y si le llega sonido, para distinguir
 * un micrófono equivocado o mudo en el equipo de un problema de la conversación.
 */

/** Por debajo de esto (RMS de 0 a 1) se cuenta como silencio total: un micrófono abierto siempre capta algo de ruido. */
export const MIC_SILENCE_RMS = 0.002;
/** Silencio total continuo que se avisa como micrófono sin sonido. */
export const MIC_SILENT_WARN_MS = 6_000;

export type MicLevelVerdict = "sound" | "quiet" | "silent";

/** «sound»: hubo voz o ruido hace poco; «quiet»: aún no cumple el plazo; «silent»: sin ninguna señal por MIC_SILENT_WARN_MS. */
export function micLevelVerdict(lastSignalAt: number, startedAt: number, now: number): MicLevelVerdict {
  if (lastSignalAt > 0 && now - lastSignalAt < MIC_SILENT_WARN_MS) return "sound";
  const since = lastSignalAt > 0 ? lastSignalAt : startedAt;
  return now - since >= MIC_SILENT_WARN_MS ? "silent" : "quiet";
}

export function rms(samples: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return samples.length ? Math.sqrt(sum / samples.length) : 0;
}

/** Nombre legible del micrófono que entrega el navegador (sin el código entre paréntesis de Windows/USB). */
export function micName(label: string | undefined | null): string {
  const clean = (label ?? "").replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, "").trim();
  return clean || "micrófono predeterminado";
}

export function micLevelText(verdict: MicLevelVerdict, label: string): string {
  const name = micName(label);
  if (verdict === "silent") return `No llega sonido de «${name}». Revisa que no esté silenciado o elige otro micrófono en Chrome (candado junto a la dirección → Micrófono).`;
  return `Micrófono: ${name}`;
}
