import {confirmedDictationFailure} from "./niza-receipts.ts";
import {checkReviewRequest,reviewBlock,type VoiceChartRequest,type VoiceReviewPlan,type VoiceSaveRequest} from "./live-review-revision.ts";
import { pendingReviewBlock, type PendingReview } from "./live-evolution-flow.ts";
import { reviewStatusOutput, type ReviewReceipt } from "./live-review-receipt.ts";

/** Puente local entre el orquestador y el único revisor clínico de la ficha. No guarda ni llama a IA por su cuenta. */
/** Fecha explícita inválida nunca se sustituye silenciosamente por hoy. */
export function validClinicalDictationDate(value: unknown, today: string): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value > today) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}
/** evolutionId: sumar a esa atención ya guardada («Sumar a esta sesión»), con el mismo motor de dictado. */
export type LiveDictationRequest = { originalTranscript?: string; mobileHandsFree?: boolean; /** La ficha puede abrirse antes de que cargue su revisor. */ waitForReviewer?: boolean; mobileBackground?: boolean; patientId: number; transcript: string; clinicalDate?: string; /** HH:MM solo si el profesional dijo a qué hora fue la atención. */ clinicalTime?: string; evolutionId?: number; isCurrent: () => boolean; onAccepted?: () => void };
export type LiveDictationResult = { prepared: boolean; shown: boolean; saved: false; motorFailed?: boolean; message: string; [key: string]: unknown };
export type LiveDictationHandler = { patientId: number; prepare: (request: LiveDictationRequest) => Promise<LiveDictationResult>; isOpen: () => boolean; receipt?: () => ReviewReceipt | null; plan?: () => VoiceReviewPlan; /** Piezas dictadas en la evolución ya guardada, tras su propia pregunta. */ chart?: (request:VoiceChartRequest) => Promise<Record<string,unknown>>; save?: (request:VoiceSaveRequest) => Promise<Record<string,unknown>>; amend?: (request:LiveAmendRequest) => Record<string,unknown>; /** Propuesta de Niza sin guardar que se puede guardar o descartar. */ pending?: () => PendingReview | null; discard?: (reviewId:string) => boolean; resume?: (background:boolean) => void };
/** Corrección del relato de la misma revisión abierta (nunca otra revisión). */
export type LiveAmendRequest = { patientId: number; reviewId: string; transcript: string; clinicalDate?: string; clinicalTime?: string };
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
  inspect(patientId:number, reviewId:string): VoiceReviewPlan {
    const handler=this.handler;
    const plan=handler?.patientId===patientId ? handler.plan?.() : undefined;
    return plan?.reviewId===reviewId ? plan : {found:false,ready:false,reviewId,message:"No está abierta esa revisión exacta; identifica la ficha y no vuelvas a guardar sin verificar."};
  }
  async saveReview(request:VoiceSaveRequest): Promise<Record<string,unknown>> {
    const handler=this.handler;
    const plan=this.inspect(request.patientId,request.reviewId);
    const problem=this.busy?"review_reader_busy":!handler?.save?"review_reader_absent":
      checkReviewRequest(request,plan,handler.patientId)??(request.canCommit?.()===false?request.commitProblem?.()??"review_commit_turn":undefined);
    if(problem||!handler?.save)return reviewBlock(request,problem??"review_reader_absent","Revisión no disponible, ocupada o modificada; vuelve a leer la propuesta. No se inició otra escritura.");
    this.busy=true;
    try {
      // Al desmontar y volver a abrir la misma ficha no sobrevive el permiso del revisor anterior.
      const result=await handler.save({...request,isCurrent:()=>this.handler===handler&&request.isCurrent()});
      if (this.handler!==handler || !request.isCurrent()){
        request.audit?.("review_reader_session","blocked");
        return {saved:false,verified:false,verificationFailed:true,message:"Cambió la sesión o ficha durante el guardado. Comprueba el registro antes de reintentar."};
      }
      return result;
    } finally {this.busy=false;}
  }
  async saveChart(request:VoiceChartRequest):Promise<Record<string,unknown>> {
    const handler=this.handler;
    if(this.busy||!handler?.chart||handler.patientId!==request.patientId)return {saved:false,verified:false,message:"Abre la ficha de esa evolución y vuelve a pedir la marca. No se marcó nada."};
    this.busy=true;
    try{return await handler.chart({...request,isCurrent:()=>this.handler===handler&&request.isCurrent()});}
    finally{this.busy=false;}
  }
  amendReview(request: LiveAmendRequest): Record<string,unknown> {
    const handler=this.handler;
    const transcript=typeof request.transcript==="string"?request.transcript.trim():"";
    if (!transcript || transcript.length>30000) return {updated:false,message:"Envía el relato íntegro corregido (no vacío)."};
    if (!handler?.amend || handler.patientId!==request.patientId) return {updated:false,message:"No está abierta la revisión de esa ficha. Abre la ficha correcta; no se cambió nada."};
    if (this.busy) return {updated:false,message:"La revisión está ocupada; espera y vuelve a leer get_clinical_review_plan."};
    return handler.amend({...request,transcript});
  }
  /** Propuesta sin guardar que hoy ocupa el revisor, aunque su ventana esté oculta tras el micrófono. */
  pendingReview(): PendingReview | null {
    return this.busy ? null : this.handler?.pending?.() ?? null;
  }
  /** La misma, dejándola disponible para guardarla si habían cerrado su ventana. */
  holdPending(background: boolean): PendingReview | null {
    const pending = this.pendingReview();
    if (pending) this.handler?.resume?.(background);
    return pending;
  }
  /** Descarta solo esa propuesta exacta, nunca una guardada, en curso o de escritura incierta. */
  async discardReview(patientId: number, reviewId: string, pause = () => new Promise<void>(resolve=>setTimeout(resolve,50))): Promise<Record<string,unknown>> {
    const handler=this.handler, pending=this.pendingReview();
    if (!handler?.discard || !pending || pending.patientId!==patientId || pending.reviewId!==reviewId)
      return {discarded:false,updated:false,message:"No hay una propuesta sin guardar con ese identificador; no se descartó nada."};
    if (!handler.discard(reviewId)) return {discarded:false,updated:false,message:"La revisión está ocupada o ya se guardó; no se descartó nada."};
    // El siguiente relato se acepta cuando la ventana ya quedó vacía.
    for (let attempt=0; attempt<40 && this.handler===handler && handler.isOpen(); attempt++) await pause();
    return {discarded:true,saved:false,reviewId,message:"Propuesta descartada. No se guardó nada en la ficha. Si hay un relato nuevo, prepáralo ahora."};
  }
  isSaving(patientId?: number): boolean {
    return patientId !== undefined && this.handler?.patientId === patientId && this.handler.receipt?.()?.stage === "saving";
  }
  async prepare(request: LiveDictationRequest, pause = () => new Promise<void>(resolve=>setTimeout(resolve,80))): Promise<LiveDictationResult> {
    // La ruta de la ficha puede estar montada antes del componente del dictado.
    // Conservar el mismo relato en memoria y llamar al motor una sola vez.
    if (request.mobileHandsFree || request.waitForReviewer) {
      for (let attempt=0; attempt<75 && this.handler?.patientId !== request.patientId; attempt++) {
        if (!request.isCurrent() || this.busy || this.handler?.isOpen()) break;
        await pause();
      }
    }
    const handler = this.handler;
    if (!request.isCurrent()) return blocked("La sesión o ficha cambió; no se inició el dictado.");
    if (!handler || handler.patientId !== request.patientId) return blocked("El revisor de esa ficha aún no está disponible. Abre la ficha correcta y vuelve a pedirlo. No se procesó ni guardó nada.");
    const pending = this.holdPending(request.mobileBackground === true);
    if (pending) return {shown:false, ...pendingReviewBlock(pending)};
    if (this.busy || handler.isOpen()) return blocked("Hay una revisión clínica abierta. Termínala o ciérrala antes de preparar otra; no se volvió a procesar.");
    this.busy = true;
    try {
      let submitted = false;
      const isCurrent = () => this.handler===handler && request.isCurrent();
      const scoped = {...request,isCurrent,onAccepted:()=>{
        if (submitted || !isCurrent()) return;
        submitted = true;
        request.onAccepted?.();
      }};
      const result = await handler.prepare(scoped);
      if (this.handler !== handler || !request.isCurrent()) return blocked("La ficha o la sesión cambió durante el dictado. No confirmes que se mostró ni repitas automáticamente; comprueba la ficha.");
      if (result.motorFailed && (!submitted || !confirmedDictationFailure(result))) {
        return blocked("No se verificó el resultado de la corrección. Consulta la revisión antes de reintentar.");
      }
      return result;
    } finally { this.busy = false; }
  }
}
export const liveDictationBridge = new LiveDictationBridge();
