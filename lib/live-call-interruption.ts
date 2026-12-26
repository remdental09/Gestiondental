const STORE_KEY = "speakdent-niza-audio-interruption-v1";
export const CALL_RESUME_MIN_INTERRUPTION_MS = 3_500;
export const CALL_RESUME_MAX_INTERRUPTION_MS = 60 * 60 * 1000;
/**
 * Con una llamada telefónica (o cualquier otra app que toma el audio) la conversación se corta sola, suelta el micrófono y
 * al volver se reconecta (15-dic-2026, pedido de Luis). Se corta recién pasado el mínimo que cuenta como llamada: un aviso
 * breve no corta, y todo corte deja una reanudación válida.
 */
export const CALL_DROP_AFTER_MS = CALL_RESUME_MIN_INTERRUPTION_MS + 500;
type Marker = { hiddenAt: number | null; interruptedAt: number | null; resumedAt: number | null };
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const storage = (): Store | null => { try { return typeof sessionStorage === "undefined" ? null : sessionStorage; } catch { return null; } };

function readMarker(store = storage()): Marker | null {
  try {
    const value = JSON.parse(store?.getItem(STORE_KEY) || "null") as Partial<Marker> | null;
    if (!value || ![value.hiddenAt, value.interruptedAt, value.resumedAt].every(v => v === null || typeof v === "number" && Number.isFinite(v))) return null;
    return { hiddenAt: value.hiddenAt ?? null, interruptedAt: value.interruptedAt ?? null, resumedAt: value.resumedAt ?? null };
  } catch { return null; }
}
function writeMarker(value: Marker, store = storage()) {
  try { store?.setItem(STORE_KEY, JSON.stringify(value)); } catch { /* sin storage: la recuperación queda limitada a la página viva */ }
}

/** Marca que SpeakDent pasó a segundo plano mientras Niza estaba activa. */
export function markCallInterruptionHidden(now = Date.now(), store = storage()) {
  const prior = readMarker(store);
  const recent = prior && (prior.interruptedAt === null || now - prior.interruptedAt <= CALL_RESUME_MAX_INTERRUPTION_MS);
  writeMarker({
    hiddenAt: recent && prior.hiddenAt !== null ? prior.hiddenAt : now,
    interruptedAt: recent ? prior.interruptedAt : null,
    resumedAt: recent ? prior.resumedAt : null,
  }, store);
}

/** Señal de que el sistema tomó temporalmente el audio; la web no recibe el motivo exacto. */
export function markCallAudioInterrupted(now = Date.now(), store = storage()) {
  const prior = readMarker(store);
  if (prior?.interruptedAt !== null && prior?.interruptedAt !== undefined && prior.resumedAt === null && now >= prior.interruptedAt && now - prior.interruptedAt <= CALL_RESUME_MAX_INTERRUPTION_MS) return;
  const keepHidden = prior?.hiddenAt !== null && prior?.hiddenAt !== undefined && Math.abs(now - prior.hiddenAt) <= 60_000;
  writeMarker({ hiddenAt: keepHidden ? prior.hiddenAt : null, interruptedAt: now, resumedAt: null }, store);
}

/** Registra que el audio volvió después de la interrupción. */
export function markCallAudioResumed(now = Date.now(), store = storage()) {
  const prior = readMarker(store);
  if (!prior || prior.interruptedAt === null || now < prior.interruptedAt) return;
  writeMarker({ ...prior, resumedAt: now }, store);
}

/** Consume una única reanudación; descarta alertas breves y marcadores antiguos. */
export function takeCallInterruptionResume(now = Date.now(), store = storage()): boolean {
  const marker = readMarker(store);
  try { store?.removeItem(STORE_KEY); } catch { /* nada */ }
  if (!marker || marker.interruptedAt === null) return false;
  const resumedAt = marker.resumedAt ?? now;
  const duration = resumedAt - marker.interruptedAt;
  return duration >= CALL_RESUME_MIN_INTERRUPTION_MS
    && duration <= CALL_RESUME_MAX_INTERRUPTION_MS
    && now >= resumedAt
    && now - resumedAt <= CALL_RESUME_MAX_INTERRUPTION_MS;
}

