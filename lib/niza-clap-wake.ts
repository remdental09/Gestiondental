import { DoubleClapDetector } from "./niza-clap-detector.ts";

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
  frame?: number;
};

/** Mantiene la elección de escuchar entre conversaciones, con el micrófono libre durante ellas. */
export class NizaClapWake {
  private available = false;
  private enabled = false;
  private context: AudioContext | null = null;
  private capture: Capture | null = null;

  private offered?: MediaStream;
  private returning?: MediaStream;
  private expiry?: ReturnType<typeof setTimeout>;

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
    const current = this.capture;
    this.capture = null;
    if (current) {
      if (current.frame !== undefined) this.platform.cancelFrame(current.frame);
      current.stream?.getTracks().forEach(track => { track.onended = null; track.stop(); });
      try { current.source?.disconnect(); } catch { /* ya desconectado */ }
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
          void track.applyConstraints?.({ echoCancellation: false, noiseSuppression: false, autoGainControl: false }).catch(() => undefined);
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
        const analyser = context.createAnalyser();
        analyser.fftSize = 2048;
        source.connect(analyser); // No se conecta a los parlantes.
        const samples = new Float32Array(analyser.fftSize);
        const detector = new DoubleClapDetector(context.sampleRate);
        stream.getAudioTracks().forEach(track => {
          track.onended = () => {
            if (this.capture === current) this.stop("El micrófono se interrumpió. Vuelve a despertar a Niza.");
          };
        });
        this.publish("listening");
        let previous: 0 | 1 = 0;
        const sample: FrameRequestCallback = now => {
          if (this.capture !== current) return;
          analyser.getFloatTimeDomainData(samples);
          const found = detector.process(samples, now);
          if (found === 2) {
            this.offered = current.stream;
            current.stream = undefined;
            try {
              this.pause();
              this.wake();
            } finally {
              this.offered?.getTracks().forEach(t => { t.onended = null; t.stop(); });
              this.offered = undefined;
            }
            return;
          }
          if (found !== previous) { previous = found; this.publish("listening", found); }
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
