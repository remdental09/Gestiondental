import {areaForTool,belongsToArea,clinicalAreas,type ClinicalArea} from "./niza-clinical-areas.ts";
import type {EngineIssue,LoadSample} from "./niza-engine-health.ts";
import { sharedReads } from "./niza-background.ts";
import { liveCommandId, liveCommandMatches } from "./live-startup.ts";

/** Los motores de Niza (mejora 1, 12-dic-2026; diagrama «Orquestador SpeakDent» de Luis).
 * En vez de entregar ~85 funciones juntas al modelo de delegación, Niza trabaja con un motor a la vez:
 * - directo: navegar, buscar y operar la pantalla (siempre cargado; es el núcleo de los otros dos),
 * - clínico: evoluciones, odontograma, periodontograma, imágenes, anamnesis, recetas, certificados y farmacología,
 * - gestión: agenda y citas, caja e informes, recordatorios, ingreso y contacto de pacientes,
 * - presupuestos: borradores, guardado, PDF y envío de presupuestos, protocolos, pagos y abonos del paciente.
 * El orquestador es la función select_engine: el modelo la llama y el panel carga las funciones de ese
 * motor con session.update; solo cuenta como cargado cuando OpenAI lo confirma. Una función que no está
 * en ninguna lista va en todos los motores (nunca se pierde una capacidad por olvido).
 * No cambia permisos, confirmaciones ni lo que hace cada función.
 */
export type NizaEngine = "directo" | "clinico" | "gestion" | "presupuestos";
export const NIZA_ENGINES: readonly NizaEngine[] = ["directo", "clinico", "gestion", "presupuestos"];
export const SELECT_ENGINE = "select_engine";
/**
 * Espera a que OpenAI confirme la carga de un motor. 2 s era corto para el teléfono con datos móviles (en el auto, tras una llamada):
 * una confirmación lenta se contaba como falla, se pedían todas las funciones y, si tampoco se confirmaban, Niza decía que la agenda
 * (motor «gestion») no se había cargado (15-dic-2026).
 */
export const ENGINE_CONFIRM_MS = 6000;

const DIRECT = ["manage_clinic_operations", "list_clinical_documents", "manage_clinical_document", "list_consent_templates", "fill_clinical_document", "make_budget", "open_budget_draft", "coordinate_clinical_visit", "complete_budget_treatment", "list_patient_budgets", SELECT_ENGINE, "rename_patient", "fill_new_patient_form", "consult_patient_sequence", "track_patient_tasks", "resolve_clinical_context", "find_patient", "get_patient_record", "open_patient_record", "open_section", "open_received_file", "open_agenda_date", "shift_agenda", "agenda_confirmations", "get_screen_state", "look_at_screen", "close_window", "list_buttons", "press_button", "complete_task", "fill_form", "fill_field", "select_option", "scroll_screen", "zoom_screen", "voice_volume", "adjust_image", "click", "type_text", "press_key", "choose_option", "consult_speakdent_manual", "list_team", "show_app", "show_microphone", "find_ui_element", "scroll_to_element", "stop_ui_actions"];
const CLINICAL = ["upload_patient_image", "manage_patient_image", "manage_clinical_document", "manage_implant_record", "manage_periodontal_reading", "consult_specialty_record", "manage_specialty_record", "list_budget_treatments", "list_patient_evolutions", "get_evolution", "find_evolutions_by_date", "get_dental_chart", "list_patient_images", "list_received_imaging", "list_received_medical", "append_clinical_evolution", "set_tooth_status", "set_tooth_surface", "mark_teeth", "save_periodontal_exam", "structure_clinical_evolution", "get_clinical_review_plan", "save_clinical_review", "get_clinical_review_status", "amend_clinical_review", "get_evolution_guide", "get_current_evolution_draft", "save_reviewed_evolution", "revise_current_draft", "revise_existing_evolution", "remove_existing_evolution", "review_patient_image", "consult_clinical_catalog", "consult_dental_knowledge", "structure_patient_anamnesis", "structure_document_dictation", "fill_clinical_document", "consult_vademecum", "consult_reviewed_regimen", "assess_reviewed_regimen"];
const MANAGEMENT = ["manage_patient_finance", "send_appointment_email", "prepare_appointment_whatsapp", "get_cash_status", "get_finance_report", "list_call_lists", "list_agenda", "agenda_confirmations", "list_app_appointments", "get_appointment_availability", "search_agenda_availability", "list_agenda_blocks", "preview_agenda_block", "create_agenda_block", "remove_agenda_block", "set_agenda_block_reason", "create_appointment", "move_app_appointment", "cancel_app_appointment", "cancel_agenda_event", "move_agenda_event", "set_appointment_status", "list_patient_payments", "list_patient_budgets", "open_budget_draft", "list_budget_protocols", "search_budget_tariffs", "create_reminder", "list_reminders", "update_reminder", "delete_reminder", "fill_new_patient_form", "update_patient_contact"];
/** Presupuestos y pagos del paciente (26-dic-2026): iban en «gestion», que creció hasta que OpenAI dejó de confirmar su carga. */
const BUDGETS = ["manage_patient_finance", "list_patient_payments", "list_budget_treatments", "prepare_budget_payment", "register_budget_payment", "open_payment_receipt_scanner", "list_patient_budgets", "open_budget_draft", "show_budget_draft", "discard_budget_draft", "get_budget_draft", "edit_budget_draft", "save_budget_draft", "list_budget_drafts", "resume_budget_draft", "validate_budget_draft", "get_budget_operation_status", "list_budget_protocols", "apply_budget_protocol", "search_budget_tariffs", "preview_budget_pdf", "print_budget", "output_budget_pdf", "close_budget_preview", "prepare_budget_email", "send_budget_email", "fill_new_patient_form", "update_patient_contact"];