export type CallAudioState = { audioSessionState?: string; tracks: ReadonlyArray<{ muted?: boolean; readyState?: string }>; peerState?: string };
/** ¿El audio sigue tomado por el sistema? Todas las pistas mudas o terminadas (no solo una), la sesión de audio interrumpida o la conexión caída. */
export function callStillInterrupted(state: CallAudioState): boolean {
  return state.audioSessionState === "interrupted"
    || (state.tracks.length > 0 && state.tracks.every(track => track.muted === true || track.readyState === "ended"))
    || ["disconnected", "failed"].includes(state.peerState ?? "");
}

export function clearCallInterruptionMarker(store = storage()) {
  try { store?.removeItem(STORE_KEY); } catch { /* nada */ }
}

export function isMobilePhoneBrowser(userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent): boolean {
  return /Android|iPhone|iPad|iPod/i.test(userAgent);
}

/** Exige confirmación antes de reanudar cualquier tarea clínica tras la interrupción. */
export function guardedCallResumeInstruction(greeting: string, taskInstruction: string): string {
  return [
    greeting || "Di: «La conversación se interrumpió y el proceso quedó incompleto. ¿Retomamos?».",
    "Después de preguntar, espera una confirmación afirmativa clara. No uses herramientas, no cambies pantallas ni ejecutes acciones clínicas antes de esa confirmación.",
    "Si en vez de responder te da una orden nueva y clara, eso también retoma: haz esa orden, no vuelvas a preguntar y no sigas con lo anterior.",
    taskInstruction
      ? "Solo después de que el profesional confirme que quiere retomar, sigue esta instrucción de recuperación y verifica el estado actual antes de actuar: " + taskInstruction
      : "Si confirma, no inventes qué proceso estaba haciendo; pregunta qué quiere continuar.",
    "Si dice que no, que cortes, o se despide, termina la conversación sin retomar el proceso. Si no responde, no vuelvas a preguntar; la aplicación cerrará por silencio.",
  ].join(" ");
}

/** Reconoce respuestas claras a «¿Retomamos?». */
export function classifyCallResumeAnswer(text: string): "resume" | "close" | null {
  const clean = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9ñ]+/g, " ").trim();
  if (!clean) return null;
  if (/^(?:(?:niza|nisa|lisa) )?(no(?: gracias)?|corta(?: la conversacion)?|cortemos|cuelga|termina la conversacion|termina la llamada|finaliza la conversacion|chao|chau|adios|hasta luego|dejalo|dejemoslo)(?:\b|$)/.test(clean) || /\bno (?:quiero |vamos a )?(?:retom|continu|sig)/.test(clean)) return "close";
  // No tomar un «sí» condicional o rectificado como permiso para reabrir la sesión.
  if (/\b(?:no|espera|detente|todavia no|un momento)\b/.test(clean)) return null;
  if (/\b(retoma|retomar|retomemos|continuemos|continuar|sigamos|sigue|continua|termina lo que|hazlo|prosigue|procede)\b/.test(clean)) return "resume";
  if (/^(?:(?:niza|nisa|lisa) )?(si|claro|dale|ok|okay|bueno|perfecto|ya|por supuesto|de acuerdo)(?:\b|$)/.test(clean)) return "resume";
  return null;
}

export type CallResumeDecision = "resume" | "order" | "close" | null;
const plainWords = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9ñ]+/g, " ").trim();
const LEAD = /^(?:(?:niza|nisa|lisa|oye|si|no|ya|claro|dale|ok|okay|bueno|perfecto|gracias|mejor|ahora|entonces|por favor|retomemos|continuemos|sigamos|y) )+/;
const ORDER = /^(?:me |lo |la )?(?:busca|abre|muestra|ve a |anda a |ingresa|registra|agrega|anota|agenda|reagenda|mueve|cancela|anula|guarda|graba|crea|haz|prepara|evoluciona|corrige|cambia|marca|receta|emite|envia|manda|imprime|descarga|consulta|revisa|lee|dime|dame|carga|recuerda|calcula|llama)(?:me|le|lo|la|los|las|melo|mela|selo|sela)?(?:\b|$)/;
const REQUEST = /^(?:quiero|necesito|puedes|podrias|quisiera|me puedes|hay que|vamos a) (?!retomar|continuar|seguir|terminar|cortar|colgar|esperar|parar|detener)[a-z]+(?:ar|er|ir)(?:me|le|lo|la|los|las)?\b/;

