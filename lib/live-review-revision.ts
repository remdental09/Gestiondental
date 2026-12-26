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
  found: boolean; ready: boolean; inProgress?: boolean; reviewId: string; revision?: string; patientName?: string; clinicalDate?: string; transcript?: string;
  title?: string; body?: string; changes?: unknown; warnings?: string[]; noteOnly?: boolean; blockedReasons?: string[]; message: string;
  /** «Sumar a esta sesión»: fecha/hora de la atención guardada a la que se suma lo dictado. */
  addsToSession?: string;
};
export type VoiceSaveRequest = {onMarks?:(count:number,checked:number|null)=>void;patientId:number;reviewId:string;revision:string;isCurrent:()=>boolean;canCommit?:()=>boolean;/** Espera breve: voz nueva cuyas palabras aún no llegan puede ser un «no». */settle?:()=>Promise<void>};
export function chartReviewState(chart: {teeth?:unknown;surfaces?:unknown;crowns?:unknown;extras?:unknown;missingReason?:unknown} | undefined): string {
  return stableReviewValue([chart?.teeth ?? {},chart?.surfaces ?? {},chart?.crowns ?? {},chart?.extras ?? {},chart?.missingReason ?? {}]);
}
