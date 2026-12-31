/** Detector local de dos aplausos. Las muestras no se guardan ni se envían. */
export const CLAP_MIN_GAP_MS = 140;
export const CLAP_MAX_GAP_MS = 1200;
export const CLAP_SPEECH_GUARD_MS = 240;
export const CLAP_CONFIRM_MS = 220;
// Eco de un aplauso en una sala con superficies duras: cuánto puede durar y con qué rapidez baja.
const CLAP_TAIL_MS = 450;
const CLAP_TAIL_DECAY_MS = 130;
// Un aplauso de verdad concentra su sonido entre 1 y 3 kHz; un golpe en la mesa o la puerta queda por debajo.
const CLAP_MIN_BRIGHTNESS_HZ = 1200;

export function clapFrameFeatures(samples: Float32Array, sampleRate = 48000) {
  let peak = 0, energy = 0, difference = 0, windowEnergy = 0, maxWindowEnergy = 0;
  let peakAt = 0;
  const windowSize = Math.max(1, Math.round(sampleRate * 0.006));
  for (let i = 0; i < samples.length; i++) {
    const value = samples[i]!;
    if (Math.abs(value) > peak) { peak = Math.abs(value); peakAt = i; }
    const square = value * value;
    energy += square;
    windowEnergy += square;
    if (i >= windowSize) windowEnergy -= samples[i - windowSize]! ** 2;
    maxWindowEnergy = Math.max(maxWindowEnergy, windowEnergy);
    if (i) { const delta = value - samples[i - 1]!; difference += delta * delta; }
  }
  const rms = Math.sqrt(energy / Math.max(1, samples.length));
  // Cuánto salta el golpe sobre lo que sonaba justo antes. No depende del eco que venga después.
  const before = peakAt - Math.round(sampleRate * 0.004);
  let attack = 0;
  if (before >= sampleRate * 0.004) {
    let previous = 0;
    for (let i = 0; i < before; i++) previous += samples[i]! ** 2;
    attack = peak / Math.max(1e-6, Math.sqrt(previous / before));
  }
  return {
    peak, rms, attack,
    crest: rms ? peak / rms : 0,
    // Frecuencia media del sonido, en Hz: no depende de la frecuencia de muestreo del micrófono.
    brightness: energy ? Math.asin(Math.min(1, Math.sqrt(difference / energy) / 2)) * sampleRate / Math.PI : 0,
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
  private impulseRms = 0;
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
    const threshold = Math.max(0.06, this.noise * 6);
    const activityFloor = Math.max(0.012, this.noise * 2.5);
    const impulse = frame.peak >= threshold && frame.crest >= 2.8 &&
      frame.brightness >= CLAP_MIN_BRIGHTNESS_HZ && (frame.concentration >= 0.45 || frame.attack >= 8);
    const voiced = frame.rms >= activityFloor && frame.concentration < 0.60 &&
      voicePeriodicity(samples, this.sampleRate) >= 0.65;

    // El eco de un aplauso baja en seguida; una voz o un ruido que empieza se mantiene o sube.
    const sinceImpulse = this.lastImpulseAt === null ? Infinity : now - this.lastImpulseAt;
    if (sinceImpulse < 45) this.impulseRms = Math.max(this.impulseRms, impulse ? frame.rms : 0);
    const decaying = sinceImpulse < CLAP_TAIL_MS &&
      frame.rms <= this.impulseRms * 1.05 * Math.exp(-Math.max(0, sinceImpulse - 45) / CLAP_TAIL_DECAY_MS);

    if (voiced && !decaying) {
      this.nonImpulseSince = null;
      this.rejectSpeech(now);
      return 0;
    }
    const quiet = frame.peak < threshold * 0.8 && frame.rms < activityFloor;
    if (quiet) {
      this.nonImpulseSince = null;
      this.quietSince ??= now;
      if (now - this.quietSince >= 40) this.readyForImpulse = true;
      this.noise = Math.min(0.04, Math.max(0.002, this.noise * 0.97 + frame.rms * 0.03));
    } else {
      this.quietSince = null;
      const recentImpulse = sinceImpulse < 85 || decaying;
      // Con eco no llega a haber silencio entre dos aplausos: basta que el primero haya bajado.
      if (decaying && !impulse && sinceImpulse >= 90 && frame.rms < this.impulseRms * 0.4) this.readyForImpulse = true;
      if (this.readyForImpulse && impulse && now - this.lastSpeechAt >= CLAP_SPEECH_GUARD_MS) {
        this.readyForImpulse = false;
        this.lastImpulseAt = now;
        this.impulseRms = frame.rms;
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
          // Un ruido parejo (compresor, aspiración, ventilador) pasa a ser el nuevo fondo; si no,
          // el detector quedaba sordo hasta que se apagara.
          if (frame.concentration < 0.3) this.noise = Math.min(0.06, this.noise * 0.95 + frame.rms * 0.05);
          return 0;
        }
        this.readyForImpulse = false;
      } else if (!decaying) {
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