const HOMES = new Map<string, Set<NizaEngine>>();
for (const [engine, names] of [["directo", DIRECT], ["clinico", CLINICAL], ["gestion", MANAGEMENT], ["presupuestos", BUDGETS]] as const) {
  for (const name of names) HOMES.set(name, new Set([...(HOMES.get(name) ?? []), engine]));
}

/** Motores donde vive una función; vacío = no está clasificada (va en todos). */
export const engineHomes = (name: string): NizaEngine[] => [...(HOMES.get(name) ?? [])];

/** ¿Esta función queda cargada con ese motor? El directo es el núcleo de todos. */
export function inEngine(name: string, engine: NizaEngine): boolean {
  const homes = HOMES.get(name);
  return name==="search_budget_tariffs" || name==="list_budget_protocols" || !homes || homes.has("directo") || homes.has(engine);
}

type Named = { name: string };
export function engineTools<T extends Named>(all: readonly T[], engine: NizaEngine, area?:ClinicalArea): T[] {
  return all.filter(tool => inEngine(tool.name, engine) && (engine!=="clinico" || inEngine(tool.name,"directo") || belongsToArea(tool.name,area)));
}

export const isEngine = (value: unknown): value is NizaEngine => typeof value === "string" && (NIZA_ENGINES as readonly string[]).includes(value);

export const selectEngineFunction = {
  type: "function" as const, name: SELECT_ENGINE, strict: false,
  description: "Orquestador de SpeakDent: carga las funciones de un motor. directo (cargado al empezar): navegar, buscar pacientes, abrir fichas y secciones, operar la pantalla. clinico: evoluciones, odontograma, periodontograma, imágenes y exámenes, anamnesis, recetas, certificados y documentos clínicos, farmacología y catálogos clínicos. gestion: agenda y citas, horas libres, caja e informes, recordatorios, nuevo ingreso y datos de contacto. presupuestos: abrir, editar, guardar, imprimir y enviar presupuestos, protocolos, pagos y abonos del paciente. Llámalo antes de usar funciones de otro motor; espera loaded=true. Si la orden nombra a un paciente, pásalo en patient (nombre, apellido o RUT tal como lo dijo): se busca al mismo tiempo y patientSearch trae lo mismo que find_patient, así no llamas find_patient aparte. No cambia nada en la ficha.",
  parameters: { type: "object", properties: { engine: { type: "string", enum: [...NIZA_ENGINES] }, area:{type:"string",enum:[...clinicalAreas,"completo"],description:"Solo clinico. Elige el área de trabajo. Para varias áreas o si falta una función pide completo."}, patient: { type: "string", description: "Opcional: paciente nombrado en la orden, tal como lo dijo. Se busca junto con la carga del motor (resultado en patientSearch)." } }, required: ["engine"], additionalProperties: false },
};

