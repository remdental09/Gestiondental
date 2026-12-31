/**
 * Detector local de dos aplausos. Las muestras no se guardan ni se envían.
 *
 * Solo valen DOS golpes secos, parecidos entre sí y aislados: silencio antes, silencio después y nada en medio.
 * Eso separa un doble aplauso de teclear, hacer clic, conversar o dejar instrumental en la bandeja
 * (Luis, 31-dic-2026: «se está encendiendo con cualquier cosa»). La separación entre uno y otro puede variar
 * mucho, porque no todos aplauden igual, y se mide entre muestras de audio, no entre cuadros.
 */
export const CLAP_MIN_GAP_MS = 150;
export const CLAP_MAX_GAP_MS = 1200;
/** Silencio exigido antes del primero. */
export const CLAP_BEFORE_MS = 500;
/** Silencio exigido después del segundo: crece con el ritmo, para que tres o más aplausos no valgan. */
export const clapConfirmMs = (gap: number) => Math.min(800, Math.max(400, gap * 1.15));
/** Cuánto pueden diferir en volumen y en brillo los dos aplausos de una misma persona. */
const CLAP_LEVEL_RATIO = 2.5;
const CLAP_BRIGHTNESS_RATIO = 1.7;
// Eco de un aplauso en una sala con superficies duras: cuánto puede durar y con qué rapidez baja.
const CLAP_TAIL_MS = 450;
const CLAP_TAIL_DECAY_MS = 130;
// Medido en grabaciones: las palmas quedan entre 1,6 y 4,4 kHz; las teclas y clics, sobre 4,9 kHz; los golpes en
// la mesa o la puerta, bajo 1,4 kHz.
const CLAP_MIN_BRIGHTNESS_HZ = 1400;
const CLAP_MAX_BRIGHTNESS_HZ = 4600;

