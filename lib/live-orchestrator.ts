/** Núcleo determinista de Niza. No almacena argumentos, resultados clínicos ni datos de pacientes. */
export type OperationPhase = "awaiting_input" | "awaiting_confirmation" | "proposal" | "partial" | "failed" | "verified_success" | "reported_success" | "observed" | "unknown";
export function operationPhase(value: Record<string, unknown>): OperationPhase {
  // cancelled=true es «el profesional desistió»; una cita anulada y guardada (saved=true) sigue el camino normal.
  if (value.cancelled === true && value.saved !== true) return "observed";
  // Devuelta sin ejecutar para decidirla con más razonamiento (lib/live-adaptive-reasoning.ts): no es fallo ni pide datos.
  if (value.retryWithHigherReasoning === true) return "observed";
  if (value.needsVoiceConfirmation === true || value.needsConfirmation === true) return "awaiting_confirmation";
  if (value.displayNotRequested === true) return "awaiting_input";
  if (typeof value.error === "string" || value.verificationFailed === true || value.prepared === false || value.shown === false && value.prepared !== true || value.pressed === false || value.updated === false || Array.isArray(value.problems) && value.problems.length > 0) return "failed";
  if (value.saved === true && value.verified === true && value.sent === false && value.mailReview &&
      typeof value.mailReview === "object" && "needsVoiceConfirmation" in value.mailReview &&
      value.mailReview.needsVoiceConfirmation === true && !value.blocked && !value.partial && !value.uncertain &&
      value.ok !== false && value.loaded !== false) return "awaiting_confirmation";
  if (value.inProgress === true || typeof value.nextQuestion === "string" || value.askTarget) return "awaiting_input";
  if (value.uncertain === true) return "unknown";
  if (value.blocked === true || value.ok === false || value.loaded === false) return "failed";
  if (value.prepared === true || value.draftPending === true || value.ready === true) return "proposal";
  if (value.partial === true || (typeof value.applied === "number" && value.applied > 0 && value.saved === false) || (value.emitted === true && value.emailed === false)) return "partial";
  // Recuperación visual es de lectura: saved=false es intencional y no prueba fallo.
  if (value.retrieved === true) return value.analyzed === false && value.scope === "photo_quality_only" ? "unknown" : "observed";
  if (value.retrieved === false) return "failed";
  if (value.sent === true) return "reported_success";
  if (value.previouslyVerified === true) return "observed";
  if (value.sent === false) return "failed";
  if (value.ok === true && value.shown === true && value.visualVerified === true && value.draftId && value.saved === false &&
      value.done !== false && value.filled !== false && value.emailed !== false) return "observed";
  if (value.saved === false || value.done === false || value.filled === false || value.emailed === false) return "failed";
  if (value.verified === true && (value.saved === true || value.deleted === true || value.updated === true || value.emitted === true)) return "verified_success";
  // El éxito declarado por una herramienta no equivale a una relectura independiente.
  if (value.saved === true || value.updated === true || value.deleted === true || value.emailed === true || value.emitted === true) return "reported_success";
  if (value.shown === true || value.pressed === true || value.found === true || value.done === true) return "observed";
  return "unknown";
}

type Step = { scope:number; tool:string; at:number; phase:OperationPhase|"running" };
const continuityMs = 15 * 60_000;

/** Marcador transitorio por sesión. Nunca conserva argumentos, texto, selectores, permisos
 * ni una función ejecutable. El formulario y la revisión siguen en su motor original. */
