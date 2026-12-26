import { liveCommandId } from "./live-startup.ts";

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
  /** Compatibilidad: mostrar algo en pantalla ya no prolonga la conexión. */
  holdSeconds: number;
  /** Niza hizo una pregunta (¿confirmas?, ¿a qué hora la muevo?) y el profesional aún no contesta. */
  awaitingAnswer?: boolean;
  /** Niza terminó un trabajo y todavía no ha hablado desde entonces: el profesional espera que le avise. */
  owesReport?: boolean;
  /** El profesional dijo algo (con palabras, no ruido) después de la última voz de Niza: ella le debe la respuesta. */
  owesReply?: boolean;
  /** Hay una receta, certificado, ingreso o formulario a medio hacer en esta conversación (lib/live-task.ts). */
  taskOpen?: boolean;
  /** La herramienta terminó en este turno, incluso si ya se oyó el resultado. */
  afterTool?: boolean;
  paused?: boolean;
  reported?: boolean;
  /** Rechazo al conectar antes de cualquier voz. */
  startupRejected?: boolean;
};
export type SilenceVerdict = { close: false } | { close: true; reason: "no_speech" | "idle" | "work_limit" | "unanswered" | "no_report" | "task" | "startup_error" | "after_tool" };

// Aviso pendiente (15-dic-2026, segundo reporte de Luis: «me quedo callado esperando que termine y que me avise cuando
// terminó, pero corta»). Si Niza trabajó después de lo último que dijo, todavía le debe al profesional el resultado: el
// silencio tolerado también sube a 45 s hasta que se oiga su voz.
export const REPORT_IDLE_NOTICE = "Niza se desactivó: terminó de trabajar pero no alcanzó a avisarte. Revisa la pantalla para ver el resultado; púlsala para activarla.";

// Receta a medio hacer (17-dic-2026, Luis: «cuando la estaba enviando se apagó por los 15 seg»). Mientras haya un
// documento, ingreso o formulario sin terminar en esta conversación (falta un dato, el «¿la envío?», el envío mismo),
// para el profesional Niza sigue en plena tarea: el silencio tolerado es el mismo de una pregunta (45 s), aunque
// algún ruido haya borrado la pregunta pendiente o Niza haya dicho «la envío» sin signo de pregunta.

/** ¿El profesional habló (con palabras) después de la última voz de Niza? Ella aún le debe la respuesta. */
export function nizaOwesReply(userSaidAt: number | null, nizaVoiceAt: number | null): boolean {
  return userSaidAt !== null && (nizaVoiceAt === null || nizaVoiceAt < userSaidAt);
}

/** ¿Este mensaje trae palabras del profesional? (una transcripción con texto; speech_started solo es sonido). */
export function heardWords(message: { type?: unknown; delta?: unknown; transcript?: unknown; text?: unknown }): boolean {
  if (typeof message.type !== "string" || !/^session\.input_transcript\.(?:delta|done|completed)$/.test(message.type)) return false;
  const said = [message.delta, message.transcript, message.text].find(value => typeof value === "string");
  return typeof said === "string" && /[\p{L}\p{N}]/u.test(said);
}

/** ¿Hubo trabajo después de la última voz de Niza? (le debe el aviso al profesional). */
export function nizaOwesReport(lastWorkAt: number | null, nizaVoiceAt: number | null): boolean {
  return lastWorkAt !== null && (nizaVoiceAt === null || nizaVoiceAt < lastWorkAt);
}

// Pregunta pendiente (15-dic-2026, Luis: «se desconecta a los 15 segundos mientras está cancelando una hora o
// reagendando un paciente»). Al anular o mover una cita Niza pregunta «¿confirmas?» o «¿a qué hora la dejo?» y
// queda esperando el sí: para el profesional eso todavía es parte del trabajo, y a los 15 s se cortaba en plena
// operación. Mientras Niza espera la respuesta a su pregunta el silencio tolerado sube a 45 s; cualquier voz del
// profesional lo devuelve a 15 s.
export const LIVE_ANSWER_IDLE_SECONDS = 45;
export const TASK_OPEN_NOTICE = "Niza se desactivó: esperó " + LIVE_ANSWER_IDLE_SECONDS + " segundos con una tarea a medias. Al activarla de nuevo, retoma donde quedaron.";
export const ANSWER_IDLE_NOTICE = "Niza se desactivó: esperó " + LIVE_ANSWER_IDLE_SECONDS + " segundos tu respuesta. Revisa la pantalla antes de pedirlo de nuevo; púlsala para activarla.";