export function clapFrameFeatures(samples: Float32Array, sampleRate = 48000) {
  let peak = 0, energy = 0, windowEnergy = 0, maxWindowEnergy = 0;
  const windowSize = Math.max(1, Math.round(sampleRate * 0.006));
  for (let i = 0; i < samples.length; i++) {
    const value = samples[i]!;
    peak = Math.max(peak, Math.abs(value));
    const square = value * value;
    energy += square;
    windowEnergy += square;
    if (i >= windowSize) windowEnergy -= samples[i - windowSize]! ** 2;
    maxWindowEnergy = Math.max(maxWindowEnergy, windowEnergy);
  }
  const rms = Math.sqrt(energy / Math.max(1, samples.length));
  return { peak, rms, crest: rms ? peak / rms : 0, concentration: energy ? maxWindowEnergy / energy : 0 };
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

/** Energía y variación medias de un tramo; juntas dan su brillo (frecuencia media). */
function power(samples: Float32Array, from: number, to: number) {
  let energy = 0, difference = 0;
  const start = Math.max(1, from), end = Math.min(samples.length, to);
  for (let i = start; i < end; i++) {
    energy += samples[i]! ** 2;
    difference += (samples[i]! - samples[i - 1]!) ** 2;
  }
  const n = Math.max(1, end - start);
  return { energy: energy / n, difference: difference / n };
}

/** Dónde empieza el golpe de la ventana: la primera muestra que ya alcanza buena parte de su altura. */
function onsetOf(samples: Float32Array, peak: number) {
  let i = 0;
  while (i < samples.length && Math.abs(samples[i]!) < peak * 0.35) i++;
  return i;
}

type Clap = { at: number; level: number; brightness: number; rms: number };

export class DoubleClapDetector {
  private sampleRate: number;
  private startedAt: number | null = null;
  private noise = 0.008;
  private background = { energy: 0, difference: 0 };
  private first: Clap | null = null;
  private second: Clap | null = null;
  private last: Clap | null = null;
  private quietSince: number | null = null;
  private soundSince: number | null = null;
  /** Último sonido que no fue parte de un par válido. */
  private otherSoundAt = -Infinity;
  private ready = false;
  private finished = false;

  constructor(sampleRate = 48000) { this.sampleRate = sampleRate; }

  private hearBackground(samples: Float32Array) {
    const now = power(samples, 0, samples.length);
    this.background.energy = this.background.energy * 0.9 + now.energy * 0.1;
    this.background.difference = this.background.difference * 0.9 + now.difference * 0.1;
  }

  private reject(at: number) {
    this.otherSoundAt = Math.max(this.otherSoundAt, at);
    this.first = this.second = null;
  }

  private strike(clap: Clap) {
    this.last = clap;
    this.ready = false;
    this.soundSince = null;
    if (!this.first) {
      if (clap.at - this.otherSoundAt >= CLAP_BEFORE_MS) this.first = clap;
      else this.reject(clap.at);
      return;
    }
    const gap = clap.at - this.first.at;
    const ratio = (a: number, b: number) => Math.max(a, b) / Math.max(1e-6, Math.min(a, b));
    if (!this.second && gap >= CLAP_MIN_GAP_MS && gap <= CLAP_MAX_GAP_MS &&
        ratio(clap.level, this.first.level) <= CLAP_LEVEL_RATIO &&
        ratio(clap.brightness, this.first.brightness) <= CLAP_BRIGHTNESS_RATIO) this.second = clap;
    else this.reject(clap.at);
  }

  /** `now` es el tiempo (ms) de la última muestra. Devuelve 2 una vez confirmado el par. */
  process(samples: Float32Array, now: number): 0 | 1 | 2 {
    if (this.finished) return 2;
    this.startedAt ??= now;
    const frame = clapFrameFeatures(samples, this.sampleRate);
    if (now - this.startedAt < 300) {
      this.background = power(samples, 0, samples.length);
      this.noise = Math.min(0.04, Math.max(0.002, this.noise * 0.9 + frame.rms * 0.1));
      return 0;
    }
    if (this.first && !this.second && now - this.first.at > CLAP_MAX_GAP_MS + 50) this.reject(this.first.at);
    const threshold = Math.max(0.1, this.noise * 7);
    const activityFloor = Math.max(0.012, this.noise * 2.5);
    const ms = this.sampleRate / 1000;
    const onset = onsetOf(samples, frame.peak);
    const at = now - (samples.length - onset) / ms;
    const sinceLast = this.last ? now - this.last.at : Infinity;
    // El eco de un aplauso baja en seguida; una voz o un ruido que empieza se mantiene o sube.
    const decaying = !!this.last && sinceLast < CLAP_TAIL_MS &&
      frame.rms <= this.last.rms * 1.05 * Math.exp(-Math.max(0, sinceLast - 45) / CLAP_TAIL_DECAY_MS);
    const sameStrike = !!this.last && at - this.last.at < 60;
    // Un golpe salta de golpe sobre lo que sonaba antes. No depende del eco ni de lo que venga después.
    const before = power(samples, 0, onset - Math.round(ms));
    const sudden = onset >= 4 * ms && frame.peak >= 6 * Math.sqrt(before.energy);
    const loud = frame.peak >= threshold;
    // Recién entra en la ventana: se juzga en la siguiente, cuando se oye completo.
    if (loud && sudden && !sameStrike && samples.length - onset < 12 * ms) return this.first ? 1 : 0;
    const strike = power(samples, onset - Math.round(ms), onset + Math.round(12 * ms));
    const energy = strike.energy - this.background.energy;
    const brightness = energy <= 0 ? 0 : Math.asin(Math.min(1,
      Math.sqrt(Math.max(0, strike.difference - this.background.difference) / energy) / 2)) * this.sampleRate / Math.PI;
    const impulse = loud && sudden && brightness >= CLAP_MIN_BRIGHTNESS_HZ && brightness <= CLAP_MAX_BRIGHTNESS_HZ;
    // Una tecla, un clic o un golpe suave no es un aplauso, pero muestra que no hay silencio alrededor.
    const echo = !!this.last && at - this.last.at < CLAP_TAIL_MS && frame.peak < this.last.level * 0.35;
    if (!impulse && sudden && !sameStrike && !echo && frame.peak >= Math.max(0.025, this.noise * 7)) this.reject(at);

    if (frame.rms >= activityFloor && frame.concentration < 0.60 && !decaying &&
        voicePeriodicity(samples, this.sampleRate) >= 0.65) {
      this.soundSince = this.quietSince = null;
      this.ready = false;
      this.reject(now);
      return 0;
    }
    if (sameStrike && this.last && frame.peak >= threshold) {
      this.last.level = Math.max(this.last.level, frame.peak);
      this.last.rms = Math.max(this.last.rms, frame.rms);
    }
    const quiet = frame.peak < threshold * 0.8 && frame.rms < activityFloor;
    if (quiet) {
      this.soundSince = null;
      this.quietSince ??= now;
      if (now - this.quietSince >= 40) this.ready = true;
      this.noise = Math.min(0.04, Math.max(0.002, this.noise * 0.97 + frame.rms * 0.03));
      this.hearBackground(samples);
    } else {
      this.quietSince = null;
      // Con eco no llega a haber silencio entre dos aplausos: basta que el primero haya bajado.
      if (this.last && decaying && !impulse && sinceLast >= 90 && frame.rms < this.last.rms * 0.4) this.ready = true;
      if (impulse && !sameStrike && this.ready) {
        this.strike({ at, level: frame.peak, brightness, rms: frame.rms });
      } else if (sinceLast >= 85 && !decaying && !sameStrike) {
        this.ready = false;
        this.soundSince ??= now;
        if (now - this.soundSince >= 60 || (frame.peak >= threshold && !impulse)) {
          this.reject(now);
          // Un ruido parejo (compresor, aspiración, ventilador) pasa a ser el nuevo fondo; si no,
          // el detector quedaba sordo hasta que se apagara.
          if (frame.concentration < 0.3) {
            this.noise = Math.min(0.06, this.noise * 0.95 + frame.rms * 0.05);
            this.hearBackground(samples);
          }
        }
      }
    }
    if (this.first && this.second && now - this.second.at >= clapConfirmMs(this.second.at - this.first.at)) {
      this.finished = true;
      return 2;
    }
    return this.first ? 1 : 0;
  }
}
