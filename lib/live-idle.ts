// Silencio de la voz: Niza se desactiva tras 15 segundos si no está respondiendo ni usando herramientas.
// El reloj lo lleva el panel (silenceVerdict, más abajo), no OpenAI: ver la nota «Reloj de silencio propio».
export const LIVE_IDLE_SECONDS = 15;
export const LIVE_FIRST_WAKE_SECONDS = LIVE_IDLE_SECONDS; // mismo límite si nadie habla tras activarla
export const IDLE_NOTICE = "Niza se desactivó tras " + LIVE_IDLE_SECONDS + " segundos de silencio. Púlsala para activarla de nuevo.";
export const NO_SPEECH_NOTICE = "Niza se desactivó porque no escuchó nada. Púlsala para activarla de nuevo.";

/** El trabajo comprende tanto la respuesta del modelo como las funciones de SpeakDent. */
export function isLiveWorking(state: { pendingCalls: number; responseBusy: boolean; delegating?: boolean }): boolean {
  return state.pendingCalls > 0 || state.responseBusy || !!state.delegating;
}

/** Mensajes que cuentan como actividad de la conversación (transcripciones, respuestas y reanudación). */
export function isConversationActivity(type: unknown): boolean {
  return typeof type === "string" && (type === "session.resumed" || /transcript/.test(type) || type.startsWith("response."));
}

// Reloj de silencio propio (11-dic-2026, Luis: «no puede cortar la llamada cuando el backend está haciendo un trabajo»).
// Antes la sesión se creaba con idle_timeout_s y OpenAI pausaba la voz a los 15 s sin transcripciones, AUNQUE Niza
// estuviera trabajando (receta, certificado, evolución, buscar algo): ese temporizador solo mira transcripciones, no el
// trabajo delegado. En pausa la voz solo despierta cuando alguien habla, así que Niza terminaba la tarea sin poder decir
// el resultado y la app cerraba 15 s después. Ahora la sesión se crea sin idle_timeout_s (la voz queda activa) y el
// panel lleva el reloj: mientras hay trabajo el silencio no corre; los 15 s cuentan desde que terminó el trabajo o
// desde lo último que se dijo, lo que sea más tarde.

/** Tope de trabajo sin ninguna conversación (protege los créditos si algo queda colgado). Es por tramo: cualquier voz lo reinicia. */
export const LIVE_WORK_MAX_SECONDS = 180;
export const WORK_LIMIT_NOTICE = "Niza se desactivó: una operación llevaba " + LIVE_WORK_MAX_SECONDS / 60 + " minutos sin terminar. Revisa la pantalla antes de pedirla de nuevo.";

export type SilenceClock = {
  now: number;
  /** Cuándo quedó conectada la sesión. */
  startedAt: number;
  /** Último momento con voz (del profesional o de Niza) o mensaje de la conversación; null si aún no hubo ninguno. */
  lastActivityAt: number | null;
  /** Hay una función de SpeakDent, una respuesta del modelo o una delegación en curso. */
  working: boolean;
  /** Último momento en que hubo trabajo en curso (al terminar, desde ahí corre el silencio). */
  lastWorkAt: number | null;
  /** Compatibilidad: mostrar o esperar una decisión ya no prolonga la conexión. */
  holdSeconds: number;
};
export type SilenceVerdict = { close: false } | { close: true; reason: "no_speech" | "idle" | "work_limit" };

/** ¿Hay que apagar a Niza ahora? Pura: el panel la consulta una vez por segundo. */
export function silenceVerdict(clock: SilenceClock): SilenceVerdict {
  const { now, startedAt, lastActivityAt, working, lastWorkAt } = clock;
  if (working) {
    // Trabajando nunca se corta por silencio; solo por el tope, contado desde la última conversación.
    const since = Math.max(startedAt, lastActivityAt ?? startedAt);
    return now - since >= LIVE_WORK_MAX_SECONDS * 1000 ? { close: true, reason: "work_limit" } : { close: false };
  }
  if (lastActivityAt === null) return now - Math.max(startedAt, lastWorkAt ?? startedAt) >= LIVE_FIRST_WAKE_SECONDS * 1000 ? { close: true, reason: "no_speech" } : { close: false };
  const quietSince = Math.max(lastActivityAt, lastWorkAt ?? 0);
  return now - quietSince >= LIVE_IDLE_SECONDS * 1000 ? { close: true, reason: "idle" } : { close: false };
}

/** Mensajes que reinician el silencio: voz del profesional, voz de Niza y la conversación delegada. */
export function isSilenceBreaker(type: unknown): boolean {
  // Los eventos de control response.event, uso, reanudación y delegación no son voz.
  return typeof type === "string" && (/^session\.(input|output)_transcript\.(delta|done|completed)$/.test(type) || type === "session.output_audio.delta" || type === "input_audio_buffer.speech_started" || type === "input_audio_buffer.speech_stopped");
}
