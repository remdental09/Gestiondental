/**
 * Control humano: «detente», «pausa», «yo lo hago» (20-dic-2026, pedido de Luis).
 *
 * stop_ui_actions (PR 1093) ya frenaba el desplazamiento y pausaba las acciones de pantalla. Faltaba lo demás:
 * - las acciones que ya estaban en la cola de Niza (guardar, agendar, enviar…) seguían corriendo después de la orden,
 * - nada le decía a Niza qué alcanzó a terminar, qué estaba en curso y qué quedó sin hacer.
 *
 * Este registro lleva la cuenta de las llamadas de la orden en curso. Con «detente», toda llamada que esperaba en la
 * cola ya no se ejecuta, aunque luego llegue otra orden, y ninguna acción nueva que escriba o mueva la pantalla corre
 * hasta que el profesional dé una orden nueva. Las lecturas siguen permitidas. Lo que ya llegó al
 * servidor no se deshace: se informa como «en curso» para comprobarlo leyendo. Lo preparado (borradores, formularios
 * con datos) no se toca. No guarda argumentos ni datos de pacientes, solo nombres de funciones.
 */
export type StopCallState = "queued" | "running" | "done" | "failed" | "notRun";
type Entry = { name: string; state: StopCallState };

export type StopReport = {
  /** Funciones que terminaron bien antes de detenerse. */
  completed: string[];
  /** Funciones que terminaron con error o sin verificar. */
  failed: string[];
  /** Funciones que ya estaban corriendo: pueden haber llegado al servidor; hay que comprobarlas leyendo. */
  running: string[];
  /** Funciones que estaban en cola y no se van a ejecutar. */
  notRun: string[];
};

export const STOP_PRESERVED = "Lo preparado (borradores, formularios con datos, la ficha abierta) quedó tal cual: no lo guardes, cierres ni descartes.";

export const STOPPED_CALL_MESSAGE = "No lo hice: el profesional pidió detenerse. No la repitas hasta que dé una orden nueva. " + STOP_PRESERVED;

const MAX_ENTRIES = 40;

export class LiveStopLedger {
  private halted = false;
  private entries = new Map<string, Entry>();
  /** Llamadas que ya no deben correr nunca: esperaban en cola al oírse «detente» o llegaron durante la pausa. */
  private cancelled = new Set<string>();

  /** Se oyó «detente»: lo que estaba en cola ya no corre y nada que escriba corre hasta la próxima orden. */
  stop(): StopReport {
    for (const [id, entry] of this.entries) if (entry.state === "queued") { entry.state = "notRun"; this.cancelled.add(id); }
    this.halted = true;
    return this.report();
  }

  /** Una orden nueva (que no es «detente») reanuda; el registro empieza de cero, salvo lo que sigue en cola sin poder correr. */
  newOrder(): void {
    this.halted = false;
    for (const [id, entry] of this.entries) if (entry.state !== "running" && !this.cancelled.has(id)) this.entries.delete(id);
  }

  get stopped(): boolean { return this.halted; }

  /** Anota una llamada al entrar a la cola (antes de esperar su turno). */
  queued(id: string, name: string): void {
    this.entries.set(id, { name, state: "queued" });
    if (this.halted && name !== "stop_ui_actions") this.cancelled.add(id);
    while (this.entries.size > MAX_ENTRIES) this.entries.delete(this.entries.keys().next().value as string);
    while (this.cancelled.size > MAX_ENTRIES) this.cancelled.delete(this.cancelled.values().next().value as string);
  }

  /**
   * ¿Esta llamada no debe ejecutarse? Lo que esperaba en cola al oírse «detente», o lo que el modelo pidió durante la
   * pausa, nunca corre (aunque luego llegue otra orden), salvo lecturas; mientras siga detenida tampoco corre nada nuevo.
   */
  blocks(id: string, kind: "read" | "navigate" | "write" | "clinical", name: string): boolean {
    if (name === "stop_ui_actions" || kind === "read") return false;
    return this.cancelled.has(id) || this.halted;
  }

  started(id: string): void { this.cancelled.delete(id); const entry = this.entries.get(id); if (entry) entry.state = "running"; }
  skipped(id: string): void { this.cancelled.delete(id); const entry = this.entries.get(id); if (entry) entry.state = "notRun"; }
  finished(id: string, failed: boolean): void { const entry = this.entries.get(id); if (entry && entry.state === "running") entry.state = failed ? "failed" : "done"; }

  report(): StopReport {
    const out: StopReport = { completed: [], failed: [], running: [], notRun: [] };
    for (const entry of this.entries.values()) {
      if (entry.name === "stop_ui_actions") continue;
      if (entry.state === "done") out.completed.push(entry.name);
      else if (entry.state === "failed") out.failed.push(entry.name);
      else if (entry.state === "running") out.running.push(entry.name);
      else if (entry.state === "notRun") out.notRun.push(entry.name);
    }
    return out;
  }
}

/** Resultado de stop_ui_actions: el estado real para que Niza lo diga en una frase. */
export function stopOutcome(report: StopReport, scrollStopped: boolean): Record<string, unknown> {
  const parts = [scrollStopped ? "Detuve el desplazamiento." : "Me detuve."];
  if (report.notRun.length) parts.push("Quedó sin hacer: " + report.notRun.join(", ") + ".");
  if (report.running.length) parts.push("Estaba en curso y puede haberse completado: " + report.running.join(", ") + "; compruébalo leyendo antes de decir si quedó hecho.");
  if (report.completed.length) parts.push("Ya había terminado: " + report.completed.join(", ") + ".");
  if (report.failed.length) parts.push("Falló o quedó sin verificar: " + report.failed.join(", ") + ".");
  parts.push(STOP_PRESERVED, "No hagas nada más hasta que dé una orden nueva; dile en una frase qué quedó hecho y qué no.");
  return { done: true, stopped: true, ...report, message: parts.join(" ") };
}
