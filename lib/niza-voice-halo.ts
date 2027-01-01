// Visual-only analysis of Niza's remote audio. Never route it to the speakers:
// the existing HTMLAudioElement remains the sole playback path.
export function voiceHaloFrame(rms: number, previous: number, lastVoice: number, now: number) {
  const input = Number.isFinite(rms) ? Math.max(0, rms) : 0;
  const target = Math.min(1, Math.max(0, (input - 0.008) * 7));
  const level = previous + (target - previous) * (target > previous ? 0.5 : 0.18);
  const heardAt = input >= 0.012 ? now : lastVoice;
  return { level, heardAt, speaking: now - heardAt < 180 };
}

export function rmsOf(samples: Float32Array) {
  let squares = 0;
  for (const sample of samples) squares += sample * sample;
  return samples.length ? Math.sqrt(squares / samples.length) : 0;
}

export class NizaVoiceHalo {
  private context: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private frame: number | null = null;
  private timer: number | null = null;
  private closed = false;

  // Called directly from the user's start gesture, before any await (iOS).
  constructor() {
    try {
      const Audio = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Audio) return;
      this.context = new Audio();
      void this.context.resume().catch(() => undefined);
    } catch { /* visual enhancement only; never prevent the call */ }
  }

  attach(stream: MediaStream, publish: (level: number, speaking: boolean) => void) {
    this.detach();
    const context = this.context;
    if (this.closed || !context || !stream.getAudioTracks().length) return;
    try {
      this.source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      this.analyser = analyser;
      analyser.fftSize = 1024;
      this.source.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      let level = 0, heardAt = -Infinity, lastFrame = -Infinity;
      const sample = (now: number) => {
        if (this.closed || this.analyser !== analyser) return;
        if (now - lastFrame >= 30) {
          lastFrame = now;
          let rms = 0;
          try {
            if (context.state === "running") {
              analyser.getFloatTimeDomainData(samples);
              rms = rmsOf(samples);
            }
          } catch { /* audio continues even if analysis is unavailable */ }
          const next = voiceHaloFrame(rms, level, heardAt, now);
          level = next.level;
          heardAt = next.heardAt;
          publish(level, next.speaking);
        }
      };
      const tick = (now: number) => {
        sample(now);
        if (this.closed || this.analyser !== analyser) return;
        this.frame = window.requestAnimationFrame(tick);
      };
      this.frame = window.requestAnimationFrame(tick);
      // Con la app en segundo plano el navegador detiene requestAnimationFrame pero el audio sigue: el medidor
      // también se muestrea con un temporizador (lo necesita el media dúplex del micrófono en Android).
      this.timer = window.setInterval(() => { if (document.hidden) sample(performance.now()); }, 100);
    } catch { this.detach(); }
  }

  running() {
    return !!this.analyser && this.context?.state === "running";
  }

  // Reutiliza el contexto inicial, incluso si el navegador exige un toque para reanudarlo.
  recover(stream: MediaStream, publish: (level: number, speaking: boolean) => void) {
    if (this.closed) return;
    if (this.context && this.context.state !== "running") {
      try { void this.context.resume().catch(() => undefined); } catch { /* Sin bloquear la voz. */ }
    }
    this.attach(stream, publish);
  }

  private detach() {
    if (this.frame !== null) window.cancelAnimationFrame(this.frame);
    this.frame = null;
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.source?.disconnect();
    this.analyser?.disconnect();
    this.source = null;
    this.analyser = null;
  }

  close() {
    this.closed = true;
    this.detach();
    const context = this.context;
    this.context = null;
    if (context && context.state !== "closed") void context.close().catch(() => undefined);
  }
}
