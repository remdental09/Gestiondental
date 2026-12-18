/** Detector local de dos aplausos. Las muestras no se guardan ni se envían. */
export const CLAP_MIN_GAP_MS = 180;
export const CLAP_MAX_GAP_MS = 1200;
export const CLAP_SPEECH_GUARD_MS = 240;
export const CLAP_CONFIRM_MS = 220;

export function clapFrameFeatures(samples: Float32Array, sampleRate = 48000) {
  let peak = 0, energy = 0, difference = 0, windowEnergy = 0, maxWindowEnergy = 0;
  const windowSize = Math.max(1, Math.round(sampleRate * 0.006));
  for (let i = 0; i < samples.length; i++) {
    const value = samples[i]!;
    peak = Math.max(peak, Math.abs(value));
    const square = value * value;
    energy += square;
    windowEnergy += square;
    if (i >= windowSize) windowEnergy -= samples[i - windowSize]! ** 2;
    maxWindowEnergy = Math.max(maxWindowEnergy, windowEnergy);
    if (i) { const delta = value - samples[i - 1]!; difference += delta * delta; }
  }
  const rms = Math.sqrt(energy / Math.max(1, samples.length));
  return {
    peak, rms,
    crest: rms ? peak / rms : 0,
    highFrequencyRatio: energy ? Math.sqrt(difference / energy) : 0,
    concentration: energy ? maxWindowEnergy / energy : 0,
  };
}

// La voz sonora suele repetir su forma de onda durante varios períodos.
// Se promedia antes de reducir la frecuencia para evitar aliasing.
export function voicePeriodicity(samples: Float32Array, sampleRate = 48000) {
  const stride = Math.max(1, Math.ceil(sampleRate / 12000));
  const length = Math.floor(samples.length / stride);
  const reduced = new Float32Array(length);
  let mean = 0;
  for (let i = 0; i < length; i++) {
    let value = 0;
    for (let j = 0; j < stride; j++) value += samples[i * stride + j]!;
    reduced[i] = value / stride;
    mean += reduced[i]!;
  }
  if (!length) return 0;
  mean /= length;
  for (let i = 0; i < length; i++) reduced[i] = reduced[i]! - mean;
  const reducedRate = sampleRate / stride;
  const minLag = Math.max(2, Math.floor(reducedRate / 400));
  const maxLag = Math.min(Math.floor(length / 2), Math.ceil(reducedRate / 75));
  let best = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let cross = 0, a = 0, b = 0;
    for (let i = lag; i < length; i++) {
      const x = reduced[i]!, y = reduced[i - lag]!;
      cross += x * y; a += x * x; b += y * y;
    }
    if (a && b) best = Math.max(best, cross / Math.sqrt(a * b));
  }
  return best;
}

export class DoubleClapDetector {
  private sampleRate: number;
  private startedAt: number | null = null;
  private noise = 0.008;
  private firstAt: number | null = null;
  private pairAt: number | null = null;
  private quietSince: number | null = null;
  private nonImpulseSince: number | null = null;
  private lastImpulseAt: number | null = null;
  private lastSpeechAt = -Infinity;
  private readyForImpulse = false;
  private finished = false;

  constructor(sampleRate = 48000) { this.sampleRate = sampleRate; }

  private rejectSpeech(now: number) {
    this.lastSpeechAt = now;
    this.firstAt = null;
    this.pairAt = null;
    this.quietSince = null;
    this.readyForImpulse = false;
  }

  /** Confirma el par después de una breve pausa para descartar voz cercana. */
  process(samples: Float32Array, now: number): 0 | 1 | 2 {
    if (this.finished) return 2;
    this.startedAt ??= now;
    const frame = clapFrameFeatures(samples, this.sampleRate);
    if (now - this.startedAt < 300) {
      this.noise = Math.min(0.04, Math.max(0.002, this.noise * 0.9 + frame.rms * 0.1));
      return 0;
    }
    if (this.firstAt !== null && now - this.firstAt > CLAP_MAX_GAP_MS) this.firstAt = null;
    const threshold = Math.max(0.075, this.noise * 5);
    const activityFloor = Math.max(0.012, this.noise * 2.5);
    const impulse = frame.peak >= threshold && frame.crest >= 2.8 &&
      frame.highFrequencyRatio >= 0.35 && frame.concentration >= 0.45;
    const voiced = frame.rms >= activityFloor && frame.concentration < 0.60 &&
      voicePeriodicity(samples, this.sampleRate) >= 0.65;

    if (voiced) {
      this.nonImpulseSince = null;
      this.rejectSpeech(now);
      return 0;
    }
    const quiet = frame.peak < threshold * 0.55 && frame.rms < activityFloor;
    if (quiet) {
      this.nonImpulseSince = null;
      this.quietSince ??= now;
      if (now - this.quietSince >= 40) this.readyForImpulse = true;
      this.noise = Math.min(0.04, Math.max(0.002, this.noise * 0.97 + frame.rms * 0.03));
    } else {
      this.quietSince = null;
      const recentImpulse = this.lastImpulseAt !== null && now - this.lastImpulseAt < 85;
      if (this.readyForImpulse && impulse && now - this.lastSpeechAt >= CLAP_SPEECH_GUARD_MS) {
        this.readyForImpulse = false;
        this.lastImpulseAt = now;
        this.nonImpulseSince = null;
        if (this.pairAt !== null) {
          this.pairAt = null;
          this.firstAt = now;
        } else if (this.firstAt !== null && now - this.firstAt >= CLAP_MIN_GAP_MS && now - this.firstAt <= CLAP_MAX_GAP_MS) {
          this.pairAt = now;
          this.firstAt = null;
        } else if (this.firstAt === null) this.firstAt = now;
      } else if (!recentImpulse && frame.rms >= activityFloor) {
        this.nonImpulseSince ??= now;
        if (now - this.nonImpulseSince >= 60) {
          this.rejectSpeech(now);
          return 0;
        }
        this.readyForImpulse = false;
      } else {
        this.readyForImpulse = false;
      }
    }
    if (this.pairAt !== null && now - this.pairAt >= CLAP_CONFIRM_MS &&
        now - this.lastSpeechAt >= CLAP_SPEECH_GUARD_MS) {
      this.finished = true;
      return 2;
    }
    return this.firstAt !== null || this.pairAt !== null ? 1 : 0;
  }
}
