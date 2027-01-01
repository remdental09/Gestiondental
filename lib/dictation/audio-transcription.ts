import { IS_IOS, type DictationHandlers, type TranscriptionEngine } from "./transcription.ts";
import { AUDIO_CONFIG_TIMEOUT_MS, AUDIO_UPLOAD_TIMEOUT_MS } from "./audio-policy.ts";
import { startRealtimePreview } from "./live-preview.ts";
import { claimClinicalVoice } from "../clinical-voice-owner.ts";
import { acquireMicStream, MIC_GUIDED_WARM_MS, releaseMicStream } from "../mic-stream.ts";
import { TOOTH_ANSWER_SILENCE_MS, updateVoiceSilence, VOICE_ACTIVITY_THRESHOLD } from "./voice-answer.ts";

type PreviewResult = { isFinal: boolean; length: number; [index: number]: { transcript: string } };
type PreviewEvent = { resultIndex: number; results: ArrayLike<PreviewResult> };
type PreviewRecognizer = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: PreviewEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
};

type Session = {
  releaseVoice?:()=>void;
  handlers: DictationHandlers; base: string; purpose?: "tooth_command"; /** El flujo guiado reabre el micrófono solo. */ guided: boolean; cancelled: boolean; stream?: MediaStream;
  recorder?: MediaRecorder; chunks: Blob[]; bytes: number; audio?: Blob;
  controller: AbortController; timer?: ReturnType<typeof setTimeout>; silenceTimer?: ReturnType<typeof setTimeout>;
  audioContext?: AudioContext; preview?: PreviewRecognizer; startedAt: number; durationMs?: number; uploading?: boolean; captureFailed?: boolean;
  previewTimer?: ReturnType<typeof setTimeout>;
  stopRealtime?: () => void;
};
const LIMIT = 10 * 1024 * 1024;
export const MAX_DICTATION_MS = 4 * 60 * 1000;
const MAX_MS = MAX_DICTATION_MS;
export const AUDIO_DICTATION_NOTICE = "El micrófono graba tu dictado. Mientras hablas, el audio también va a OpenAI para mostrar el texto en vivo; si esa conexión falla en el computador, lo muestra el reconocimiento del navegador. Al detener, el audio completo se envía a OpenAI para la transcripción clínica final. Después la IA prepara la propuesta clínica. Máximo 4 minutos por grabación; si falta algo, pulsa «Añadir al dictado» y sigue. Revisa piezas, dosis y montos antes de aceptar. El audio permanece temporalmente en memoria para reintentar; esta aplicación no lo guarda en la ficha ni en Drive.";

/** El reconocimiento del navegador es solo respaldo en el computador; en el teléfono disputa el micrófono. */
const browserRecognition = () => {
  if (typeof window === "undefined" || IS_IOS || (typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent ?? ""))) return undefined;
  const browser = window as Window & { SpeechRecognition?: new () => PreviewRecognizer; webkitSpeechRecognition?: new () => PreviewRecognizer };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
};
/** Vista en vivo: gpt-live-transcribe por WebRTC en todos los equipos, o el navegador como respaldo. */
export const hasLivePreview = () => typeof window !== "undefined" && (
  !!browserRecognition() || (typeof RTCPeerConnection !== "undefined" && typeof AudioContext !== "undefined")
);

