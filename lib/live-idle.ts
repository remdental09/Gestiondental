// Silencio de la voz: Niza se desactiva sola después de 8 segundos sin hablar ni oír nada (pedido del usuario).
// OpenAI no cierra la sesión por inactividad: a los `idle_timeout_s` segundos la deja en espera (`session.paused`),
// que sigue facturándose a tarifa reducida. Por eso el panel, al recibir `session.paused`, cierra la sesión de verdad.
export const LIVE_IDLE_SECONDS = 8; // la API exige entre 5 y 60
export const LIVE_FIRST_WAKE_SECONDS = 30; // si nadie habla tras activarla, se cierra igual
export const IDLE_NOTICE = "Niza se desactivó tras " + LIVE_IDLE_SECONDS + " segundos de silencio. Púlsala para activarla de nuevo.";
export const NO_SPEECH_NOTICE = "Niza se desactivó porque no escuchó nada. Púlsala para activarla de nuevo.";

/** Un `session.paused` se toma como silencio solo si ya hubo conversación y no hay una consulta en curso. */
export function shouldCloseOnPause(state: { activitySeen: boolean; pendingCalls: number }): boolean {
  return state.activitySeen && state.pendingCalls === 0;
}

/** Mensajes que cuentan como actividad de la conversación (transcripciones, respuestas y reanudación). */
export function isConversationActivity(type: unknown): boolean {
  return typeof type === "string" && (type === "session.resumed" || /transcript/.test(type) || type.startsWith("response."));
}
