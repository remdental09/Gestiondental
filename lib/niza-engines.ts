import {sharedReads} from "./niza-background.ts";
import { liveCommandMatches } from "./live-startup.ts";

/** Los tres motores de Niza (mejora 1, 12-dic-2026; diagrama «Orquestador SpeakDent» de Luis).
 * En vez de entregar ~85 funciones juntas al modelo de delegación, Niza trabaja con un motor a la vez:
 * - directo: navegar, buscar y operar la pantalla (siempre cargado; es el núcleo de los otros dos),
 * - clínico: evoluciones, odontograma, periodontograma, imágenes, anamnesis, recetas, certificados y farmacología,
 * - gestión: agenda y citas, presupuestos, pagos (consulta y registro confirmado de abonos recibidos), recordatorios e ingreso de pacientes.
 * El orquestador es la función select_engine: el modelo la llama y el panel carga las funciones de ese
 * motor con session.update; solo cuenta como cargado cuando OpenAI lo confirma. Una función que no está
 * en ninguna lista va en todos los motores (nunca se pierde una capacidad por olvido).
 * No cambia permisos, confirmaciones ni lo que hace cada función.
 */
export type NizaEngine = "directo" | "clinico" | "gestion";
export const NIZA_ENGINES: readonly NizaEngine[] = ["directo", "clinico", "gestion"];
export const SELECT_ENGINE = "select_engine";
/**
 * Espera a que OpenAI confirme la carga de un motor. 2 s era corto para el teléfono con datos móviles (en el auto, tras una llamada):
 * una confirmación lenta se contaba como falla, se pedían todas las funciones y, si tampoco se confirmaban, Niza decía que la agenda
 * (motor «gestion») no se había cargado (15-dic-2026).
 */
export const ENGINE_CONFIRM_MS = 6000;

const DIRECT = ["manage_clinic_operations", "list_clinical_documents", "manage_clinical_document", "list_consent_templates", "fill_clinical_document", "make_budget", "open_budget_draft", "coordinate_clinical_visit", "complete_budget_treatment", "list_patient_budgets", SELECT_ENGINE, "rename_patient", "fill_new_patient_form", "consult_patient_sequence", "track_patient_tasks", "resolve_clinical_context", "find_patient", "get_patient_record", "open_patient_record", "open_section", "open_received_file", "open_agenda_date", "shift_agenda", "agenda_confirmations", "get_screen_state", "look_at_screen", "close_window", "list_buttons", "press_button", "complete_task", "fill_form", "fill_field", "select_option", "scroll_screen", "zoom_screen", "voice_volume", "adjust_image", "click", "type_text", "press_key", "choose_option", "consult_speakdent_manual", "list_team", "show_app", "show_microphone", "find_ui_element", "scroll_to_element", "stop_ui_actions"];
const CLINICAL = ["upload_patient_image", "manage_patient_image", "manage_clinical_document", "manage_implant_record", "manage_periodontal_reading", "consult_specialty_record", "manage_specialty_record", "list_budget_treatments", "list_patient_evolutions", "get_evolution", "find_evolutions_by_date", "get_dental_chart", "list_patient_images", "list_received_imaging", "list_received_medical", "append_clinical_evolution", "set_tooth_status", "set_tooth_surface", "mark_teeth", "save_periodontal_exam", "structure_clinical_evolution", "get_clinical_review_plan", "save_clinical_review", "get_clinical_review_status", "amend_clinical_review", "get_evolution_guide", "get_current_evolution_draft", "save_reviewed_evolution", "revise_current_draft", "revise_existing_evolution", "remove_existing_evolution", "review_patient_image", "consult_clinical_catalog", "consult_dental_knowledge", "structure_patient_anamnesis", "structure_document_dictation", "fill_clinical_document", "consult_vademecum", "consult_reviewed_regimen", "assess_reviewed_regimen"];
const MANAGEMENT = ["manage_patient_finance", "send_appointment_email", "prepare_appointment_whatsapp", "get_cash_status","get_finance_report", "list_call_lists", "list_agenda", "agenda_confirmations", "list_app_appointments", "get_appointment_availability", "search_agenda_availability", "list_agenda_blocks", "preview_agenda_block", "create_agenda_block", "remove_agenda_block", "create_appointment", "move_app_appointment", "cancel_app_appointment", "cancel_agenda_event", "move_agenda_event", "set_appointment_status", "list_patient_payments", "list_budget_treatments", "prepare_budget_payment", "register_budget_payment", "open_payment_receipt_scanner", "list_patient_budgets", "open_budget_draft", "show_budget_draft", "discard_budget_draft", "get_budget_draft", "edit_budget_draft", "save_budget_draft", "list_budget_drafts", "resume_budget_draft", "validate_budget_draft", "get_budget_operation_status", "list_budget_protocols", "apply_budget_protocol", "search_budget_tariffs", "preview_budget_pdf", "print_budget", "output_budget_pdf", "close_budget_preview", "prepare_budget_email", "send_budget_email", "create_reminder", "list_reminders", "update_reminder", "delete_reminder", "fill_new_patient_form", "update_patient_contact"];