/** ¿Lo último que dijo Niza termina en una pregunta al profesional? (mira solo la última oración). */
export function endsWithQuestion(text: unknown): boolean {
  if (typeof text !== "string") return false;
  const trimmed = text.replace(/[\s»"')\]]+$/u, "");
  if (!trimmed) return false;
  const sentences = trimmed.split(/(?<=[.!?])\s+/u);
  const last = sentences[sentences.length - 1] ?? "";
  // «¿Algo más?» tras terminar no deja nada pendiente: sigue el límite normal de 15 s.
  if (/\b(?:algo\s+m[aá]s|otra\s+cosa)\b/iu.test(last) && last.split(/\s+/).length <= 8) return false;
  return /\?$/.test(last);
}

/** ¿La respuesta de una función deja a Niza esperando una decisión del profesional? */
export function outputAwaitsAnswer(output: unknown): boolean {
  if (typeof output !== "string") return false;
  try {
    const value: unknown = JSON.parse(output);
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const v = value as Record<string, unknown>;
    const saveOffer=v.saveOffer && typeof v.saveOffer==="object" && !Array.isArray(v.saveOffer) ? v.saveOffer as Record<string,unknown> : undefined;
    return v.alreadyRegistered === true || v.reason === "transcript_pending" ||
      v.saved!==true && saveOffer?.needsVoiceConfirmation===true && typeof saveOffer.confirmationId==="string" ||
      v.needsVoiceConfirmation === true || v.needsOverlapConfirmation === true || typeof v.nextQuestion === "string" && v.nextQuestion.trim() !== "";
  } catch { return false; }
}

/** ¿Hay que apagar a Niza ahora? Pura: el panel la consulta una vez por segundo. */
export function silenceVerdict(clock: SilenceClock): SilenceVerdict {
  const { now, startedAt, lastActivityAt, working, lastWorkAt } = clock;
  if (working) {
    // Trabajando nunca se corta por silencio; solo por el tope, contado desde la última conversación.
    const since = Math.max(startedAt, lastActivityAt ?? startedAt);
    return now - since >= LIVE_WORK_MAX_SECONDS * 1000 ? { close: true, reason: "work_limit" } : { close: false };
  }
  const quietSince = Math.max(startedAt, lastActivityAt ?? startedAt, lastWorkAt ?? startedAt);
  if (clock.startupRejected && lastActivityAt === null && !clock.afterTool && !clock.taskOpen && !clock.awaitingAnswer) {
    return now - startedAt >= LIVE_ANSWER_IDLE_SECONDS * 1000 ? { close: true, reason: "startup_error" } : { close: false };
  }
  if (clock.paused) return now - quietSince >= LIVE_IDLE_SECONDS * 1000 ? { close: true, reason: "idle" } : { close: false };
  if (clock.awaitingAnswer) return now - quietSince >= LIVE_ANSWER_IDLE_SECONDS * 1000 ? { close: true, reason: "unanswered" } : { close: false };
  if (clock.taskOpen) return now - quietSince >= LIVE_ANSWER_IDLE_SECONDS * 1000 ? { close: true, reason: "task" } : { close: false };
  if (clock.owesReport || clock.owesReply) return now - quietSince >= LIVE_ANSWER_IDLE_SECONDS * 1000 ? { close: true, reason: "no_report" } : { close: false };
  if (clock.afterTool && !clock.reported) return now - quietSince >= LIVE_ANSWER_IDLE_SECONDS * 1000 ? { close: true, reason: "after_tool" } : { close: false };
  if (lastActivityAt === null) return now - quietSince >= LIVE_FIRST_WAKE_SECONDS * 1000 ? { close: true, reason: "no_speech" } : { close: false };
  return now - quietSince >= LIVE_IDLE_SECONDS * 1000 ? { close: true, reason: "idle" } : { close: false };
}

/** Mensajes que reinician el silencio: voz del profesional, voz de Niza y la conversación delegada. */
export function isSilenceBreaker(type: unknown): boolean {
  // Los eventos de control response.event, uso, reanudación y delegación no son voz.
  return typeof type === "string" && (/^session\.(input|output)_transcript\.(delta|done|completed)$/.test(type) || type === "session.output_audio.delta" || type === "input_audio_buffer.speech_started" || type === "input_audio_buffer.speech_stopped");
}

/** Solo etiquetas conocidas. El identificador del proveedor nunca sale al registro. */
export function rejectedLiveSource(message: Record<string, unknown>): string {
  const id = liveCommandId(message);
  if (id) {
    if (id === "speakdent_greeting" || id === "speakdent_greeting_recovery") return "saludo";
    if (id.startsWith("speakdent_engine_")) return "motor";
    if (id.startsWith("speakdent_reasoning_")) return "razonamiento";
    if (id.startsWith("speakdent_continue_")) return "continuacion";
    if (id.startsWith("speakdent_resume_context_")) return "contexto";
    if (id.startsWith("speakdent_resume_confirmed_")) return "continuacion";
  }
  return "";
}

export function missingToolReport(now: number, finishedAt: number | null, voiceAt: number | null, working: boolean): boolean {
  return !working && finishedAt !== null && now - finishedAt >= 12000 && nizaOwesReport(finishedAt, voiceAt);
}
