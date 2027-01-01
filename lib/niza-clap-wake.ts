import { DoubleClapDetector } from "./niza-clap-detector.ts";
import { applyMicProcessing } from "./mic-stream.ts";

/** Sin eco, filtro de ruido ni ganancia: el filtro de ruido borra justamente los golpes secos. */
export const CLAP_MIC: MediaTrackConstraints = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
export const CLAP_WORKLET = "/niza-clap-worklet.js";
/** Muestras por análisis: unos 43 ms, también si el equipo trabaja a 96 kHz. */
const clapWindow = (sampleRate: number) => 2048 * Math.max(1, Math.round(sampleRate / 48000));
/** Avance máximo entre análisis: deja oír en una misma ventana lo que hay antes y después de cada golpe. */
const CLAP_HOP_MS = 22;
/** Lectura por cuadros: guarda unos 170 ms, para no perder un golpe si la pantalla se atrasa. */
const CLAP_HISTORY = 4;
/** Si tras los aplausos no se abrió la conversación, se vuelve a escuchar. */
const CLAP_REARM_MS = 3000;

export type ClapWakeSnapshot = {
  state: "off" | "paused" | "starting" | "listening";
  count: 0 | 1;
  notice: string;
  armed: boolean;
};

export type ClapWakePlatform = {
  createContext: () => AudioContext | null;
  getStream: () => Promise<MediaStream>;
  releaseMic: () => void;
  requestFrame: (callback: FrameRequestCallback) => number;
  cancelFrame: (frame: number) => void;
};

type Capture = {
  stream?: MediaStream;
  source?: MediaStreamAudioSourceNode;
  tap?: AudioWorkletNode;
  frame?: number;
};