const HOMES = new Map<string, Set<NizaEngine>>();
for (const [engine, names] of [["directo", DIRECT], ["clinico", CLINICAL], ["gestion", MANAGEMENT]] as const) {
  for (const name of names) HOMES.set(name, new Set([...(HOMES.get(name) ?? []), engine]));
}

/** Motores donde vive una función; vacío = no está clasificada (va en todos). */
export const engineHomes = (name: string): NizaEngine[] => [...(HOMES.get(name) ?? [])];

/** ¿Esta función queda cargada con ese motor? El directo es el núcleo de todos. */
export function inEngine(name: string, engine: NizaEngine): boolean {
  const homes = HOMES.get(name);
  return sharedReads.has(name) || !homes || homes.has("directo") || homes.has(engine);
}

type Named = { name: string };
export function engineTools<T extends Named>(all: readonly T[], engine: NizaEngine): T[] {
  return all.filter(tool => inEngine(tool.name, engine));
}

export const isEngine = (value: unknown): value is NizaEngine => typeof value === "string" && (NIZA_ENGINES as readonly string[]).includes(value);

export const selectEngineFunction = {
  type: "function" as const, name: SELECT_ENGINE, strict: false,
  description: "Orquestador de SpeakDent: carga las funciones de un motor. directo (cargado al empezar): navegar, buscar pacientes, abrir fichas y secciones, operar la pantalla. clinico: evoluciones, odontograma, periodontograma, imágenes y exámenes, anamnesis, recetas, certificados y documentos clínicos, farmacología y catálogos clínicos. gestion: agenda y citas, horas libres, presupuestos, pagos (consulta y registro confirmado de abonos recibidos), recordatorios, nuevo ingreso y datos de contacto. Llámalo antes de usar funciones de otro motor; espera loaded=true. Si la orden nombra a un paciente, pásalo en patient (nombre, apellido o RUT tal como lo dijo): se busca al mismo tiempo y patientSearch trae lo mismo que find_patient, así no llamas find_patient aparte. No cambia nada en la ficha.",
  parameters: { type: "object", properties: { engine: { type: "string", enum: [...NIZA_ENGINES] }, patient: { type: "string", description: "Opcional: paciente nombrado en la orden, tal como lo dijo. Se busca junto con la carga del motor (resultado en patientSearch)." } }, required: ["engine"], additionalProperties: false },
};

