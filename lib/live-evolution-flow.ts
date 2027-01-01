/** Trabas de la evolución en el celular (25-dic-2026, Luis: «revisa todo lo que pueda estar obstruyendo la evolución en Android y
 * en iPhone»). El panel de diagnóstico mostró que el canal de voz casi nunca entrega el cierre de la frase: cada paso esperaba
 * entero un final que no llega. Además, una propuesta sin guardar quedaba oculta tras el micrófono y frenaba todas las siguientes.
 */

/** Pasos del recorrido de evolución que no necesitan esperar el cierre de la frase si ya hubo silencio. */
const STEPS: ReadonlySet<string> = new Set(["open_patient_record", "structure_clinical_evolution", "get_clinical_review_plan",
  "amend_clinical_review", "save_clinical_review", "get_clinical_review_status", "mark_teeth"]);
export const evolutionStep = (name: string) => STEPS.has(name);

export const STEP_QUIET_MS = 600;
export const SEARCH_QUIET_MS = 1200;

/**
 * ¿Lo oído ya se asentó? Solo acorta una espera: no marca la frase como final ni autoriza guardar, enviar o descartar.
 * `fresh` = el profesional volvió a hablar y aún no se sabe qué dijo.
 */
export function settledSpeech(input: { text: string; fresh: boolean; lastInput: number; now: number; quietMs: number }): boolean {
  return !input.fresh && !!input.text.trim() && input.lastInput > 0 && input.now - input.lastInput >= input.quietMs;
}

export type PendingReview = { patientId: number; reviewId: string; patientName: string; correctionPending?:boolean; literalFallback?:boolean };

/** Qué dice Niza cuando una propuesta sin guardar impide seguir. Antes solo decía «hay una revisión abierta», sin salida. */
export function pendingReviewBlock(pending: PendingReview) {
  if(pending.correctionPending)return {prepared:false as const,saved:false as const,pendingReview:pending,
    nextQuestion:"Se conserva el relato sin corregir. ¿Reintento la corrección o lo descarto?",
    message:"No hay resultado confirmado. Lee get_clinical_review_plan y reintenta con amend_clinical_review y el mismo relato y reviewId. Solo descarta con autorización expresa. No ofrezcas guardar."};
  return { prepared: false as const, saved: false as const, pendingReview: pending,
    nextQuestion: pending.literalFallback ? "Quedó un dictado literal sin corrección automática. ¿Lo revisamos?" : `Quedó sin guardar la evolución de ${pending.patientName}. ¿La guardo o la descarto?`,
    message: `Hay una propuesta sin guardar de ${pending.patientName}. No se procesó el relato nuevo: consérvalo. Haz solo esa pregunta. ` +
      `Para guardarla: get_clinical_review_plan con patientId=${pending.patientId} y ese reviewId (identifica antes a esa persona con find_patient si buscaste a otra). ` +
      "Para descartarla: amend_clinical_review con el mismo patientId, reviewId y discard=true. Después sigue con el relato nuevo sin pedirlo otra vez." };
}

/** Orden expresa de descartar en lo último que dijo. Una negativa a descartar o un simple «no» no lo es. */
export function asksToDiscard(text: string): boolean {
  const said = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/\bno\s+(?:(?:la|lo|las|los|me|quiero|debes|vayas a)\s+)*(?:descart|borr|elimin|bot)/.test(said)) return false;
  return /\b(?:descart(?:a|ala|alo|ar|arla|arlo|emos)|borra(?:la|lo|r|rla)?|elimina(?:la|lo|r|rla)?|bota(?:la|lo)|no\s+(?:la|lo)\s+guardes)\b/.test(said);
}
