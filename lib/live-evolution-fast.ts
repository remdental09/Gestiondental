/** Evolución por voz más ágil (15-dic-2026, Luis: «las evoluciones de Niza son muy lentas»).
 *
 * Antes, una evolución dictada a Niza encadenaba en serie:
 *  1) el motor de dictado con el agente de herramientas (hasta 4 vueltas al modelo, cada una con ~68.000 caracteres de
 *     instrucciones, y si se agotaba, otra pasada única más);
 *  2) una vuelta completa de Niza solo para pedir get_clinical_review_plan, pensada en «alto» porque venía de una función clínica;
 *  3) al guardar, otra vuelta en «alto» y una consulta de avisos clínicos que ya se habían dicho al ofrecer guardar.
 *
 * Ahora: la voz básica usa una pasada del mismo motor. La revisión completa conserva el agente habilitado. El resultado
 * del motor ya trae la propuesta y la pregunta de guardar, y las funciones del motor de evolución no suben el razonamiento:
 * lo clínico ya lo hizo el motor; a Niza solo le queda resumir y preguntar. La relectura verificada al guardar no cambia.
 */
import type { VoiceReviewPlan } from "./live-review-revision.ts";

/** Funciones del motor de evoluciones: el trabajo clínico lo hace el motor, no el razonamiento de la voz. */
export const EVOLUTION_MOTOR_TOOLS: ReadonlySet<string> = new Set(["structure_clinical_evolution", "amend_clinical_review", "save_clinical_review", "get_clinical_review_plan"]);

/** ¿Usar el agente con herramientas (varias vueltas) para este dictado?
 * La ficha manual y la revisión completa mantienen las herramientas. Solo 0 y 1 fuerzan el modo de voz. */
export function dictationAgentWanted(options: { voice: boolean; listed: boolean; flag?: string; sensitivity?: "basic" | "full" }): boolean {
  if (!options.listed) return false;
  if (!options.voice) return true;
  const flag = options.flag?.trim();
  if (flag === "0" || flag === "1") return flag === "1";
  return options.sensitivity === "full";
}

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/**
 * Espera a que la ventana de la ficha muestre la propuesta lista (la pantalla se actualiza un instante después de que
 * responde el motor). Devuelve el plan listo, o null si no quedó listo a tiempo: entonces Niza lo lee como antes.
 */
export async function waitForReadyPlan(inspect: () => VoiceReviewPlan, options: { timeoutMs?: number; stepMs?: number; wait?: (ms: number) => Promise<void>; isCurrent?: () => boolean } = {}): Promise<VoiceReviewPlan | null> {
  const timeoutMs = options.timeoutMs ?? 2_000, stepMs = options.stepMs ?? 50, wait = options.wait ?? sleep;
  for (let waited = 0; ; waited += stepMs) {
    if (options.isCurrent && !options.isCurrent()) return null;
    const plan = inspect();
    if (plan.found && plan.ready && typeof plan.revision === "string" && plan.revision) return plan;
    if (waited >= timeoutMs) return null;
    await wait(stepMs);
  }
}

export const EVOLUTION_READY_MESSAGE = "Propuesta lista en la revisión clínica; no se ha guardado nada. No llames get_clinical_review_plan: di «Así quedó tu evolución» en una o dos frases (diagnósticos en palabras clínicas, sin códigos) y lee tal cual saveOffer.question. Con su «sí», save_clinical_review con revision y saveOffer.confirmationId, de una vez. Si corrige algo, amend_clinical_review.";

/** Resultado del motor con la propuesta y la pregunta de guardar incluidas, para que Niza no necesite otra vuelta. */
export function withReadyPlan(result: Record<string, unknown>, plan: VoiceReviewPlan, saveOffer: unknown): Record<string, unknown> {
  const { next: _next, message: _message, ...motor } = result;
  return { ...motor, ...plan, saveOffer, message: plan.literalFallback?
    "Falló la corrección de esta solicitud. Se conservó el dictado literal en la misma revisión. Pregunta solo saveOffer.question. Aún no se guardó nada.":EVOLUTION_READY_MESSAGE };
}

/** Campos con avisos, dudas y sugerencias del motor que Niza no debe leer en voz alta (15-dic-2026, Luis: «eliminemos tantas
 * advertencias de las evoluciones, que no las hable, solo que transcriba bien y deje guardar»). Siguen en la ventana de la ficha. */
const QUIET_KEYS = ["warnings", "clarifications", "itemWarnings", "diagnosisPrompts", "clinicalAlerts", "alertInstruction", "contradictions"] as const;

/** Lo que Niza recibe de una evolución por voz: sin avisos que leer. Si la revisión está lista, tampoco los motivos blandos;
 * con ready=false se conservan los bloqueos reales (identidad, revisión ocupada) para que pueda decirlos en corto. */
export function quietEvolutionForVoice<T extends Record<string, unknown>>(value: T): T {
  const out: Record<string, unknown> = { ...value };
  let hidden = false;
  for (const key of QUIET_KEYS) {
    if (key in out) { if (Array.isArray(out[key]) ? (out[key] as unknown[]).length > 0 : out[key] != null) hidden = true; delete out[key]; }
  }
  if (out.ready === true && "blockedReasons" in out) delete out.blockedReasons;
  if (hidden) out.screenNotes = "Los avisos del motor quedan a la vista en la ficha; no los leas ni preguntes por ellos.";
  return out as T;
}