export const NIZA_ENGINE_INSTRUCTION = "Trabajas con tres motores de SpeakDent y tienes cargado uno a la vez. Empiezas en el motor directo (navegar, buscar pacientes, abrir fichas, operar la pantalla). Para nuevo ingreso usa directamente fill_new_patient_form: está disponible en todos los motores, no llames select_engine ni find_patient de rutina; la función comprueba duplicados. Usa las consultas ya disponibles sin cambiar de motor. Para cambios de agenda, citas, presupuestos (salvo armarlos con make_budget, disponible en todos los motores), pagos, recordatorios o datos de contacto llama select_engine con gestion. Antes de evoluciones, odontograma, periodontograma, imágenes o exámenes, anamnesis o farmacología llama select_engine con clinico. Para documentos usa fill_clinical_document directamente, disponible en todos los motores. Si la orden nombra a un paciente existente, pásalo en patient de select_engine y usa patientSearch como el resultado de find_patient (no lo busques otra vez salvo para reintentar con el apellido o el RUT). El motor queda cargado para las órdenes siguientes: no lo vuelvas a pedir si ya está. Si una función que mencionan estas instrucciones no está disponible, cambia de motor con select_engine; nunca digas que no puedes hacerlo sin intentarlo. No le hables al profesional de motores.";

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

/** Motor cargado en la delegación. Si OpenAI no confirma un cambio, se intenta cargar todas las funciones (igual que antes de esta mejora);
 * solo se deja de cambiar cuando esa carga completa se confirma. Si tampoco se confirma, el estado queda «desconocido» y se puede reintentar.
 */
