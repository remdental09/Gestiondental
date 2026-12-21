import { grammar, nativeEngine, type Host } from "./niza-native.ts";
import { humanTakesOver } from "./live-human-stop.ts";
type Result = {
  text: string;
  partial: string;
  result?: { conf: number; end: number }[];
};
type Decoder = {
  setWords: (yes: boolean) => void;
  on: (event: string, cb: (m: { result: Result }) => void) => void;
  acceptWaveformFloat: (data: Float32Array, hz: number) => void;
  remove: () => void;
};
type Model = {
  KaldiRecognizer: new (rate: number, words: string) => Decoder;
  terminate: () => void;
};
type Runtime = { createModel: (url: string, level: number) => Promise<Model> };
async function load() {
  const w = window as Window & { Vosk?: Runtime };
  if (!w.Vosk)
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.onload = () => resolve();
      script.onerror = reject;
      script.src = "/niza-local/vosk.js";
      document.head.appendChild(script);
    });
  return w.Vosk!.createModel(
    new URL("/niza-local/es-042.tar.gz", location.origin).href,
    -1,
  );
}
export function listenLocal(host: Host, fail: () => void) {
  const controller = new AbortController(),
    { signal } = controller;
  let stream: MediaStream | undefined,
    model: Model | undefined,
    context: AudioContext | undefined;
  const engine = nativeEngine(host);
  const stats = Object.assign(engine.stats, {
    recognitionMs: 0,
    errors: 0,
    unintended: 0,
  });
  function close() {
    if (signal.aborted) return;
    controller.abort();
    engine.dispose();
    stream?.getTracks().forEach((track) => track.stop());
    void context?.close();
    model?.terminate();
  }
  function error() {
    if (!signal.aborted) {
      stats.errors++;
      close();
      fail();
    }
  }
  let reset = () => {};
  function stop() {
    engine.stop();
    reset();
  }
  for (const event of ["pointerdown", "keydown", "wheel"]) {
    window.addEventListener(
      event,
      (e) => {
        if (
          (e instanceof KeyboardEvent && e.key === "Escape") ||
          humanTakesOver(
            e,
            true,
            e.target instanceof Element &&
              !!e.target.closest('[data-testid^="gpt-live"]'),
          )
        )
          stop();
      },
      { signal, capture: true },
    );
  }
  async function start() {
    host.notice("Cargando español local…");
    context = new AudioContext({ sampleRate: 16000 });
    await context.resume();
    if (signal.aborted) return;
    const deadline = setTimeout(error, 90000);
    signal.addEventListener("abort", () => clearTimeout(deadline));
    model = await load();
    clearTimeout(deadline);
    if (signal.aborted) {
      model.terminate();
      return;
    }
    await context.audioWorklet.addModule("/niza-pcm.js");
    if (signal.aborted) return;
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        noiseSuppression: true,
        echoCancellation: true,
      },
    });
    if (signal.aborted) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    stream.getAudioTracks()[0].addEventListener("ended", error, { signal });
    const input = context.createMediaStreamSource(stream);
    const processor = new AudioWorkletNode(context, "niza-pcm");
    let decoder: Decoder | undefined,
      started = 0;
    reset = () => {
      decoder?.remove();
      const rec = (decoder = new model!.KaldiRecognizer(16000, grammar()));
      started = performance.now();
      rec.setWords(true);
      rec.on("error", () => {
        if (decoder === rec) error();
      });
      rec.on("partialresult", ({ result }) => {
        if (
          !signal.aborted &&
          decoder === rec &&
          /\bdetente\b/.test(result.partial)
        )
          stop();
      });
      rec.on("result", ({ result }) => {
        if (signal.aborted || decoder !== rec || !result.text) return;
        const words = result.result ?? [];
        stats.recognitionMs = Math.max(
          0,
          Math.round(
            performance.now() - started - (words.at(-1)?.end ?? 0) * 1000,
          ),
        );
        void engine.hear(
          result.text,
          words.length ? Math.min(...words.map((w) => w.conf)) : 0,
        );
      });
    };
    reset();
    processor.onprocessorerror = error;
    processor.port.onmessage = ({ data }) => {
      if (!signal.aborted) decoder?.acceptWaveformFloat(data, 16000);
    };
    input.connect(processor).connect(context.destination);
    host.notice("Escucha local");
  }
  void start().catch(error);
  return { close, stop, stats };
}
