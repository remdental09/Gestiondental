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
export type StopCallState = "queued" | "running" | "done" | "pending" | "failed" | "notRun";
export type ResponseOrigin = {pause:number; paused:boolean; input:symbol};
type Entry = { name: string; state: StopCallState; origin?:ResponseOrigin };

export type StopReport = {
  /** Funciones que terminaron bien antes de detenerse. */
  completed: string[];
  /** Funciones que quedaron esperando un «sí», un dato o como propuesta/parcial: NO están hechas. */
  pending: string[];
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
/** Fases de lib/live-orchestrator.ts que sí cuentan como hechas. */
const DONE_PHASES = new Set(["verified_success", "reported_success", "observed"]);
/** Quedaron a medio camino: esperan un «sí» o un dato, o son propuesta o resultado parcial. */
const PENDING_PHASES = new Set(["awaiting_confirmation", "awaiting_input", "proposal", "partial"]);
/** Solo miran la pantalla (no la mueven ni cambian nada): siguen permitidas tras «detente» para ver qué quedó. */
const SCREEN_READS = new Set(["get_screen_state", "look_at_screen", "list_buttons"]);

/** Pasos internos de Niza: no son acciones que se le informen al profesional («Falló: select_engine» cuando sí había cargado). */
const INTERNAL = new Set(["stop_ui_actions", "select_engine"]);

export type StopSource = import("./niza-operation-voice.ts").StopSource;

export class LiveStopLedger {
  private source: StopSource = "stop_tool";
  get stopSource(): StopSource { return this.halted ? this.source : "stop_queue"; }

  private halted = false;
  private generation=0;
  private blockedMoves=0;
  private resumedInput?:symbol;
  responseOrigin(input:symbol):ResponseOrigin{
    return {pause:this.generation,paused:this.halted,input};
  }
  private superseded(origin?:ResponseOrigin){
    return !!origin && (origin.pause!==this.generation ||
      origin.paused && !this.halted && origin.input!==this.resumedInput);
  }
  private resumedAt=Number.NEGATIVE_INFINITY;
  get pauseId(){return this.generation;}
  uninterrupted(id:number){return !this.halted&&id===this.generation;}
  /** Un clic o una tecla del profesional la pausó; nadie le dijo «detente» ni pulsó «Detener». */
  get takeover(){return this.halted&&(this.source==="stop_pointer"||this.source==="stop_key"||this.source==="stop_wheel");}
  get modelPause(){return this.halted&&this.source==="stop_tool";}
  // Una respuesta antigua jamás debe volver a detener una orden posterior.
  acceptsToolStop(started:number|undefined){return started===undefined||started>=this.resumedAt;}
  blocksScreen(name:string){
    return this.halted&&name!=="stop_ui_actions"&&!SCREEN_READS.has(name);
  }
  recoveryHint(){
    if(!this.halted||++this.blockedMoves!==1)return "";
    return " Si aún necesitas aclaración, pregunta una vez si quiere continuar. Un «sí» solo no basta: pídele «continúa» o la orden completa. No repitas lo cancelado.";
  }
  private entries = new Map<string, Entry>();
  /** Llamadas que ya no deben correr nunca: esperaban en cola al oírse «detente» o llegaron durante la pausa. */
  private cancelled = new Set<string>();

  /** Se oyó «detente»: lo que estaba en cola ya no corre y nada que escriba corre hasta la próxima orden. */
  stop(source: StopSource = "stop_tool"): StopReport {
    if (!this.halted) {this.source=source;this.blockedMoves=0;}
    // «Detente» o el botón mandan sobre un clic anterior: para retomar vuelve a hacer falta una instrucción clara.
    else if((this.modelPause||this.takeover)&&source!=="stop_tool")this.source=source;
    this.generation++;
    for (const [id, entry] of this.entries) if (entry.state === "queued") { entry.state = "notRun"; this.cancelled.add(id); }
    this.halted = true;
    return this.report();
  }

  /** Una orden nueva (que no es «detente») reanuda; el registro empieza de cero, salvo lo que sigue en cola sin poder correr. */
  newOrder(now=performance.now(),input?:symbol): void {
    if(this.halted){this.resumedAt=now;this.resumedInput=input;}
    this.halted = false;
    for (const [id, entry] of this.entries) if (entry.state !== "running" && !this.cancelled.has(id)) this.entries.delete(id);
  }

  get stopped(): boolean { return this.halted; }

  /** Anota una llamada al entrar a la cola (antes de esperar su turno). */
  queued(id: string, name: string, origin?:ResponseOrigin): void {
    this.entries.set(id, { name, state: "queued", origin });
    if (name !== "stop_ui_actions" && this.superseded(origin)) {
      this.entries.get(id)!.state="notRun";
      this.cancelled.add(id);
    } else if (this.halted && name !== "stop_ui_actions") this.cancelled.add(id);
    while (this.entries.size > MAX_ENTRIES) this.entries.delete(this.entries.keys().next().value as string);
    // MAX_ENTRIES limita el informe, nunca las cancelaciones que esperan su turno.
    // skipped y started liberan los identificadores al resolver la llamada.
  }

  /**
   * ¿Esta llamada no debe ejecutarse? Lo que esperaba en cola al oírse «detente», o lo que el modelo pidió durante la
   * pausa, nunca corre (aunque luego llegue otra orden), salvo lecturas; mientras siga detenida tampoco corre nada nuevo.
   */
  blocks(id: string, kind: "read" | "navigate" | "write" | "clinical", name: string): boolean {
    if (name === "stop_ui_actions" || kind === "read" || SCREEN_READS.has(name)) return false;
    return this.cancelled.has(id) || this.halted;
  }

  /** Llegó durante la pausa, pero pertenece a la orden nueva que la levantó: vuelve a poder correr. */
  release(id: string, pauseId=this.generation): void { if(pauseId!==this.generation)return; const entry = this.entries.get(id); if (!this.halted && entry?.state === "queued" && !this.superseded(entry.origin)) this.cancelled.delete(id); }

  started(id: string): void { this.cancelled.delete(id); const entry = this.entries.get(id); if (entry) entry.state = "running"; }
  skipped(id: string): void { this.cancelled.delete(id); const entry = this.entries.get(id); if (entry) entry.state = "notRun"; }
  /** phase = operationPhase() del resultado; sin fase reconocible cuenta como fallida (nunca como hecha). */
  finished(id: string, phase: string | undefined): void {
    const entry = this.entries.get(id);
    if (entry && entry.state === "running") entry.state = phase && DONE_PHASES.has(phase) ? "done" : phase && PENDING_PHASES.has(phase) ? "pending" : "failed";
  }

  report(): StopReport {
    const out: StopReport = { completed: [], pending: [], failed: [], running: [], notRun: [] };
    for (const entry of this.entries.values()) {
      if (INTERNAL.has(entry.name)) continue;
      if (entry.state === "done") out.completed.push(entry.name);
      else if (entry.state === "pending") out.pending.push(entry.name);
      else if (entry.state === "failed") out.failed.push(entry.name);
      else if (entry.state === "running") out.running.push(entry.name);
      else if (entry.state === "notRun") out.notRun.push(entry.name);
    }
    return out;
  }
}

/** Resultado de stop_ui_actions: el estado real para que Niza lo diga en una frase. */
export function stopOutcome(report: StopReport, scrollStopped: boolean, unconfirmed=false): Record<string, unknown> {
  const parts = [scrollStopped ? "Detuve el desplazamiento." : "Me detuve."];
  if (report.notRun.length) parts.push("Quedó sin hacer: " + report.notRun.join(", ") + ".");
  if (report.running.length) parts.push("Estaba en curso y puede haberse completado: " + report.running.join(", ") + "; compruébalo leyendo antes de decir si quedó hecho.");
  if (report.completed.length) parts.push("Ya había terminado: " + report.completed.join(", ") + ".");
  if (report.pending.length) parts.push("Quedó preparado pero NO hecho (esperaba un «sí» o un dato): " + report.pending.join(", ") + ".");
  if (report.failed.length) parts.push("Falló o quedó sin verificar: " + report.failed.join(", ") + ".");
  parts.push(STOP_PRESERVED, "No hagas nada más hasta que dé una orden nueva; dile en una frase qué quedó hecho y qué no.");
  if(unconfirmed) parts.push("La pausa vino de una herramienta sin orden de detención corroborada. No atribuyas la pausa al profesional. Si quiere seguir, basta «continúa» o una instrucción nueva.");
  return { done: true, stopped: true, ...report, message: parts.join(" ") };
}

/** Lo mismo para la pantalla: sin nombres de funciones ni instrucciones para Niza (captura de Luis, 21-dic-2026). */
export function stopNoticeForScreen(report: StopReport): string {
  return "Me detuve." + (report.notRun.length ? " Lo que faltaba no se hizo." : "") +
    (report.running.length ? " Algo ya estaba en curso: revisa si quedó hecho." : "") + " Lo preparado quedó tal cual.";
}