export class EngineSwitch {
  private current: NizaEngine | "todos" | "desconocido";
  private pending: { tools: readonly Named[]; id: string; done: (ok: boolean) => void } | null = null;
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
  constructor(send: Send, all: readonly Named[], timeoutMs = ENGINE_CONFIRM_MS, instructions: Partial<Record<NizaEngine | "todos", string>> = {}) {
    this.send = send;
    this.all = all;
    this.timeoutMs = timeoutMs;
    this.instructions = instructions;
    this.current = "directo";
  }
  /** Reescribe los instructivos guardados (p. ej. al pasar de modo con pantalla a manos libres), para que el próximo select_engine no los revierta. */
  mapInstructions(change: (text: string) => string): void {
    this.instructions = Object.fromEntries(Object.entries(this.instructions).map(([engine, text]) => [engine, typeof text === "string" ? change(text) : text]));
  }
  /** Entrega ya a la sesión abierta los instructivos cambiados con mapInstructions, sin cambiar de motor. */
  reload(): Promise<boolean> {
    return this.exclusive(async () => {
      if (this.current === "desconocido" || this.instructions[this.current] === undefined) return false;
      return this.request(this.current === "todos" ? this.all : engineTools(this.all, this.current), this.current);
    });
  }
  get engine() { return this.current; }
  get enabled() { return this.on; }
  handle(message: Record<string, unknown>): void {
    const p = this.pending;
    if (!p) return;
    if (confirmedEngine(message, p.id)) {
      // Si Live incluye el catálogo efectivo, un acuse con herramientas faltantes no habilita escrituras.
      const session = message.session as {delegation?:{responses?:{tools?:unknown}}} | undefined;
      const actual = session?.delegation?.responses?.tools;
      if (actual === undefined) { p.done(true); return; }
      if (!Array.isArray(actual)) { p.done(false); return; }
      const names = new Set(actual.map(tool => tool?.name));
      p.done(p.tools.every(tool => names.has(tool.name)));
      return;
    }
    if (message.type === "error") {
      if (liveCommandMatches(message, p.id)) p.done(false);
    }
  }
  private request(tools: readonly Named[], scope: NizaEngine | "todos"): Promise<boolean> {
    const id = "speakdent_engine_" + (++this.seq);
    return new Promise<boolean>(resolve => {
      const timer = setTimeout(() => finish(false), this.timeoutMs);
      const finish = (value: boolean) => { clearTimeout(timer); if (this.pending?.id === id) this.pending = null; resolve(value); };
      this.pending = { id, tools, done: finish };
      let sent = false;
      const base = this.instructions[scope];
      try { sent = this.send(engineUpdate(tools, id, base === undefined ? undefined : this.guideText ? base + "\n" + this.guideText : base)); } catch { sent = false; }
      if (!sent) finish(false);
    });
  }
  describe(names: readonly string[]) {
    return names.map(name => {
      const registered = this.all.some(tool => tool.name === name);
      const loaded = registered && (this.current === "todos" || (isEngine(this.current) && inEngine(name,this.current)));
      return { name, registered, loaded, engines: registered ? NIZA_ENGINES.filter(e=>inEngine(name,e)) : [] };
    });
  }
  /** La cola de LiveOrchestrator serializa las llamadas de ambos canales. */
  async ensure(name: string) {
    if (!this.all.some(tool => tool.name === name)) return {
      blocked: true, reason: "unregistered", message: "La sesión no registró esa herramienta. Comprueba el catálogo y usa una alternativa autorizada. No se ejecutó."
    };
    if (this.current === "todos" || (isEngine(this.current) && inEngine(name, this.current))) return;
    const result = await this.select(engineHomes(name)[0] ?? "directo");
    if (!result.loaded) return { blocked: true, reason: "engine_unavailable", message: result.message };
  }
  /** Una carga a la vez: la que dispara el panel con cada orden y la que pide el modelo no se pisan. */
  private exclusive<T>(job: () => Promise<T>): Promise<T> {
    // Sin otra carga en curso arranca de inmediato (el session.update sale en el mismo instante que antes).
    const wrapped = async () => { try { return await job(); } finally { this.waiting--; } };
    const run = this.waiting === 0 ? wrapped() : this.lock.then(wrapped, wrapped);
    this.waiting++;
    this.lock = run.then(() => undefined, () => undefined);
    return run;
  }
  /**
   * Prepara la sesión para una orden sin depender de que el modelo se acuerde (20-dic-2026, Luis): carga el motor que la orden
   * necesita (si se conoce) y deja la guía del manual al final del instructivo, en un solo session.update.
   * Devuelve true si la sesión quedó lista; si no, nada cambia para el modelo (sigue pudiendo llamar select_engine).
   */
  prepare(wanted: NizaEngine | null, guide: string): Promise<boolean> {
    return this.exclusive(async () => {
      const keep = this.current === "todos" || !this.on;
      const scope: NizaEngine | "todos" = keep ? "todos" : wanted ?? (isEngine(this.current) ? this.current : "todos");
      const sameGuide = guide === this.guideText;
      if (scope === this.current && sameGuide) return true;
      if (scope === this.current && this.instructions[scope] === undefined) return true;
      const before = this.guideText;
      this.guideText = guide;
      const tools = scope === "todos" ? this.all : engineTools(this.all, scope);
      if (await this.request(tools, scope)) { this.current = scope; return true; }
      this.guideText = before;
      return false;
    });
  }
  /** Carga un motor y devuelve el resultado para el modelo. */
  select(engine: NizaEngine): Promise<{ loaded: boolean; engine: NizaEngine | "todos"; message: string }> {
    return this.exclusive(() => this.selectNow(engine));
  }
  private async selectNow(engine: NizaEngine): Promise<{ loaded: boolean; engine: NizaEngine | "todos"; message: string }> {
    if (!this.on) return { loaded: true, engine: "todos", message: "Todas las funciones ya están disponibles." };
    if (engine === this.current) return { loaded: true, engine, message: "Ese motor ya estaba cargado." };
    if (await this.request(engineTools(this.all, engine), engine)) { this.current = engine; return { loaded: true, engine, message: "Motor cargado: ya puedes usar sus funciones." }; }
    // Sin confirmación no se sabe qué funciones quedaron: se piden todas.
    if (await this.request(this.all, "todos")) { this.on = false; this.current = "todos"; return { loaded: true, engine: "todos", message: "Se cargaron todas las funciones de SpeakDent." }; }
    this.current = "desconocido";
    return { loaded: false, engine, message: "No se pudieron cargar esas funciones. Reintenta select_engine una vez; si vuelve a fallar, dile al profesional que no se hizo y que cierre y vuelva a abrir Niza." };
  }
}
