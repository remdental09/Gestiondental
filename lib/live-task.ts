// Tarea en curso de Niza (pedido de Luis, 10-dic-2026): mientras se llena una ficha, un formulario caja por caja o un documento clínico,
// la llamada se corta a los 15 segundos de silencio sin trabajo real;
// al volver a activarla Niza retoma donde quedó. No guarda datos de pacientes: solo qué tipo de tarea era y cuándo.

/** Silencio máximo mientras el profesional revisa una tarea sin trabajo activo. */
export const LIVE_TASK_IDLE_SECONDS = 15;
/** Una tarea sin novedades por más de esto ya no se retoma sola. */
export const LIVE_TASK_TTL_MS = 10 * 60 * 1000;
export const TASK_IDLE_NOTICE = "Niza se desactivó tras " + LIVE_TASK_IDLE_SECONDS + " segundos de silencio. Al activarla de nuevo, retoma donde quedaron.";

export type LiveTaskKind = "ingreso" | "formulario" | "documento" | "agenda" | "presupuesto" | "verificacion" | "evolucion";

export const AGENDA_WRITE_TOOLS = new Set(["create_appointment", "move_app_appointment", "cancel_app_appointment", "move_agenda_event", "cancel_agenda_event", "create_agenda_block", "remove_agenda_block", "set_agenda_block_reason", "set_appointment_status"]);

