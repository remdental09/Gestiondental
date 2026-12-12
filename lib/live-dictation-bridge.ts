import { reviewStatusOutput, type ReviewReceipt } from "./live-review-receipt.ts";

/** Puente local entre el orquestador y el único revisor clínico de la ficha. No guarda ni llama a IA por su cuenta. */
/** Fecha explícita inválida nunca se sustituye silenciosamente por hoy. */
export function validClinicalDictationDate(value: unknown, today: string): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value > today) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}
export type LiveDictationRequest = { patientId: number; transcript: string; clinicalDate?: string; isCurrent: () => boolean };
export type LiveDictationResult = { prepared: boolean; shown: boolean; saved: false; motorFailed?: boolean; message: string; [key: string]: unknown };
export type LiveDictationHandler = { patientId: number; prepare: (request: LiveDictationRequest) => Promise<LiveDictationResult>; isOpen: () => boolean; receipt?: () => ReviewReceipt | null };
const blocked = (message: string): LiveDictationResult => ({ prepared: false, shown: false, saved: false, message });
export class LiveDictationBridge {
  private handler: LiveDictationHandler | null = null;
  private busy = false;
  register(handler: LiveDictationHandler): () => void {
    this.handler = handler;
    return () => { if (this.handler === handler) this.handler = null; };
  }
  isReviewOpen(patientId?: number): boolean {
    return Boolean(this.handler && (patientId === undefined || this.handler.patientId === patientId) && (this.busy || this.handler.isOpen()));
  }
  readReview(patientId: number, reviewId: string): Record<string,unknown> {
    const handler = this.handler;
    const receipt = handler?.patientId === patientId ? handler.receipt?.() : null;
    if (!receipt || receipt.reviewId !== reviewId) return {found:false,message:"No hay un comprobante de esa revisión en la ficha abierta. Relee la evolución por su ID antes de reintentar."};
    return reviewStatusOutput(receipt);
  }
  isSaving(patientId?: number): boolean {
    return patientId !== undefined && this.handler?.patientId === patientId && this.handler.receipt?.()?.stage === "saving";
  }
  async prepare(request: LiveDictationRequest): Promise<LiveDictationResult> {
    const handler = this.handler;
    if (!request.isCurrent()) return blocked("La sesión o ficha cambió; no se inició el dictado.");
    if (!handler || handler.patientId !== request.patientId) return blocked("El revisor de esa ficha aún no está disponible. Abre la ficha correcta y vuelve a pedirlo. No se procesó ni guardó nada.");
    if (this.busy || handler.isOpen()) return blocked("Hay una revisión clínica abierta. Termínala o ciérrala antes de preparar otra; no se volvió a procesar.");
    this.busy = true;
    try {
      const result = await handler.prepare(request);
      if (this.handler !== handler || !request.isCurrent()) return blocked("La ficha o la sesión cambió durante el dictado. No confirmes que se mostró ni repitas automáticamente; comprueba la ficha.");
      return result;
    } finally { this.busy = false; }
  }
}
export const liveDictationBridge = new LiveDictationBridge();
