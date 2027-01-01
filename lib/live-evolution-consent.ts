/** Una sola confirmación para guardar una evolución (23-dic-2026, Luis: «demasiada pregunta de confirmación y guardado, con que
 * lo haga una vez es suficiente»).
 *
 * Niza preguntaba de nuevo, aunque el profesional ya hubiera dicho «sí», cuando:
 *  - respondía después de los 2 minutos que dura el confirmationId (habitual en el chat escrito);
 *  - la app renovaba el número de revisión sin cambiar nada de lo ofrecido (por ejemplo, al releer la ficha);
 *  - la evolución ya estaba guardada y Niza volvía a ofrecerla.
 * SpeakDent recuerda aquí qué ofreció exactamente. El «sí» vale mientras la propuesta siga siendo la misma; si cambió el texto,
 * la fecha o las marcas, es otra propuesta y se pregunta una vez por ella.
 */
import { stableReviewValue, type VoiceReviewPlan } from "./live-review-revision.ts";

type Offered = Partial<Pick<VoiceReviewPlan, "reviewId" | "patientName" | "clinicalDate" | "title" | "body" | "changes" | "noteOnly" | "literalFallback" | "addsToSession">>;

const YES = new Set(["si", "dale", "ok", "okey", "okay", "confirmo", "confirmado", "correcto", "perfecto", "hazlo", "guarda", "guardala", "guardalo", "guardar", "registrala", "claro"]);
const FILLER = new Set(["niza", "por", "favor", "porfa", "porfavor", "gracias", "ya", "la", "esta", "esa", "evolucion", "bien", "listo", "asi", "de", "acuerdo", "que", "nomas", "ahora"]);

/** Un «sí» completo y sin nada más. «Sí, pero agrega…», «no la guardes» o cualquier dato nuevo no lo es. */
export function saysYesToSave(text: string): boolean {
  const words = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return words.length > 0 && words.length <= 10 && words.every(word => YES.has(word) || FILLER.has(word)) && words.some(word => YES.has(word));
}

export class EvolutionSaveConsent {
  private offered: { reviewId: string; content: string; turn: number } | null = null;
  private static content(plan: Offered) {
    return stableReviewValue([plan.patientName, plan.clinicalDate, plan.title, plan.body, plan.changes, plan.noteOnly === true, plan.literalFallback === true, plan.addsToSession]);
  }
  /** Se registra cada vez que Niza recibe la pregunta de guardar. */
  offer(plan: Offered, turn: number) {
    if (plan.reviewId) this.offered = { reviewId: plan.reviewId, content: EvolutionSaveConsent.content(plan), turn };
  }
  matches(plan:Offered){
    return !!this.offered&&this.offered.reviewId===plan.reviewId&&this.offered.content===EvolutionSaveConsent.content(plan);
  }
  /** ¿Lo que se va a guardar es exactamente lo ofrecido, y el profesional habló después de la pregunta? */
  private answered(plan: Offered, turn: number) {
    return !!this.offered && this.offered.reviewId === plan.reviewId && turn > this.offered.turn && this.offered.content === EvolutionSaveConsent.content(plan);
  }
  /**
   * approved: Niza trajo el confirmationId vigente. Basta si la revisión es la misma o si solo cambió su número.
   * Sin él, vale el «sí» escrito o transcrito del turno actual a la propuesta idéntica (allowText).
   */
  allows(input: { plan: Offered & { revision?: string }; revision: unknown; approved: boolean; text: string; turn: number; allowText: boolean }): boolean {
    if (input.approved && !!input.plan.revision && input.revision === input.plan.revision) return true;
    if (!this.answered(input.plan, input.turn)) return false;
    return input.approved || (input.allowText && saysYesToSave(input.text));
  }
}

/** La revisión ya se guardó (por Niza o con el botón de la ventana): se informa y no se ofrece otra vez. */
export function alreadySavedReview(receipt: Record<string, unknown>): Record<string, unknown> | null {
  if (receipt.saved !== true) return null;
  return { ...receipt, ready: false, alreadySaved: true, message: "Esta evolución ya está guardada. Dilo en una frase; no preguntes si la guarda ni la prepares otra vez." + (receipt.partial === true ? " Quedaron datos del odontograma por verificar en la ficha." : "") };
}
