/** Detector local de transitorios. No conserva muestras ni necesita reconocimiento de voz. */
export const CLAP_MIN_GAP_MS = 180;
export const CLAP_MAX_GAP_MS = 1200;

export function clapFrameFeatures(samples: Float32Array) {
  let peak = 0, energy = 0, difference = 0;
  for (let i = 0; i < samples.length; i++) {
    const value = samples[i]!;
    peak = Math.max(peak, Math.abs(value));
    energy += value * value;
    if (i) { const delta = value - samples[i - 1]!; difference += delta * delta; }
  }
  const rms = Math.sqrt(energy / Math.max(1, samples.length));
  return {
    peak, rms,
    crest: rms ? peak / rms : 0,
    highFrequencyRatio: energy ? Math.sqrt(difference / energy) : 0,
  };
}

export class DoubleClapDetector {
  private startedAt: number | null = null;
  private noise = 0.008;
  private firstAt: number | null = null;
  private quietSince: number | null = null;
  private readyForImpulse = false;
  private finished = false;

  /** Devuelve 0, 1 o 2 aplausos. El segundo solo cuenta tras silencio y dentro del intervalo. */
  process(samples: Float32Array, now: number): 0 | 1 | 2 {
    if (this.finished) return 2;
    this.startedAt ??= now;
    const frame = clapFrameFeatures(samples);
    if (now - this.startedAt < 300) {
      this.noise = Math.min(0.04, Math.max(0.002, this.noise * 0.9 + frame.rms * 0.1));
      return 0;
    }
    if (this.firstAt !== null && now - this.firstAt > CLAP_MAX_GAP_MS) this.firstAt = null;
    const threshold = Math.max(0.075, this.noise * 5);
    if (frame.peak < threshold * 0.55) {
      this.quietSince ??= now;
      if (now - this.quietSince >= 40) this.readyForImpulse = true;
      this.noise = Math.min(0.04, Math.max(0.002, this.noise * 0.97 + frame.rms * 0.03));
    } else {
      this.quietSince = null;
      const impulse = frame.peak >= threshold && frame.crest >= 2.8 && frame.highFrequencyRatio >= 0.35;
      if (this.readyForImpulse && impulse) {
        this.readyForImpulse = false;
        if (this.firstAt !== null && now - this.firstAt >= CLAP_MIN_GAP_MS && now - this.firstAt <= CLAP_MAX_GAP_MS) {
          this.finished = true;
          return 2;
        }
        if (this.firstAt === null) this.firstAt = now;
      }
    }
    return this.firstAt === null ? 0 : 1;
  }
}