export const NIZA_ENGINE_INSTRUCTION = "Trabajas con cuatro motores de SpeakDent y tienes cargado uno a la vez. Empiezas en el motor directo (navegar, buscar pacientes, abrir fichas, operar la pantalla). Para nuevo ingreso usa directamente fill_new_patient_form: está disponible en todos los motores, no llames select_engine ni find_patient de rutina; la función comprueba duplicados. Usa las consultas ya disponibles sin cambiar de motor. Para cambios de agenda, citas, recordatorios o datos de contacto llama select_engine con gestion. Para presupuestos (salvo armarlos con make_budget, disponible en todos los motores), pagos y abonos llama select_engine con presupuestos. Antes de evoluciones, odontograma, periodontograma, imágenes o exámenes, anamnesis o farmacología llama select_engine con clinico. Para documentos usa fill_clinical_document directamente, disponible en todos los motores. Si la orden nombra a un paciente existente, pásalo en patient de select_engine y usa patientSearch como el resultado de find_patient (no lo busques otra vez salvo para reintentar con el apellido o el RUT). El motor queda cargado para las órdenes siguientes: no lo vuelvas a pedir si ya está. Si una función que mencionan estas instrucciones no está disponible, cambia de motor con select_engine; nunca digas que no puedes hacerlo sin intentarlo. No le hables al profesional de motores.";

type Read = (name: string, args: Record<string, unknown>) => Promise<unknown>;
/** Búsqueda del paciente que corre junto con select_engine (16-dic-2026, «que no dé tantas vueltas»): es la misma lectura de find_patient,
 * armada entera si llega en fragmentos. Nunca escribe; si falla, dice que se use find_patient. Sin paciente: null (no se busca nada). */
export function patientSearchAlongside(patient: unknown, read: Read): Promise<Record<string, unknown>> | null {
  const query = typeof patient === "string" ? patient.replace(/\s+/g, " ").trim().slice(0, 180) : "";
  if (query.length < 2) return null;
  const failed = { error: "No se pudo buscar al paciente junto con el motor.", message: "Búscalo con find_patient." };
  return (async () => {
    try {
      let value = await read("find_patient", { query });
      let text = "";
      for (let i = 0; i < 8; i++) {
        const part = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
        if (!part || part.readChanged === true) return failed;
        if (typeof part.fragment !== "string") return text ? failed : part;
        text += part.fragment;
        if (part.nextResponseOffset === null || part.nextResponseOffset === undefined) {
          const whole: unknown = JSON.parse(text);
          return whole && typeof whole === "object" && !Array.isArray(whole) ? whole as Record<string, unknown> : failed;
        }
        if (typeof part.nextResponseOffset !== "number" || typeof part.responseVersion !== "string") return failed;
        value = await read("find_patient", { query, responseOffset: part.nextResponseOffset, responseVersion: part.responseVersion });
      }
      return failed;
    } catch { return failed; }
  })();
}

/** Configuración de la sesión: activado salvo NIZA_ENGINES=0. */
export const enginesEnabled = (flag?: string) => flag?.trim() !== "0";

/** Cambia las funciones y, si se entrega, el instructivo del motor (lib/niza-instructions.ts) en un solo evento. */
export function engineUpdate(tools: readonly unknown[], eventId: string, instructions?: string) {
  return { type: "session.update", event_id: eventId, session: { delegation: { type: "responses", responses: { tools, ...(instructions ? { instructions } : {}) } } } };
}
export function confirmedEngine(event: unknown, eventId: string): boolean {
  if (!event || typeof event !== "object") return false;
  const e = event as { type?: string; client_event_id?: string };
  return e.type === "session.updated" && e.client_event_id === eventId;
}

type Send = (event: unknown) => boolean;

type EngineScope = NizaEngine | "todos";