export class InterruptedTask {
  private latest?: Step;
  private held?: Step;
  private resumed?: { turn:number; step:Step };
  private observing = -1;
  clear() { this.latest=undefined; this.held=undefined; this.resumed=undefined; this.observing=-1; }
  observeOnly(turn:number) { this.observing=turn; }
  start(scope:number, tool:string, kind:string, now=Date.now()) {
    if (kind==="observation" || ["stop_ui_actions","select_engine","get_screen_state","look_at_screen","find_ui_element","list_buttons"].includes(tool)) return;
    const step:Step={scope,tool,at:now,phase:"running"};
    this.latest=step;
    // Un recibo tardío actualiza únicamente la llamada que lo originó.
    return (output:string)=>{
      try {
        const v=JSON.parse(output);
        step.phase=v.uncertain||v.verificationFailed||v.visualVerified===false||v.verified===false?"unknown":operationPhase(v);
      } catch { step.phase="unknown"; }
    };
  }
  interrupt(scope:number, onlyRunning=false, now=Date.now()) {
    const step=this.latest;
    if (!step || scope!==step.scope || now<step.at || now-step.at>continuityMs) return;
    if (onlyRunning && (step.phase!=="running" || this.held)) return;
    this.held=step;
  }
  resume(scope:number, turn:number, now=Date.now()) {
    // Repetir «continúa» en el turno siguiente no vuelve a habilitar efectos.
    const step=this.held??(this.resumed&&this.resumed.turn+1===turn?this.resumed.step:undefined);
    if (!step || step.scope!==scope || now<step.at || now-step.at>continuityMs) {
      this.held=undefined;
      return;
    }
    this.resumed={turn,step};
    this.held=undefined;
    return this.hint(scope,turn);
  }
  hint(scope:number, turn:number) {
    const resume=this.resumed;
    if (!resume || resume.turn!==turn || resume.step.scope!==scope) return;
    const {tool,phase}=resume.step;
    return {tool,phase, instruction: phase==="verified_success"
      ? "Paso verificado. No lo repitas. Continúa solo con lo pendiente."
      : "Retoma desde el estado actual. Relee lo pendiente antes de actuar. No repitas acciones ni reutilices confirmaciones."};
  }
  guard(scope:number, turn:number, kind:string, tool:string) {
    if (tool==="stop_ui_actions") return;
    if (this.observing===turn) return {blocked:true,executed:false,
      message:"Orden local de demostración. No operes sobre la ficha."};
    if (this.resumed?.turn!==turn || kind==="read" || kind==="observation" && tool==="select_engine") return;
    const resume=this.hint(scope,turn);
    if (!resume || kind!=="navigation" || !["scroll_screen","scroll_to_element","show_budget_draft","open_section","zoom_screen","show_app"].includes(tool))
      return {blocked:true,executed:false,resume,message:resume
        ? "Retomar conserva lo preparado. Comprueba el estado y solicita solo la instrucción que falte antes de modificarlo."
        : "Cambió el contexto. Revisa la ficha actual antes de retomar."};
  }
}

/** Una cola por panel, incluso entre sesiones. Nunca ejecuta trabajo que quedó en cola para una sesión cerrada.
 * El trabajo ya enviado al servidor NO se considera cancelado; no se vuelve a ejecutar automáticamente.
 */
export class LiveOrchestrator {
  readonly continuity = new InterruptedTask();
  private tail: Promise<void> = Promise.resolve();
  private epoch = 0;
  private mutation: Promise<void> | null = null;
  beginSession(): number { this.continuity.clear(); this.tail = Promise.resolve(); return ++this.epoch; }
  endSession(): void { this.continuity.clear(); ++this.epoch; }
  isCurrent(epoch: number): boolean { return epoch === this.epoch; }
  enqueue(epoch: number, active: () => boolean, run: () => Promise<void>, readOnly = false): Promise<void> {
    const next = this.tail.then(async () => {
      if (!this.isCurrent(epoch) || !active()) return;
      if (readOnly) { await run(); return; }
      const previous = this.mutation;
      if (previous) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try { await Promise.race([previous, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Escritura anterior incierta")), 8000); })]); }
        finally { if (timer !== undefined) clearTimeout(timer); }
      }
      if (!this.isCurrent(epoch) || !active()) return;
      const work = run();
      const barrier = work.catch(() => undefined);
      this.mutation = barrier;
      try { await work; } finally { if (this.mutation === barrier) this.mutation = null; }
    });
    this.tail = next.catch(() => undefined);
    return next;
  }
}
