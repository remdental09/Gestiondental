import type {ReviewGateReason} from "./niza-review-gates.ts";
/** Identidad de la propuesta exacta en memoria, sin persistir ni transmitir la huella clínica. */
export function stableReviewValue(value: unknown): string {
  const stable = (v: unknown): unknown => Array.isArray(v) ? v.map(stable) :
    v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,stable(x)])) : v;
  return JSON.stringify(stable(value));
}
export class ReviewRevision {
  private fingerprint = "";
  private token = "";
  issue(snapshot: unknown): string {
    const fingerprint = stableReviewValue(snapshot);
    if (!this.token || fingerprint !== this.fingerprint) {
      this.fingerprint = fingerprint;
      this.token = crypto.randomUUID();
    }
    return this.token;
  }
  matches(snapshot: unknown, token: string): boolean { return !!token && this.issue(snapshot) === token; }
  clear(): void { this.fingerprint=""; this.token=""; }
}
export type VoiceReviewPlan = {
  literalFallback?:boolean;
  found: boolean; ready: boolean; inProgress?: boolean; reviewId: string; revision?: string; patientName?: string; clinicalDate?: string; /** Hora dictada de la atención; va dentro del texto. */ clinicalTime?: string; transcript?: string;
  title?: string; body?: string; changes?: unknown; warnings?: string[]; noteOnly?: boolean; blockedReasons?: string[]; message: string;
  /** «Sumar a esta sesión»: fecha/hora de la atención guardada a la que se suma lo dictado. */
  addsToSession?: string;
  /** Hay piezas dictadas: se pregunta por ellas después de guardar el texto. */
  chartNext?: boolean;
};
export type VoiceChartRequest = {patientId:number;evolutionId:number;isCurrent:()=>boolean;canCommit:()=>boolean};
export type VoiceSaveRequest = {
  audit?:(stage:ReviewGateReason|"review_pre_read"|"review_commit_check"|"review_read_retry",code:"blocked"|"ok",ms?:number)=>void;
  commitProblem?:()=>ReviewGateReason;
  onMarks?:(count:number,checked:number|null)=>void;patientId:number;reviewId:string;revision:string;isCurrent:()=>boolean;canCommit?:()=>boolean;
  /** Espera breve: voz nueva cuyas palabras aún no llegan puede ser un «no». */
  settle?:()=>Promise<void>};
export function chartReviewState(chart: {teeth?:unknown;surfaces?:unknown;crowns?:unknown;extras?:unknown;missingReason?:unknown} | undefined): string {
  return stableReviewValue([chart?.teeth ?? {},chart?.surfaces ?? {},chart?.crowns ?? {},chart?.extras ?? {},chart?.missingReason ?? {}]);
}

export function reviewBlock(request:VoiceSaveRequest,reason:ReviewGateReason,message:string){
  request.audit?.(reason,"blocked");
  return {saved:false,blocked:true,reason,message};
}
export function checkReviewRequest(request:VoiceSaveRequest,plan:VoiceReviewPlan,patientId:number):ReviewGateReason|undefined{
  if(request.patientId!==patientId)return "review_patient_mismatch";
  if(!request.isCurrent())return "review_reader_session";
  if(plan.reviewId!==request.reviewId)return "review_id_mismatch";
  if(!plan.ready)return "review_reader_unready";
  if(plan.revision!==request.revision)return "review_revision_mismatch";
}
type Snapshot={patients:{id:number;history:string;allergies:string}[];toothStatuses:Record<number,Parameters<typeof chartReviewState>[0]>};
export function checkReread(request:VoiceSaveRequest,plan:VoiceReviewPlan,patientId:number,fresh:Snapshot,before:string,history:string,allergies:string):ReviewGateReason|undefined{
  const invalid=checkReviewRequest(request,plan,patientId);
  if(invalid)return invalid;
  const row=fresh.patients.find(p=>p.id===patientId);
  if(!row)return "review_read_patient";
  if(chartReviewState(fresh.toothStatuses[patientId])!==before)return "review_read_chart";
  if(row.history!==history)return "review_read_history";
  if(row.allergies!==allergies)return "review_read_allergies";
  if(request.canCommit?.()===false)return request.commitProblem?.()??"review_commit_turn";
}

// Solo una segunda lectura ante transporte interrumpido. Nunca reintentar la escritura.
export async function readReviewSnapshot<T>(read:()=>Promise<T>,valid:()=>boolean,audit?:VoiceSaveRequest["audit"]){
  try{return await read();}
  catch(error){
    if(!(error instanceof TypeError)||!valid())throw error;
    audit?.("review_read_retry","ok");
    return read();
  }
}