type Report = (stage: EngineIssue | "engine_split", code: "failed" | "ok" | "waiting") => void;
type EnginePatch = { tools?: readonly Named[]; instructions?: string };
const defaultLimit = 256 * 1024;
const byteLength = (value:unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/** La disponibilidad solo se publica al confirmar el cambio completo. Una actualización
 * de sesión modifica la configuración, nunca repite una operación del profesional. */
export class EngineSwitch {
  private area?: ClinicalArea;
  get clinicalArea(){return this.current==="clinico"?this.area:undefined;}
  private available(name:string){
    return this.current==="todos" || (isEngine(this.current)&&inEngine(name,this.current)&&
      (!this.clinicalArea||inEngine(name,"directo")||belongsToArea(name,this.clinicalArea)));
  }
  private listener?:(sample:LoadSample)=>void;
  observeLoads(listener:(sample:LoadSample)=>void){this.listener=listener;}
  private target:LoadSample["engine"]="directo";
  private recovering=false;
  private sample(bytes:number,start:number,count:number,split:boolean,issue?:EngineIssue){
    try{this.listener?.({engine:this.target,bytes,ms:Math.round(performance.now()-start),count,split,
      result:issue??"ok",recovered:!issue&&count>0&&this.recovering});}catch{/* La telemetría no cambia una carga. */}
    if(issue)this.recovering=true;
  }
  private current: EngineScope | "desconocido";
  private pending: { expected: EnginePatch; id: string; done: (issue?: EngineIssue) => void } | null = null;
  // session.updated es un acuse. La validación de Responses aún puede
  // rechazar esa actualización, incluso al separar herramientas e instrucciones.
  private applied={tools:"",instructions:""};
  private rejected=new Set<string>();
  private channelLimit?: () => number | undefined;
  private separate = false;
  private mobileBudget=false;
  useMobileBudgetPatches(){this.mobileBudget=true;}
  /** Funciones enviadas en un cambio que nadie respondió: ni acuse ni rechazo. */
  private unanswered: Set<string> | null = null;
  useChannelLimit(read: () => number | undefined) { this.channelLimit = read; }
  private limit() {
    const negotiated = this.channelLimit?.();
    return negotiated && negotiated > 0 ? Math.min(negotiated, defaultLimit) : defaultLimit;
  }
  private on = true;
  private seq = 0;
  private readonly send: Send;
  private readonly all: readonly Named[];
  private readonly timeoutMs: number;
  private instructions: Partial<Record<NizaEngine | "todos", string>>;
  /** Guía de la orden en curso (lib/niza-order-guide.ts): va al final del instructivo en cada carga, así un select_engine posterior no la pierde. */
  private guideText = "";
  private lock: Promise<unknown> = Promise.resolve();
  private waiting = 0;
  private selection?: {engine:NizaEngine; area?:ClinicalArea; tail:Promise<unknown>;
    result:Promise<{loaded:boolean;engine:NizaEngine|"todos";message:string}>; observers:Set<Report>};
  constructor(send: Send, all: readonly Named[], timeoutMs = ENGINE_CONFIRM_MS, instructions: Partial<Record<NizaEngine | "todos", string>> = {}) {
    this.send = send;
    this.all = all;
    this.timeoutMs = timeoutMs;
    this.instructions = instructions;
    this.current = "directo";
  }
  /** Reescribe los instructivos guardados (p. ej. al pasar de modo con pantalla a manos libres), para que el próximo select_engine no los revierta. */
  mapInstructions(change: (text: string) => string): void {
    this.selection=undefined;
    this.instructions = Object.fromEntries(Object.entries(this.instructions).map(([engine, text]) => [engine, typeof text === "string" ? change(text) : text]));
  }
  /** Entrega ya a la sesión abierta los instructivos cambiados con mapInstructions, sin cambiar de motor. */
  reload(): Promise<boolean> {
    return this.exclusive(async () => {
      if (this.current === "desconocido" || this.instructions[this.current] === undefined) return false;
      this.target=this.clinicalArea??this.current;
      const scope=this.current;
      const ok=await this.request(scope==="todos"?this.all:engineTools(this.all,scope,this.clinicalArea),scope);
      if(ok)this.current=scope;
      return ok;
    });
  }
  get engine() { return this.current; }
  get enabled() { return this.on; }
  get updating() { return !!this.pending; }
  handle(message: Record<string, unknown>): void {
    // Un rechazo que llega después de agotada la espera también anula la carga sin respuesta.
    if (message.type === "error" && this.unanswered && liveCommandId(message).startsWith("speakdent_engine_")) this.unanswered = null;
    const id=liveCommandId(message);
    if(message.type==="error"&&id&&(id===this.applied.tools||id===this.applied.instructions)){
      this.rejected.add(id);
      this.selection=undefined;
      this.unanswered=null;
      this.on=true;
      this.current="desconocido";
      if(this.pending&&this.pending.id!==id&&this.pending.expected.instructions&&id===this.applied.instructions&&this.separate)
        this.pending.done("engine_rejected");
    }
    const p = this.pending;
    if (!p) return;
    if (confirmedEngine(message, p.id)) {
      const session = message.session as {delegation?:{responses?:{tools?:unknown; instructions?:unknown}}} | undefined;
      const actual = session?.delegation?.responses;
      if (actual?.tools !== undefined && p.expected.tools) {
        if (!Array.isArray(actual.tools)) return p.done("engine_incomplete");
        const names = new Set(actual.tools.map(tool => tool?.name));
        if (!p.expected.tools.every(tool => names.has(tool.name))) return p.done("engine_incomplete");
      }
      if (p.expected.instructions !== undefined && actual?.instructions !== undefined &&
          actual.instructions !== p.expected.instructions) return p.done("engine_incomplete");
      p.done();
    } else if (message.type === "error" && liveCommandMatches(message,p.id)) p.done("engine_rejected");
  }
  private patch(tools: readonly Named[], scope: EngineScope): EnginePatch {
    const base = this.instructions[scope];
    return {tools, ...(base ? {instructions: this.guideText ? base + "\n" + this.guideText : base} : {})};
  }
  private event(responses: EnginePatch, seq: number) {
    const id="speakdent_engine_"+seq;
    return responses.tools ? engineUpdate(responses.tools,id,responses.instructions) :
      {type:"session.update",event_id:id,session:{delegation:{type:"responses",responses}}};
  }
  private fits(patch: EnginePatch, offset=1) {
    return byteLength(this.event(patch,this.seq+offset)) <= this.limit();
  }
  private sendPatch(patch: EnginePatch, expected: EnginePatch, report?: Report, split=false): Promise<boolean> {
    const event = this.event(patch,++this.seq);
    const bytes=byteLength(event),start=performance.now(),count=patch.tools?.length??0;
    if (bytes>this.limit()) { this.sample(bytes,start,count,split,"engine_size"); report?.("engine_size","failed"); return Promise.resolve(false); }
    const id = event.event_id;
    return new Promise<boolean>(resolve => {
      const timer = setTimeout(() => finish("engine_timeout"), this.timeoutMs);
      const finish = (issue?: EngineIssue) => {
        if (this.pending?.id !== id) return;
        clearTimeout(timer);
        this.pending = null;
        if(!issue){
          if(patch.tools)this.applied.tools=id;
          if(patch.instructions)this.applied.instructions=id;
          for(const old of this.rejected)if(old!==this.applied.tools&&old!==this.applied.instructions)this.rejected.delete(old);
        }
        if (issue !== "engine_timeout") this.unanswered = null;
        else if (patch.tools) this.unanswered = new Set(patch.tools.map(tool => tool.name));
        this.sample(bytes,start,count,split,issue);
        if (issue) report?.(issue,"failed");
        resolve(!issue&&(!patch.tools||!expected.instructions||!this.rejected.has(this.applied.instructions)));
      };
      this.pending = { id, expected, done: finish };
      try { if (!this.send(event)) finish("engine_transport"); }
      catch { finish("engine_transport"); }
    });
  }
  /** Nunca partir JSON ni truncar los esquemas. Son dos actualizaciones independientes
   * del mismo motor. Comprobar ambos tamaños antes de cambiar la sesión. */
  private async split(patch: EnginePatch, scope: EngineScope, report?: Report, remember=true) {
    const {instructions,tools}=patch;
    if (!instructions || !this.fits({instructions}) || !this.fits({tools},2)) {
      this.sample(byteLength(this.event(patch,this.seq+1)),performance.now(),tools?.length??0,true,"engine_size");
      report?.("engine_size","failed");
      return false;
    }
    this.current="desconocido";
    this.on=true;
    if (!await this.sendPatch({instructions},{instructions},report,true)) return false;
    if (this.rejected.has(this.applied.instructions)||!await this.sendPatch({tools},patch,report,true)) return false;
    if(remember)this.separate=true;
    report?.("engine_split","ok");
    return true;
  }
  private request(tools: readonly Named[], scope: EngineScope) {
    const patch=this.patch(tools,scope);
    if ((this.separate && patch.instructions) || !this.fits(patch)) return this.split(patch,scope);
    return this.sendPatch(patch,patch).then(ok=>{
      if (ok || !patch.instructions || scope==="todos" || this.fits(this.patch(this.all,"todos"))) return ok;
      return this.split(patch,scope);
    });
  }
  describe(names: readonly string[]) {
    return names.map(name => {
      const registered = this.all.some(tool => tool.name === name);
      const loaded = registered && this.available(name);
      return { name, registered, loaded, engines: registered ? NIZA_ENGINES.filter(e=>inEngine(name,e)) : [] };
    });
  }
  /** La cola de LiveOrchestrator serializa las llamadas de ambos canales. */
  async ensure(name: string, redirectedBy?: string, report?: Report) {
    if (!this.all.some(tool => tool.name === name)) return {
      blocked: true, reason: "unregistered", message: "La sesión no registró esa herramienta. Comprueba el catálogo y usa una alternativa autorizada. No se ejecutó."
    };
    // La consulta ya llegó por una herramienta activa. Cambiar el catálogo del modelo
    // no es necesario para despachar esa lectura. La acción y sus permisos siguen en el servidor.
    if (redirectedBy === "manage_clinic_operations" && sharedReads.has(name) &&
        this.all.some(tool=>tool.name===redirectedBy)) return;
    if (this.waiting && !this.available(name)) await this.lock;
    if (this.available(name)) return;
    // GPT-Live solo puede llamar funciones que tiene cargadas: si falta el acuse, la propia llamada prueba que el cambio
    // se aplicó (26-dic-2026: guardar un presupuesto se bloqueaba tras 12 s con la función ya cargada). Paciente, permiso
    // y resultado se siguen comprobando después. No vale si OpenAI rechazó la carga ni si la llamada la redirigió la app.
    if (this.current === "desconocido" && !redirectedBy && this.unanswered?.has(name)) return;
    const result = await this.select(engineHomes(name)[0] ?? "directo",report,areaForTool(name));
    if (!result.loaded) return { blocked: true, reason: "engine_unavailable", message: result.message };
  }
  /** Una carga a la vez: la que dispara el panel con cada orden y la que pide el modelo no se pisan. */
  private exclusive<T>(job: () => Promise<T>): Promise<T> {
    // Sin otra carga en curso arranca de inmediato (el session.update sale en el mismo instante que antes).
    const wrapped = async () => { this.recovering=false; try { return await job(); } finally { this.waiting--; } };
    const run = this.waiting === 0 ? wrapped() : this.lock.then(wrapped, wrapped);
    this.waiting++;
    this.lock = run.then(() => undefined, () => undefined);
    return run;
  }
  /**
   * Prepara la sesión para una orden sin depender de que el modelo se acuerde (20-dic-2026, Luis): carga el motor que la orden
   * necesita (si se conoce) y deja la guía del manual al final del instructivo.
   * Una actualización parcial sin confirmar deja el motor sin verificar.
   */
  prepare(wanted: NizaEngine | null, guide: string, area?:ClinicalArea): Promise<boolean> {
    return this.exclusive(async () => {
      const keep = this.current === "todos" || !this.on;
      const scope: NizaEngine | "todos" = keep ? "todos" : wanted ?? (isEngine(this.current) ? this.current : "todos");
      const group=scope==="clinico"?(wanted===null?this.clinicalArea:area):undefined;
      const sameGuide = guide === this.guideText;
      if (scope === this.current && group===this.clinicalArea && sameGuide) return true;
      if (scope === this.current && group===this.clinicalArea && this.instructions[scope] === undefined) return true;
      const before = this.guideText;
      this.guideText = guide;
      this.target=group??scope;
      const tools = scope === "todos" ? this.all : engineTools(this.all, scope,group);
      // Con el catálogo ya confirmado, una guía nueva solo cambia las instrucciones.
      // Validar la respuesta contra las mismas herramientas y conservar la ruta completa de recuperación.
      if(scope==="presupuestos"&&scope===this.current&&this.applied.tools&&!this.unanswered&&
         !this.rejected.has(this.applied.tools)&&!sameGuide){
        const patch=this.patch(tools,scope);
        if(patch.instructions&&this.fits({instructions:patch.instructions})&&
          await this.sendPatch({instructions:patch.instructions},patch)&&!this.rejected.has(this.applied.tools)&&this.current===scope)return true;
      }
      if (await this.request(tools, scope)) { this.current = scope; this.area=group; return true; }
      this.guideText = before;
      return false;
    });
  }
  /** Carga un motor y devuelve el resultado para el modelo. */
  select(engine: NizaEngine, report?: Report, area?:ClinicalArea): Promise<{ loaded: boolean; engine: NizaEngine | "todos"; message: string }> {
    // Compartir solo solicitudes contiguas e idénticas. Una guía, recarga u otro
    // motor cambia la cola y exige un acuse propio, incluso si luego se vuelve al primero.
    const group=engine==="clinico"?area:undefined;
    const previous=this.selection;
    if(previous&&previous.tail===this.lock&&previous.engine===engine&&previous.area===group){
      if(report)previous.observers.add(report);
      return previous.result;
    }
    const observers=new Set<Report>();
    if(report)observers.add(report);
    const result=this.exclusive(async () => {
      const attempts: Parameters<Report>[]=[];
      this.target=group??engine;
      const selected=await this.selectNow(engine,(stage,code)=>attempts.push([stage,code]),group);
      if(selected.loaded)this.area=selected.engine==="clinico"?group:undefined;
      for(const observer of observers)try{
        attempts.forEach(([stage,code],index)=>observer(stage,
          code==="failed" && (selected.loaded || index<attempts.length-1) ? "waiting" : code));
      }catch{/* Un observador no decide el resultado de la carga. */}
      return selected;
    });
    this.selection={engine,area:group,tail:this.lock,result,observers};
    const clear=()=>{if(this.selection?.result===result)this.selection=undefined;};
    void result.then(clear,clear);
    return result;
  }
  private async selectNow(engine: NizaEngine, report?: Report, area?:ClinicalArea): Promise<{ loaded: boolean; engine: NizaEngine | "todos"; message: string }> {
    if (!this.on) return { loaded: true, engine: "todos", message: "Todas las funciones ya están disponibles." };
    if (engine === this.current && this.clinicalArea===area) return { loaded: true, engine, message: "Ese motor ya estaba cargado." };
    const target = this.patch(engineTools(this.all,engine,area),engine);
    // En móvil se agotó el plazo del paquete de 193 kB. Mantener ambos acuses.
    const proactive=this.mobileBudget&&engine==="presupuestos"&&!!target.instructions&&!!target.tools&&
      !this.separate&&this.fits(target)&&byteLength(this.event(target,this.seq+1))>=180000&&
      this.fits({instructions:target.instructions})&&this.fits({tools:target.tools},2);
    const split = proactive || (this.separate && !!target.instructions) || !this.fits(target);
    const loaded = split ? await this.split(target,engine,report,!proactive) : await this.sendPatch(target,target,report);
    if (loaded&&!this.rejected.has(this.applied.tools)&&!this.rejected.has(this.applied.instructions)) { this.current = engine; return { loaded: true, engine, message: "Motor cargado: ya puedes usar sus funciones." }; }
    if (!split) {
      const backup = this.patch(this.all,"todos");
      if (this.fits(backup)) {
        this.target="todos";
        if (await this.sendPatch(backup,backup,report)) {
          this.on=false; this.current="todos";
          return { loaded:true, engine:"todos", message:"Se cargaron todas las funciones de SpeakDent." };
        }
      } else if (await this.split(target,engine,report)) {
        this.current=engine;
        return { loaded:true, engine, message:"Motor recuperado. Continúa la tarea sin repetir acciones ya ejecutadas." };
      }
    }
    this.current = "desconocido";
    return { loaded: false, engine, message: "No llegó la confirmación de la carga. Si la función que necesitas ya está disponible, úsala: SpeakDent comprueba el resultado. Si no lo está, conserva lo preparado e informa qué queda pendiente. No repitas acciones ya hechas ni anuncies un guardado sin verificar." };
  }
}
