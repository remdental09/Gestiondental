import {
  grammar,
  nativeEngine,
  pointVocabulary,
  trialOnly,
  type Host,
} from "./niza-native.ts";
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
    new URL("/niza-local/es-042-r2.tar.gz", location.origin).href,
    -1,
  );
}
export function listenLocal(host: Host, fail: () => void) {
  const controller = new AbortController(),
    { signal } = controller;
  let stream: MediaStream | undefined,
    model: Model | undefined,
    context: AudioContext | undefined;
  let names: string[] = [];
  function vocabulary(next: string[]) {
    if (next.length === names.length && next.every((v, i) => v === names[i]))
      return;
    names = next;
    if (!signal.aborted) reset();
  }
  const engine = nativeEngine({ ...host, vocabulary });
  const stats = Object.assign(engine.stats, {
    recognitionMs: 0,
    errors: 0,
    overloads: 0,
    maxQueueMs: 0,
    microphone: "",
    peak: 0,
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
    if (trialOnly) stats.microphone = stream.getAudioTracks()[0].label;
    stream.getAudioTracks()[0].addEventListener("ended", error, { signal });
    const input = context.createMediaStreamSource(stream);
    const processor = new AudioWorkletNode(context, "niza-pcm");
    const clock = context;
    type Chunk = { samples: Float32Array; end: number };
    // Vosk 0.0.8 entrega un parcial o final por bloque. No llenar la cola del worker.
    const pending: Chunk[] = [],
      sent: number[] = [];
    let decoder: Decoder | undefined,
      firstSample = 0,
      cutoff = clock.currentTime;
    function pump() {
      if (!decoder || signal.aborted) return;
      while (sent.length < 2 && pending.length) {
        const chunk = pending.shift()!;
        sent.push(chunk.end);
        decoder.acceptWaveformFloat(chunk.samples, 16000);
      }
    }
    function checkLag(end: number) {
      const ms = Math.round((clock.currentTime - end) * 1000);
      stats.maxQueueMs = Math.max(stats.maxQueueMs, ms);
      if (ms <= 850 && pending.length < 22) return true;
      stats.overloads++;
      stop();
      host.notice("Audio atrasado descartado · repite la orden");
      return false;
    }
    reset = () => {
      decoder?.remove();
      decoder = undefined;
      sent.length = pending.length = 0;
      cutoff = clock.currentTime;
    };
    function createDecoder(chunk: Chunk) {
      firstSample = chunk.end - chunk.samples.length / 16000;
      if (!names.length) names = pointVocabulary();
      const rec = (decoder = new model!.KaldiRecognizer(
        16000,
        grammar(host.patients?.(), names),
      ));
      rec.setWords(true);
      rec.on("error", () => {
        if (decoder === rec) error();
      });
      const accept = () => {
        if (signal.aborted || decoder !== rec) return false;
        const end = sent.shift();
        if (end === undefined || !checkLag(end)) return false;
        pump();
        return true;
      };
      rec.on("partialresult", ({ result }) => {
        if (accept() && /\bdetente\b/.test(result.partial)) stop();
      });
      rec.on("result", ({ result }) => {
        if (!accept() || !result.text) return;
        const words = result.result ?? [];
        stats.recognitionMs = Math.max(
          0,
          Math.round(
            (clock.currentTime - firstSample - (words.at(-1)?.end ?? 0)) * 1000,
          ),
        );
        void engine.hear(
          result.text,
          words.length ? Math.min(...words.map((w) => w.conf)) : 0,
        );
      });
    }
    processor.onprocessorerror = error;
    processor.port.onmessage = ({ data }: MessageEvent<Chunk>) => {
      if (
        signal.aborted ||
        data.end <= cutoff ||
        !checkLag(sent[0] ?? data.end)
      )
        return;
      if (trialOnly) {
        let peak = 0;
        for (const sample of data.samples)
          peak = Math.max(peak, Math.abs(sample));
        stats.peak = Math.max(peak, stats.peak * 0.92);
      }
      if (!decoder) createDecoder(data);
      pending.push(data);
      pump();
    };
    // Agenda y las pestañas de ficha pueden terminar de montar los campos después de navegar.
    // No reiniciar el reconocedor por cada animación, número o cambio en el panel.
    const selector =
      "button,input,select,textarea,[role=tab],[role=button],summary";
    let debounce = 0;
    const observer = new MutationObserver((changes) => {
      const changed = changes.some(
        (change) =>
          !(
            change.target instanceof Element &&
            change.target.closest(
              '[data-testid^="gpt-live"],[data-niza-numbers]',
            )
          ) &&
          [...change.addedNodes, ...change.removedNodes].some(
            (node) =>
              node instanceof Element &&
              (node.matches(selector) || node.querySelector(selector)),
          ),
      );
      if (!changed) return;
      clearTimeout(debounce);
      debounce = window.setTimeout(() => {
        if (!signal.aborted) vocabulary(pointVocabulary());
      }, 180);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    signal.addEventListener("abort", () => {
      observer.disconnect();
      clearTimeout(debounce);
    });
    input.connect(processor).connect(context.destination);
    host.notice("Escucha local");
  }
  void start().catch(error);
  return { close, stop, stats };
}
