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
  if (value.saved === false || value.done === false || value.filled === false || value.emailed === false) return "failed";
  if (value.verified === true && (value.saved === true || value.deleted === true || value.updated === true || value.emitted === true)) return "verified_success";
  // El éxito declarado por una herramienta no equivale a una relectura independiente.
  if (value.saved === true || value.updated === true || value.deleted === true || value.emailed === true || value.emitted === true) return "reported_success";
  if (value.shown === true || value.pressed === true || value.found === true || value.done === true) return "observed";
  return "unknown";
}

/** Una cola por panel, incluso entre sesiones. Nunca ejecuta trabajo que quedó en cola para una sesión cerrada.
 * El trabajo ya enviado al servidor NO se considera cancelado; no se vuelve a ejecutar automáticamente.
 */
export class LiveOrchestrator {
  private tail: Promise<void> = Promise.resolve();
  private epoch = 0;
  private mutation: Promise<void> | null = null;
  beginSession(): number { this.tail = Promise.resolve(); return ++this.epoch; }
  endSession(): void { ++this.epoch; }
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
