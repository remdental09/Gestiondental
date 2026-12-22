import {
  grammar,
  nativeEngine,
  pointVocabulary,
  trialOnly,
  type Host,
} from "./niza-native.ts";
import { voiceFlow } from "./niza-flow.ts";
import { silentListener } from "./niza-silent-client.ts";
import { observeTargets } from "./niza-targets.ts";
import { humanTakesOver } from "./live-human-stop.ts";
type Result = {
  text: string;
  partial: string;
  result?: { conf: number; start: number; end: number; word?: string }[];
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
  let names: string[] = [],
    speaking = false,
    refreshTimer = 0,
    pendingNames: string[] | undefined;
  function refreshVocabulary() {
    clearTimeout(refreshTimer);
    if (signal.aborted) return;
    if (speaking) {
      refreshTimer = window.setTimeout(refreshVocabulary, 180);
      return;
    }
    const next = pendingNames?.length ? pendingNames : pointVocabulary();
    pendingNames = undefined;
    if (next.length === names.length && next.every((v, i) => v === names[i]))
      return;
    names = next;
    if (!signal.aborted) reset();
  }
  function vocabulary(next: string[]) {
    // Agrupar el aviso del motor y las mutaciones de la pantalla. No cortar
    // una orden a medias por cambios de etiquetas o del cuadrante visible.
    pendingNames = next;
    clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(refreshVocabulary, 90);
  }
  signal.addEventListener("abort", () => clearTimeout(refreshTimer));
  const engine = nativeEngine({
    ...host,
    vocabulary,
  });
  const stats = Object.assign(engine.stats, {
    localOrders: 0,
    followUps: 0,
    until: 0,
    route: "",
    totalMs: 0,
    stopMs: 0,
    aiOrders: 0,
    visualOrders: 0,
    aiMs: 0,
    recognitionMs: 0,
    errors: 0,
    overloads: 0,
    maxQueueMs: 0,
    microphone: "",
    peak: 0,
  });
  const silent = host.assisted
    ? silentListener(host, stats, (command) => engine.hear(command, 1))
    : null;
  const flow = voiceFlow(
    host,
    stats,
    (s, c) => engine.hear(s, c),
    silent ?? undefined,
  );
  function close() {
    flow.cancel();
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
    const start = performance.now();
    flow.cancel();
    engine.stop();
    reset();
    stats.stopMs = Math.ceil(performance.now() - start);
  }
  window.addEventListener("blur", stop, { signal });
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
    // Preparar el vocabulario antes de aceptar audio. No anunciar la escucha
    // hasta recibir la primera confirmación de trabajo del reconocedor.
    if (!names.length) names = pointVocabulary();
    let ready = false;
    const startup = setTimeout(error, 30000);
    signal.addEventListener("abort", () => clearTimeout(startup));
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
      speaking = false;
      silent?.audio.clear();
      decoder?.remove();
      decoder = undefined;
      sent.length = pending.length = 0;
      cutoff = clock.currentTime;
    };
    function createDecoder(chunk: Chunk) {
      firstSample = chunk.end - chunk.samples.length / 16000;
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
        if (!ready) {
          ready = true;
          clearTimeout(startup);
          host.notice(silent ? "Escucha silenciosa" : "Escucha local");
        }
        pump();
        return true;
      };
      rec.on("partialresult", ({ result }) => {
        if (!accept()) return;
        speaking = !!result.partial;
        if (/\bdetente\b/.test(result.partial)) stop();
        else flow.partial(result.partial);
      });
      rec.on("result", ({ result }) => {
        if (!accept()) return;
        speaking = false;
        if (!result.text) return;
        const words = result.result ?? [];
        stats.recognitionMs = Math.max(
          0,
          Math.round(
            (clock.currentTime - firstSample - (words.at(-1)?.end ?? 0)) * 1000,
          ),
        );
        if (/\bdetente\b/i.test(result.text)) stop();
        else
          void flow.heard(result.text, words, firstSample).catch(() => {
            stop();
            host.notice("No se pudo completar la orden");
          });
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
      silent?.audio.add(data);
      pending.push(data);
      pump();
    };
    const disconnect = observeTargets(() => {
      if (!signal.aborted) vocabulary([]);
    });
    signal.addEventListener("abort", disconnect);
    input.connect(processor).connect(context.destination);
  }
  void start().catch(error);
  return { close, stop, stats };
}