/** MediaRecorder en Chrome/Safari; conserva cada grabación solo en memoria hasta terminar o descartar. */
export function createAudioTranscription(): TranscriptionEngine {
  let current: Session | null = null;
  let configurationAvailable = false;
  const valid = (session: Session) => current === session && !session.cancelled;
  const stopPreview = (session: Session) => {
    session.stopRealtime?.();
    session.stopRealtime = undefined;
    if (session.previewTimer) clearTimeout(session.previewTimer);
    session.previewTimer = undefined;
    const preview = session.preview;
    session.preview = undefined;
    if (!preview) return;
    preview.onresult = null;
    preview.onerror = null;
    preview.onend = null;
    try { preview.abort(); } catch { /* vista previa opcional */ }
  };
  const showPreview = (session: Session, text: string) => {
    if (session.handlers.onPreview) session.handlers.onPreview(text);
    else session.handlers.onTranscript(session.base, text);
  };
  /** Respaldo del computador: sigue desde lo ya escrito. Devuelve false si no hay cómo usarlo. */
  const startBrowserPreview = (session: Session, recorder: MediaRecorder, written: string, reason?: string): boolean => {
    const Recognition = browserRecognition();
    if (!Recognition || session.uploading || recorder.state !== "recording") return false;
    let committedPreview = written;
    let restarts = 0;
    let disabled = false;
    const launch = () => {
      if (!valid(session) || session.uploading || recorder.state !== "recording") return;
      try {
        const recognizer = new Recognition();
        session.preview = recognizer;
        recognizer.lang = "es-CL";
        recognizer.continuous = true;
        recognizer.interimResults = true;
        recognizer.onresult = (event) => {
          if (!valid(session) || session.preview !== recognizer || session.uploading) return;
          restarts = 0;
          session.handlers.onPreviewStatus?.("live");
          let finalPiece = "";
          let interimPiece = "";
          for (let index = event.resultIndex; index < event.results.length; index += 1) {
            const piece = event.results[index]?.[0]?.transcript ?? "";
            if (event.results[index]?.isFinal) finalPiece += piece;
            else interimPiece += piece;
          }
          if (finalPiece.trim()) committedPreview = [committedPreview, finalPiece.trim()].filter(Boolean).join(" ");
          const liveText = [committedPreview, interimPiece.trim()].filter(Boolean).join(" ");
          if (liveText) showPreview(session, liveText);
        };
        recognizer.onerror = (event) => {
          // Permission/service errors must not repeatedly reopen recognition.
          if (!["no-speech", "network"].includes(event.error)) disabled = true;
        };
        recognizer.onend = () => {
          if (!valid(session) || session.preview !== recognizer || session.uploading || recorder.state !== "recording") return;
          if (disabled || restarts >= 3) { session.handlers.onPreviewStatus?.("unavailable", reason); return; }
          const delay = 500 * 2 ** restarts++;
          session.previewTimer = setTimeout(launch, delay);
        };
        recognizer.start();
      } catch {
        session.preview = undefined;
        session.handlers.onPreviewStatus?.("unavailable", reason);
      }
    };
    launch();
    return true;
  };
  const startLivePreview = (session: Session, recorder: MediaRecorder) => {
    if (session.purpose || typeof window === "undefined" || !session.stream) return;
    let written = "";
    session.stopRealtime = startRealtimePreview(session.stream, (text) => {
      if (!valid(session) || session.uploading) return;
      written = text;
      showPreview(session, text);
    }, (status, reason) => {
      if (!valid(session)) return;
      if (status === "unavailable" && startBrowserPreview(session, recorder, written, reason)) return;
      session.handlers.onPreviewStatus?.(status, reason);
    });
  };
  const cleanCapture = (session: Session) => {
    stopPreview(session);
    if (session.timer) clearTimeout(session.timer);
    if (session.silenceTimer) clearTimeout(session.silenceTimer);
    const context = session.audioContext;
    session.audioContext = undefined;
    if (context && context.state !== "closed") void context.close().catch(() => {});
    // Al terminar de dictar el micrófono se apaga de inmediato (Luis, 22-dic-2026).
    session.releaseVoice?.();
    releaseMicStream(session.stream, session.guided ? MIC_GUIDED_WARM_MS : 0);
  };
  const monitorSilence = (session: Session, stream: MediaStream, recorder: MediaRecorder, silenceMs: number) => {
    if (silenceMs <= 0) return;
    try {
      const browserWindow = window as Window & { webkitAudioContext?: typeof AudioContext };
      const AudioContextClass = typeof AudioContext !== "undefined" ? AudioContext : browserWindow.webkitAudioContext;
      if (!AudioContextClass) return;
      const context = new AudioContextClass();
      session.audioContext = context;
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      context.createMediaStreamSource(stream).connect(analyser);
      if (context.state === "suspended") void context.resume().catch(() => {});
      const samples = new Float32Array(analyser.fftSize);
      let state = { lastVoiceAt: null as number | null };
      const check = () => {
        if (!valid(session) || recorder.state === "inactive") return;
        try {
          analyser.getFloatTimeDomainData(samples);
          let sum = 0;
          for (const sample of samples) sum += sample * sample;
          const rms = Math.sqrt(sum / samples.length);
          const update = updateVoiceSilence(state, rms, Date.now(), silenceMs, VOICE_ACTIVITY_THRESHOLD);
          state = update.state;
          if (update.shouldStop) {
            recorder.stop();
            return;
          }
        } catch {
          return; // Auto-stop is optional; «Terminar respuesta» remains available.
        }
        session.silenceTimer = setTimeout(check, 150);
      };
      session.silenceTimer = setTimeout(check, 150);
    } catch {
      // Some mobile browsers cannot create an analyser for a microphone stream.
      // Recording still works and can be ended with the visible button.
    }
  };
  const fail = (session: Session, cause: unknown) => {
    if (!valid(session)) return;
    cleanCapture(session);
    session.handlers.onStatus?.("error");
    session.handlers.onError(cause instanceof Error ? cause.message : "No se pudo transcribir el audio.");
  };
  const upload = async (session: Session) => {
    if (!valid(session) || !session.audio || session.uploading) return;
    session.uploading = true;
    session.controller = new AbortController();
    session.handlers.onStatus?.("transcribing");
    try {
      const form = new FormData();
      const extension = session.audio.type.includes("mp4") ? "m4a" : "webm";
      form.append("audio", session.audio, `dictado.${extension}`);
      if (session.durationMs !== undefined) form.append("durationMs", String(session.durationMs));
      if (session.purpose) form.append("purpose", session.purpose);
      const response = await fetch("/api/audio-transcription", { method: "POST", body: form, signal: AbortSignal.any([session.controller.signal, AbortSignal.timeout(AUDIO_UPLOAD_TIMEOUT_MS)]) });
      const data = await response.json() as { text?: string; error?: string };
      if (!response.ok || typeof data.text !== "string" || !data.text.trim()) throw new Error(data.error || "No se recibió la transcripción. Reintenta el audio.");
      if (!valid(session)) return;
      const text = [session.base, data.text.trim()].filter(Boolean).join(" ");
      if (text.length > 8_000) throw new Error("El texto acumulado supera 8.000 caracteres. Conserva el dictado anterior y procesa esta grabación por separado.");
      session.handlers.onAudio?.(session.audio, session.durationMs ?? 0);
      session.audio = undefined;
      session.handlers.onTranscript(text, "");
      session.handlers.onStatus?.("idle");
      session.handlers.onEnd();
    } catch (cause) {
      session.uploading = false;
      fail(session, cause instanceof Error && cause.name === "TimeoutError"
        ? new Error("La transcripción tardó demasiado. Puedes reintentar el audio sin volver a dictar.") : cause);
    }
    finally { session.uploading = false; }
  };
  const abort = () => {
    const session = current;
    current = null;
    if (!session) return;
    session.cancelled = true;
    session.controller.abort();
    if (session.recorder && session.recorder.state !== "inactive") session.recorder.stop();
    cleanCapture(session);
    session.audio = undefined;
    session.chunks = [];
  };
  return {
    id: "openai-audio",
    isSupported: () => typeof window !== "undefined" && typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia,
    unsupportedMessage: () => "Este navegador no permite grabar audio. Abre la aplicación en Safari o Chrome actualizado, o escribe el texto.",
    start(base, handlers, options = {}) {
      abort();
      const session: Session = { handlers, base: base.trim(), purpose: options.purpose, guided: !!options.purpose || Number(options.stopOnSilenceMs) > 0, cancelled: false, chunks: [], bytes: 0, controller: new AbortController(), startedAt: 0 };
      current = session;
      session.releaseVoice=claimClinicalVoice();
      handlers.onStatus?.("starting");
      void (async () => {
        try {
          if (!configurationAvailable) {
            const response = await fetch("/api/audio-transcription", { cache: "no-store", signal: AbortSignal.any([session.controller.signal, AbortSignal.timeout(AUDIO_CONFIG_TIMEOUT_MS)]) });
            const config = await response.json() as { available?: boolean; error?: string };
            if (!response.ok || !config.available) throw new Error(config.error || "Falta configurar OPENAI_API_KEY en Cloudflare para activar la transcripción de audio.");
            configurationAvailable = true;
          }
          if (!valid(session)) return;
          const stream = await acquireMicStream();
          if (!valid(session)) { releaseMicStream(stream, 0); return; }
          session.stream = stream;
          const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((type) => MediaRecorder.isTypeSupported(type));
          const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 48_000 });
          session.recorder = recorder;
          recorder.ondataavailable = (event) => {
            if (!valid(session) || !event.data.size) return;
            session.bytes += event.data.size;
            session.chunks.push(event.data);
            if (session.bytes > LIMIT && recorder.state !== "inactive") recorder.stop();
          };
          recorder.onerror = () => { session.captureFailed = true; if (recorder.state !== "inactive") recorder.stop(); fail(session, new Error("Se interrumpió la grabación. Vuelve a dictar.")); };
          recorder.onstop = () => {
            cleanCapture(session);
            if (!valid(session) || session.captureFailed) return;
            session.durationMs = Math.max(0, Date.now() - session.startedAt);
            session.audio = new Blob(session.chunks, { type: recorder.mimeType || mimeType || "audio/webm" });
            session.chunks = [];
            if (session.bytes > LIMIT || session.durationMs < 300 || session.audio.size < 100) {
              session.audio = undefined;
              fail(session, new Error(session.bytes > LIMIT ? "La grabación supera 10 MB. Dicta en fragmentos más cortos." : "La grabación es demasiado corta. Vuelve a dictar."));
              return;
            }
            void upload(session);
          };
          session.startedAt = Date.now();
          recorder.start(1000);
          startLivePreview(session, recorder);
          const requestedMaxMs = Number(options.maxDurationMs);
          const captureLimitMs = Number.isFinite(requestedMaxMs) && requestedMaxMs > 0
            ? Math.min(MAX_MS, Math.max(1_000, requestedMaxMs))
            : MAX_MS;
          session.timer = setTimeout(() => {
            if (!valid(session) || recorder.state === "inactive") return;
            try { recorder.stop(); }
            catch { fail(session, new Error("No se pudo cerrar la escucha. Pulsa «Terminar orden» y vuelve a intentarlo.")); }
          }, captureLimitMs);
          const stopOnSilenceMs = Number(options.stopOnSilenceMs);
          monitorSilence(session, stream, recorder, Number.isFinite(stopOnSilenceMs) && stopOnSilenceMs > 0 ? Math.max(500, Math.min(stopOnSilenceMs, TOOTH_ANSWER_SILENCE_MS * 3)) : 0);
          handlers.onStatus?.("recording");
        } catch (cause) {
          const message = cause instanceof Error && cause.name === "TimeoutError" ? new Error("No se pudo comprobar el servicio a tiempo. Revisa tu conexión y vuelve a intentar.") : cause instanceof Error && (cause.name === "NotAllowedError" || cause.name === "SecurityError") ? new Error("Permite el micrófono para esta aplicación en Safari o Chrome y vuelve a intentar.") : cause;
          fail(session, message);
        }
      })();
    },
    stop() {
      const session = current;
      if (!session) return;
      if (!session.recorder) { abort(); session.handlers.onStatus?.("idle"); return; }
      if (session.recorder.state !== "inactive") session.recorder.stop();
    },
    abort,
    hasPendingAudio: () => !!current?.audio && !current.uploading,
    retry() { if (current?.audio) void upload(current); },
  };
}