/** Como `classifyCallResumeAnswer`, y además reconoce una orden nueva: pedir algo al volver también es retomar. */
export function decideCallResume(text: string): CallResumeDecision {
  const clean = plainWords(text);
  if (!clean || /\b(?:espera|detente|todavia no|un momento)\b/.test(clean)) return classifyCallResumeAnswer(text);
  // El retiro manda sobre la orden con que empezó la frase: «busca a Ana, no, no quiero continuar».
  if (/\bno (?:quiero |vamos a )?(?:retom|continu|sig)/.test(clean)) return "close";
  if (/\b(?:mejor no|dejalo|dejala|olvidalo|olvidala|no gracias)\b|\bno$/.test(clean)) return classifyCallResumeAnswer(text) === "close" ? "close" : null;
  const request = clean.replace(LEAD, "");
  return ORDER.test(request) || REQUEST.test(request) ? "order" : classifyCallResumeAnswer(text);
}

export const CALL_RESUME_SETTLE_MS = 1_200;
/** Una frase dicha con pausas («busca a… Ana») sigue siendo la misma. */
const CALL_RESUME_GAP_MS = 3_000;
const CALL_RESUME_ECHO_MS = 4_000;
export const CALL_RESUME_ORDER_TTL_MS = 20_000;
/**
 * Respuesta a «¿Retomamos?» armada con los trozos de voz: GPT-Live 1.2 casi nunca avisa que la frase terminó.
 * Se decide cuando no llegan más palabras por un momento, para no tomar el «sí» de «sí, espera».
 */
export class CallResumeReply {
  private text = ""; private at = 0; private ended = false; private asked = ""; private askedAt = 0; private since = 0;
  reset() { this.text = ""; this.at = 0; this.ended = false; this.asked = ""; this.askedAt = 0; this.since = 0; }
  /** Voz de Niza durante la pausa: su propio eco no responde por el profesional. */
  niza(delta: string, now = Date.now()) { this.asked = (this.asked + delta).slice(-600); this.askedAt = now; }
  partial(delta: string, now = Date.now()) {
    if (this.ended || now - this.at > CALL_RESUME_GAP_MS) this.text = "";
    if (!this.text) this.since = now;
    this.text = (this.text + delta).slice(-600); this.at = now; this.ended = false;
  }
  final(text: string, now = Date.now()) { if (!text.trim()) return; if (!this.text) this.since = now; this.text = text; this.at = now; this.ended = true; }
  heard(now = Date.now()): boolean { return !!plainWords(this.text) && now - this.at <= CALL_RESUME_ORDER_TTL_MS && !this.echo(); }
  settled(now = Date.now()): boolean { return this.ended || now - this.at >= CALL_RESUME_SETTLE_MS; }
  decision(now = Date.now()): CallResumeDecision { return this.heard(now) && this.settled(now) ? decideCallResume(this.text) : null; }
  private echo(): boolean {
    const said = plainWords(this.text);
    // Una sola palabra («sigamos») también puede ser una respuesta: solo es eco si se oye junto con la pregunta.
    if (!said.includes(" ") && (/^(?:si|claro|dale|ok|okay|ya)$/.test(said) || this.since - this.askedAt > CALL_RESUME_ECHO_MS)) return false;
    return (" " + plainWords(this.asked) + " ").includes(" " + said + " ");
  }
}

/**
 * ¿Vale una llamada que llegó durante la pausa? Una orden nueva la respalda aunque sus palabras lleguen después.
 * Un «sí» solo respalda lecturas posteriores a él: retomar nunca repite por su cuenta una escritura.
 */
export function callResumeAllows(decision: CallResumeDecision, heardAtCall: boolean, writes: boolean): boolean {
  return decision === "order" || decision === "resume" && heardAtCall && !writes;
}
