/** Evolución por voz más ágil (15-dic-2026, Luis: «las evoluciones de Niza son muy lentas»).
 *
 * Antes, una evolución dictada a Niza encadenaba en serie:
 *  1) el motor de dictado con el agente de herramientas (hasta 4 vueltas al modelo, cada una con ~68.000 caracteres de
 *     instrucciones, y si se agotaba, otra pasada única más);
 *  2) una vuelta completa de Niza solo para pedir get_clinical_review_plan, pensada en «alto» porque venía de una función clínica;
 *  3) al guardar, otra vuelta en «alto» y una consulta de avisos clínicos que ya se habían dicho al ofrecer guardar.
 *
 * Ahora: el dictado de voz usa la pasada única del motor (sin agente; se reactiva con NIZA_DICTATION_AGENT=1), el resultado
 * del motor ya trae la propuesta y la pregunta de guardar, y las funciones del motor de evolución no suben el razonamiento:
 * lo clínico ya lo hizo el motor; a Niza solo le queda resumir y preguntar. La relectura verificada al guardar no cambia.
 */
import type { VoiceReviewPlan } from "./live-review-revision.ts";

/** Funciones del motor de evoluciones: el trabajo clínico lo hace el motor, no el razonamiento de la voz. */
export const EVOLUTION_MOTOR_TOOLS: ReadonlySet<string> = new Set(["structure_clinical_evolution", "amend_clinical_review", "save_clinical_review", "get_clinical_review_plan"]);

/** ¿Usar el agente con herramientas (varias vueltas) para este dictado? Por voz no, salvo que se pida con NIZA_DICTATION_AGENT=1. */
export function dictationAgentWanted(options: { voice: boolean; listed: boolean; flag?: string }): boolean {
  if (!options.listed) return false;
  return !options.voice || options.flag?.trim() === "1";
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

export const EVOLUTION_READY_MESSAGE = "Propuesta lista y a la vista en la ficha; no se ha guardado nada. No llames get_clinical_review_plan: di «Así quedó tu evolución» en una o dos frases (diagnósticos en palabras clínicas, sin códigos) y lee tal cual saveOffer.question. Con su «sí», save_clinical_review con revision y saveOffer.confirmationId, de una vez. Si corrige algo, amend_clinical_review.";

/** Resultado del motor con la propuesta y la pregunta de guardar incluidas, para que Niza no necesite otra vuelta. */
export function withReadyPlan(result: Record<string, unknown>, plan: VoiceReviewPlan, saveOffer: unknown): Record<string, unknown> {
  const { next: _next, message: _message, ...motor } = result;
  return { ...motor, ...plan, saveOffer, message: EVOLUTION_READY_MESSAGE };
}