/** Solo una intención de modificar la agenda, no consultar fechas o abrir la vista. */
export function agendaWriteIntent(text: unknown): boolean {
  if (typeof text !== "string") return false;
  const s = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return /\b(?:agendar|agendame|agendala|agendalo|reagendar|reagenda|reagendame|citala|citalo|citame)\b|\bagenda\s+(?:a|al|una|un|para)\b|\b(?:mueve|mover|cambia|cambiar|cancela|cancelar|anula|anular|elimina|eliminar|bloquea|bloquear|desbloquea|desbloquear)\b[^.!?]{0,100}\b(?:cita|hora|agenda|box|bloqueo)\b/.test(s);
}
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
  if (name === "complete_task" || name === "save_clinical_review" || name === "save_budget_draft" || name === "fill_new_patient_form" && value.uncertain === true) {
    if (value.uncertain === true || value.saved === true && value.verified !== true) return { kind: "verificacion", action: "start" };
    if (value.verified === true && value.saved === true) return { action: "clear" };
    if (name === "complete_task" && (value.needsVoiceConfirmation === true || value.inProgress === true)) return { kind: "formulario", action: "start" };
  }
  if (["structure_clinical_evolution","get_clinical_review_plan","amend_clinical_review","get_clinical_review_status","save_clinical_review"].includes(name)) {
    if(value.discarded===true || value.saved===true&&value.verified===true)return {action:"clear"};
    if(value.saved!==true && (typeof value.reviewId==="string" && (value.prepared===true||value.ready===true||value.inProgress===true||value.updated===true) ||
      value.reason==="transcript_pending"||value.needsVoiceConfirmation===true))return {kind:"evolucion",action:"start"};
  }
  if (name === "discard_budget_draft" && value.discarded === true) return { action: "clear" };
  if (/^(?:make_budget|(?:open|resume|edit|show|validate|get|save)_budget_draft|apply_budget_protocol)$/.test(name)) {
    if (value.saved === true && value.verified === true) return { action: "clear" };
    if (value.ok === true && typeof value.draftId === "string" && value.saved !== true && value.discarded !== true)
      return { kind: "presupuesto", action: "start" };
  }
  if (AGENDA_WRITE_TOOLS.has(name)) {
    // Un recibo verificado cierra la tarea; un error, una pregunta o un resultado incierto no.
    if (value.verified === true && (value.created === true || value.changed === true || value.saved === true || value.updated === true || value.cancelled === true || value.deleted === true || value.removed === true)) return { action: "clear" };
    return { kind: "agenda", action: "start" };
  }
  if (name === "get_appointment_availability" && value.bookingSetup === true) return { kind: "agenda", action: "start" };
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
    if (value.inProgress === true || value.filled === true || Array.isArray(value.pendingFields) && value.pendingFields.length > 0 ||
        typeof value.nextQuestion === "string" || typeof value.summary === "string" || value.saved === true || value.ready === true) return { kind: "documento", action: "start" };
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
  if (task.kind === "evolucion") return "RETOMAR: si el profesional pide continuar, identifica de nuevo la ficha, lee el borrador de evolución existente y su estado. Si no hay una revisión inequívoca, pregunta cuál. No vuelvas a estructurar ni guardar automáticamente; conserva lo preparado y pide autorización de la misma revisión.";
  if (task.kind === "verificacion") return "RETOMAR: quedó una escritura sin verificar. Si pide retomar, identifica la ficha y consulta el resultado antes de cualquier acción. No repitas el guardado.";
  if (task.kind === "presupuesto") return "RETOMAR: si pide continuar, identifica al paciente y consulta list_budget_drafts. Si hay varios, pregunta cuál. Relee el borrador elegido con get_budget_draft sin crear, guardar, enviar ni mostrar nada por iniciativa propia.";
  if (task.kind === "agenda") return "RETOMAR: había una gestión de agenda pendiente. Si el profesional pide retomarla, revisa primero la agenda y el contexto disponible. Si existe la cita o el cambio solicitado, informa el resultado; no lo repitas. Si falta contexto, pide únicamente lo necesario. Nunca crees, muevas ni canceles una cita automáticamente al saludar ni repitas una escritura incierta sin verificarla y contar con autorización.";
  if (task.kind === "documento") return "RETOMAR: la llamada anterior se cortó mientras preparabas por voz un documento clínico (receta, certificado, orden o consentimiento) de la ficha abierta. Después de saludar en una frase, comprueba con get_screen_state que el documento sigue en pantalla (si no, no lo retomes); si está, di que retomas donde quedaron y llama fill_clinical_document con el mismo tipo y sin datos: te devuelve lo ya escrito y la siguiente pregunta (nextQuestion) o el summary. Continúa desde ahí, sin repetir lo ya escrito.";
  return task.kind === "ingreso"
    ? "RETOMAR: había un ingreso por voz en curso; la ficha puede estar ya creada y el formulario cerrado. Comprueba get_screen_state y llama fill_new_patient_form sin datos con resume=true: solo recupera un ingreso activo de esta pantalla, jamás crea otro. Si resumeUnavailable, pide identificar la ficha y no repitas el ingreso. Continúa únicamente desde nextQuestion."
    : "RETOMAR: la llamada anterior se cortó mientras llenabas un formulario que sigue abierto en pantalla. Después de saludar en una frase, comprueba con get_screen_state que ese formulario sigue abierto (si no, no lo retomes); si está, di que retomas donde quedaron y llama fill_form sin datos: te devuelve las cajas con lo ya escrito y la siguiente pregunta (nextQuestion). Continúa desde ahí, sin repetir lo ya escrito.";
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const store = (): Store | null => { try { return typeof sessionStorage === "undefined" ? null : sessionStorage; } catch { return null; } };

export function readLiveTask(storage: Store | null = store(), scope = ""): LiveTask | null {
  try {
    const parsed = JSON.parse(storage?.getItem(scope ? LIVE_TASK_KEY + ":" + scope : LIVE_TASK_KEY) || "null") as Partial<LiveTask> | null;
    return parsed && (parsed.kind === "ingreso" || parsed.kind === "formulario" || parsed.kind === "documento" || parsed.kind === "agenda" || parsed.kind === "presupuesto" || parsed.kind === "verificacion" || parsed.kind === "evolucion") && typeof parsed.at === "number" ? { kind: parsed.kind, at: parsed.at } : null;
  } catch { return null; }
}
export function writeLiveTask(task: LiveTask | null, storage: Store | null = store(), scope = "") {
  const key = scope ? LIVE_TASK_KEY + ":" + scope : LIVE_TASK_KEY;
  try { if (task) storage?.setItem(key, JSON.stringify({kind:task.kind,at:task.at})); else storage?.removeItem(key); } catch { /* sin almacenamiento: no se retoma tras recargar */ }
}
