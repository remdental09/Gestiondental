// Tarea en curso de Niza (pedido de Luis, 10-dic-2026): mientras se llena una ficha, un formulario caja por caja o un documento clínico,
// la llamada no se corta a los 15 segundos de silencio (el dentista mira un dato, atiende algo); y si igual se corta,
// al volver a activarla Niza retoma donde quedó. No guarda datos de pacientes: solo qué tipo de tarea era y cuándo.

/** Silencio máximo mientras hay una tarea en curso (sin tarea: LIVE_IDLE_SECONDS). La espera se factura a tarifa reducida. */
export const LIVE_TASK_IDLE_SECONDS = 90;
/** Una tarea sin novedades por más de esto ya no se retoma sola. */
export const LIVE_TASK_TTL_MS = 10 * 60 * 1000;
export const TASK_IDLE_NOTICE = "Niza se desactivó tras " + LIVE_TASK_IDLE_SECONDS + " segundos de silencio. Al activarla de nuevo, retoma donde quedaron.";

export type LiveTaskKind = "ingreso" | "formulario" | "documento";
export type LiveTask = { kind: LiveTaskKind; at: number };

export const LIVE_TASK_KEY = "speakdent-niza-tarea";

/** Termina la tarea: se guardó, se canceló o se cerró la ventana. */
const END_BUTTON = /\b(guardar|crear|cancelar|cerrar|descartar|aceptar|listo)\b/;

/**
 * ¿Esta respuesta de una herramienta inicia (o mantiene) una tarea, o la termina?
 * start = sigue en curso (pregunta pendiente, formulario sin guardar); clear = terminó; null = no cambia nada.
 */
export function liveTaskUpdate(name: string, output: string, args: Record<string, unknown> = {}): { kind: LiveTaskKind; action: "start" | "clear" } | { action: "clear"; kind?: undefined } | null {
  let value: Record<string, unknown> = {};
  try { const parsed = JSON.parse(output); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) value = parsed as Record<string, unknown>; } catch { return null; }
  if (name === "fill_new_patient_form") {
    if (value.alreadyRegistered === true || value.resumeUnavailable === true) return { action: "clear" };
    // Una ficha puede estar creada y guardada, pero aún tener preguntas pendientes.
    if (value.inProgress === true || typeof value.nextQuestion === "string") return { kind: "ingreso", action: "start" };
    if (value.created === true && (value.inProgress === false || value.saved !== false)) return { action: "clear" };
    if (value.filled === true) return { kind: "ingreso", action: "start" };
    return null;
  }
  if (name === "fill_form") {
    if (value.inProgress === true || value.done === true || typeof value.nextQuestion === "string") return { kind: "formulario", action: "start" };
    return null;
  }
  // Receta, certificado, orden o consentimiento guiado por voz (11-dic-2026): mientras falte una pregunta, la lectura
  // del resumen o el «¿la emito?», el dentista puede tardar en contestar (busca la dosis, atiende al paciente).
  if (name === "fill_clinical_document") {
    if (value.needsVoiceConfirmation === true || Array.isArray(value.candidates) && value.candidates.length > 0 && value.emailed !== true && value.printed !== true && value.emitted !== true) return { kind: "documento", action: "start" };
    if (value.emitted === true || value.emailed === true || value.printed === true) return { action: "clear" };
    if (typeof value.nextQuestion === "string" || typeof value.summary === "string" || value.saved === true || value.ready === true) return { kind: "documento", action: "start" };
    return null;
  }
  if (name === "press_button" && value.pressed === true && END_BUTTON.test(String(args.label ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase())) return { action: "clear" };
  if (name === "press_key" && args.key === "Escape") return { action: "clear" };
  return null;
}

export const taskIsActive = (task: LiveTask | null | undefined, now = Date.now()): task is LiveTask => !!task && now - task.at < LIVE_TASK_TTL_MS && now >= task.at;

/** Qué le dice Niza al retomar tras un corte: la tarea sigue abierta en pantalla; se lee de ahí, no de memoria. */
export function resumeInstruction(task: LiveTask | null | undefined, now = Date.now()): string {
  if (!taskIsActive(task, now)) return "";
  if (task.kind === "documento") return "RETOMAR: la llamada anterior se cortó mientras preparabas por voz un documento clínico (receta, certificado, orden o consentimiento) de la ficha abierta. Después de saludar en una frase, comprueba con get_screen_state que el documento sigue en pantalla (si no, no lo retomes); si está, di que retomas donde quedaron y llama fill_clinical_document con el mismo tipo y sin datos: te devuelve lo ya escrito y la siguiente pregunta (nextQuestion) o el summary. Continúa desde ahí, sin repetir lo ya escrito.";
  return task.kind === "ingreso"
    ? "RETOMAR: había un ingreso por voz en curso; la ficha puede estar ya creada y el formulario cerrado. Comprueba get_screen_state y llama fill_new_patient_form sin datos con resume=true: solo recupera un ingreso activo de esta pantalla, jamás crea otro. Si resumeUnavailable, pide identificar la ficha y no repitas el ingreso. Continúa únicamente desde nextQuestion."
    : "RETOMAR: la llamada anterior se cortó mientras llenabas un formulario que sigue abierto en pantalla. Después de saludar en una frase, comprueba con get_screen_state que ese formulario sigue abierto (si no, no lo retomes); si está, di que retomas donde quedaron y llama fill_form sin datos: te devuelve las cajas con lo ya escrito y la siguiente pregunta (nextQuestion). Continúa desde ahí, sin repetir lo ya escrito.";
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const store = (): Store | null => { try { return typeof sessionStorage === "undefined" ? null : sessionStorage; } catch { return null; } };

export function readLiveTask(storage: Store | null = store()): LiveTask | null {
  try {
    const parsed = JSON.parse(storage?.getItem(LIVE_TASK_KEY) || "null") as Partial<LiveTask> | null;
    return parsed && (parsed.kind === "ingreso" || parsed.kind === "formulario" || parsed.kind === "documento") && typeof parsed.at === "number" ? { kind: parsed.kind, at: parsed.at } : null;
  } catch { return null; }
}
export function writeLiveTask(task: LiveTask | null, storage: Store | null = store()) {
  try { if (task) storage?.setItem(LIVE_TASK_KEY, JSON.stringify(task)); else storage?.removeItem(LIVE_TASK_KEY); } catch { /* sin almacenamiento: no se retoma tras recargar */ }
}