const loaded = new WeakSet<AudioContext>();
/** Entrega el audio completo; `null` si el navegador no lo admite y hay que leer por cuadros. */
async function clapTap(context: AudioContext): Promise<AudioWorkletNode | null> {
  if (!context.audioWorklet || typeof AudioWorkletNode === "undefined") return null;
  try {
    if (!loaded.has(context)) {
      const ready = context.audioWorklet.addModule(CLAP_WORKLET).then(() => true);
      ready.catch(() => undefined);
      if (!await Promise.race([ready, new Promise<false>(resolve => setTimeout(() => resolve(false), 3000))])) return null;
      loaded.add(context);
    }
    return new AudioWorkletNode(context, "niza-clap-tap", { numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
  } catch { return null; }
}

/** Mantiene la elección de escuchar entre conversaciones, con el micrófono libre durante ellas. */
export class NizaClapWake {
  private available = false;
  private enabled = false;
  private context: AudioContext | null = null;
  private capture: Capture | null = null;

  private offered?: MediaStream;
  private returning?: MediaStream;
  private expiry?: ReturnType<typeof setTimeout>;
  private rearm?: ReturnType<typeof setTimeout>;

  takeForVoice() {
    const stream = this.offered ?? this.capture?.stream;
    const track = stream?.getAudioTracks()[0];
    if (!this.enabled || !this.available || !stream?.active || !track?.enabled || track.muted || track.readyState !== "live") return null;
    track.onended = null;
    if (this.capture) this.capture.stream = undefined;
    this.offered = undefined;
    return stream;
  }

  clearReturn() {
    clearTimeout(this.expiry);
    this.returning?.getTracks().forEach(track => track.stop());
    this.returning = undefined;
  }

  // Una copia silenciada sobrevive al cierre del transporte sólo si siguen armados los aplausos.
  returnAfterVoice(stream: MediaStream) {
    this.clearReturn();
    const track = stream.getAudioTracks()[0];
    if (!this.enabled || !stream.active || track?.readyState !== "live" || track.muted) return;
    try {
      this.returning = stream.clone();
      this.returning.getTracks().forEach(t => { t.enabled = false; });
      this.expiry = setTimeout(() => this.clearReturn(), 15000);
    } catch { this.clearReturn(); }
  }

  private platform: ClapWakePlatform;
  private changed: (snapshot: ClapWakeSnapshot) => void;
  private wake: () => void;

  constructor(platform: ClapWakePlatform, changed: (snapshot: ClapWakeSnapshot) => void, wake: () => void) {
    this.platform = platform;
    this.changed = changed;
    this.wake = wake;
  }

  private publish(state: ClapWakeSnapshot["state"], count: 0 | 1 = 0, notice = "") {
    this.changed({ state, count, notice, armed: this.enabled });
  }

  setAvailable(available: boolean) {
    const changed = this.available !== available;
    this.available = available;
    if (!available) {
      if (changed) this.pause();
    } else if (this.enabled) this.start();
  }

  // Se llama desde el gesto del botón para habilitar AudioContext en móviles.
  enable() {
    if (!this.available || this.enabled) return;
    try { this.context = this.platform.createContext(); } catch { this.context = null; }
    if (!this.context) {
      this.stop("Este navegador no permite detectar aplausos con el micrófono.");
      return;
    }
    this.enabled = true;
    this.start();
  }

  // Libera la entrada de audio. El contexto queda disponible para rearmar sin otro clic.
  pause() {
    clearTimeout(this.rearm);
    const current = this.capture;
    this.capture = null;
    if (current) {
      if (current.frame !== undefined) this.platform.cancelFrame(current.frame);
      current.stream?.getTracks().forEach(track => { track.onended = null; track.stop(); });
      if (current.tap) current.tap.port.onmessage = null;
      try { current.source?.disconnect(); current.tap?.disconnect(); } catch { /* ya desconectado */ }
    }
    if (this.enabled) this.publish("paused");
  }

  stop(message = "", notify = true) {
    this.enabled = false;
    this.clearReturn();
    this.pause();
    const context = this.context;
    this.context = null;
    if (context) {
      try { void context.close().catch(() => undefined); } catch { /* ya cerrado */ }
    }
    if (notify) this.publish("off", 0, message);
  }

  private start() {
    const context = this.context;
    if (!this.available || !this.enabled || !context || this.capture) return;
    const current: Capture = {};
    this.capture = current;
    this.publish("starting");
    // resume() ocurre antes de esperar el permiso, durante el gesto inicial si corresponde.
    let resumed: Promise<boolean>;
    try {
      resumed = context.resume().then(() => true, () => false);
      this.platform.releaseMic();
    } catch {
      this.stop("No se pudo iniciar el audio para detectar aplausos.");
      return;
    }
    void (async () => {
      try {
        let stream = this.returning;
        const track = stream?.getAudioTracks()[0];
        if (stream?.active && track?.readyState === "live" && !track.muted) {
          clearTimeout(this.expiry);
          this.returning = undefined;
          track.enabled = true;
          if (!await applyMicProcessing(track, CLAP_MIC)) {
            stream.getTracks().forEach(t => t.stop());
            if (this.capture !== current) return;
            stream = await this.platform.getStream();
          }
        } else {
          this.clearReturn();
          stream = await this.platform.getStream();
        }
        if (this.capture !== current) { stream.getTracks().forEach(track => track.stop()); return; }
        current.stream = stream;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const audioReady = await Promise.race([
          resumed,
          new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), 5000); }),
        ]);
        if (timer !== undefined) clearTimeout(timer);
        if (this.capture !== current) return;
        if (!audioReady || context.state !== "running") throw new Error("audio-context");
        const source = context.createMediaStreamSource(stream);
        current.source = source;
        const samples = new Float32Array(clapWindow(context.sampleRate));
        const detector = new DoubleClapDetector(context.sampleRate);
        stream.getAudioTracks().forEach(track => {
          track.onended = () => {
            if (this.capture === current) this.stop("El micrófono se interrumpió. Vuelve a despertar a Niza.");
          };
        });
        let previous: 0 | 1 = 0;
        // Devuelve si hay que seguir escuchando.
        const examine = (now: number) => {
          const found = detector.process(samples, now);
          if (found === 2) {
            this.offered = current.stream;
            current.stream = undefined;
            try {
              this.pause();
              this.rearm = setTimeout(() => this.start(), CLAP_REARM_MS);
              this.wake();
            } finally {
              this.offered?.getTracks().forEach(t => { t.onended = null; t.stop(); });
              this.offered = undefined;
            }
            return false;
          }
          if (found !== previous) { previous = found; this.publish("listening", found); }
          return true;
        };
        // El hilo de audio entrega todo el sonido, sin huecos aunque la pantalla esté ocupada: leyendo solo
        // en cada cuadro de pantalla, una pausa de más de 43 ms se comía el aplauso.
        const tap = await clapTap(context);
        if (this.capture !== current) return;
        this.publish("listening");
        if (tap) {
          current.tap = tap;
          let heard = 0;
          tap.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
            if (this.capture !== current) return;
            samples.copyWithin(0, data.length);
            samples.set(data, samples.length - data.length);
            heard += data.length;
            examine(heard * 1000 / context.sampleRate);
          };
          source.connect(tap); // No se conecta a los parlantes.
          return;
        }
        const analyser = context.createAnalyser();
        analyser.fftSize = samples.length * CLAP_HISTORY;
        const history = new Float32Array(analyser.fftSize);
        const perMs = context.sampleRate / 1000;
        const spare = history.length - samples.length;
        let last: number | null = null;
        source.connect(analyser);
        const sample: FrameRequestCallback = now => {
          if (this.capture !== current) return;
          analyser.getFloatTimeDomainData(history);
          // A 30 cuadros por segundo una sola ventana por cuadro partía los golpes: se recorre lo transcurrido.
          const elapsed = Math.min(spare / perMs, Math.max(0, now - (last ?? now)));
          last = now;
          const steps = Math.max(1, Math.ceil(elapsed / CLAP_HOP_MS));
          for (let step = steps - 1; step >= 0; step--) {
            const back = elapsed * step / steps;
            const end = history.length - Math.round(back * perMs);
            samples.set(history.subarray(end - samples.length, end));
            if (!examine(now - back)) return;
          }
          current.frame = this.platform.requestFrame(sample);
        };
        current.frame = this.platform.requestFrame(sample);
      } catch (error) {
        if (this.capture !== current) return;
        const name = error instanceof Error ? error.name : "";
        this.stop(name === "NotAllowedError" || name === "PermissionDeniedError"
          ? "Permite el micrófono para despertar a Niza con aplausos."
          : error instanceof Error && error.message === "audio-context"
            ? "El navegador no pudo iniciar el audio. Toca Despertar a Niza para reintentar."
            : "No se pudo activar la escucha de aplausos. Revisa el micrófono y vuelve a intentarlo.");
      }
    })();
  }
}
