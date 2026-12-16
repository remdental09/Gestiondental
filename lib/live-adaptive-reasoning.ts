import type { LiveSessionUpdates } from "./live-session-updates.ts";
/** Razonamiento según la tarea (mejora 3, 12-dic-2026).
 * La voz no cambia: solo el «cerebro» de la delegación (gpt-6-luna) piensa más o menos según lo que
 * acaba de hacer con datos estructurados de SpeakDent (qué función usó y qué devolvió), nunca según
 * fragmentos de voz. Bajo para leer o navegar, el nivel base para escribir y alto ante ambigüedad o
 * trabajo clínico. Ninguna escritura se ejecuta bajo un nivel rebajado: se devuelve sin ejecutar y el
 * modelo la vuelve a decidir con el nivel base. No cambia permisos, confirmaciones ni herramientas.
 */
import { candidateReasoning, confirmedReasoning, reasoningUpdate, type ReasoningProfile, type ReasoningTask } from "./live-reasoning-policy.ts";
import { operationPhase } from "./live-orchestrator.ts";
import { EVOLUTION_MOTOR_TOOLS } from "./live-evolution-fast.ts";

export type ToolKind = "read" | "navigate" | "write" | "clinical";
const RANK: Record<ReasoningProfile, number> = { low: 0, medium: 1, high: 2 };
export const below = (a: ReasoningProfile, b: ReasoningProfile) => RANK[a] < RANK[b];
const lowest = (a: ReasoningProfile, b: ReasoningProfile) => below(a, b) ? a : b;

const READS = ["get_cash_status","list_call_lists","get_evolution_guide","list_agenda","list_patient_evolutions","get_evolution","find_evolutions_by_date","find_patient","get_patient_record","get_dental_chart","list_received_imaging","list_received_medical","list_patient_images","list_patient_payments","get_appointment_availability","search_agenda_availability","list_app_appointments","consult_speakdent_manual","list_reminders","get_budget_draft","list_budget_protocols","list_patient_budgets","search_budget_tariffs","consult_clinical_catalog","consult_dental_knowledge","get_current_evolution_draft","get_clinical_review_plan","get_clinical_review_status"];
const NAVIGATION = ["select_engine","open_agenda_date","open_patient_record","open_received_file","open_section","shift_agenda","get_screen_state","show_app","show_microphone","list_buttons","scroll_screen","zoom_screen","voice_volume","adjust_image","look_at_screen","open_budget_draft","close_budget_preview","preview_budget_pdf"];
/** Clínico: escribe o propone datos clínicos, o consulta farmacología. Lo que siga a estas funciones se piensa en alto. */
const CLINICAL = ["structure_clinical_evolution","amend_clinical_review","save_clinical_review","revise_current_draft","revise_existing_evolution","save_reviewed_evolution","append_clinical_evolution","set_tooth_status","set_tooth_surface","mark_teeth","save_periodontal_exam","fill_clinical_document","structure_patient_anamnesis","structure_document_dictation","review_patient_image","consult_vademecum","consult_reviewed_regimen","assess_reviewed_regimen"];
const KINDS = new Map<string, ToolKind>([...READS.map(n => [n, "read"] as const), ...NAVIGATION.map(n => [n, "navigate"] as const), ...CLINICAL.map(n => [n, "clinical"] as const)]);

/** Cualquier función que no se conoce cuenta como escritura (lo más prudente). */
export const toolKind = (name: string): ToolKind => KINDS.get(name) ?? "write";

/** Nivel mínimo con que debe haberse decidido una llamada para ejecutarla: solo leer y navegar admiten el nivel bajo. */
export function requiredReasoning(name: string, baseline: ReasoningProfile): ReasoningProfile {
  const kind = toolKind(name);
  return kind === "read" || kind === "navigate" ? "low" : baseline;
}

function parse(output: string): Record<string, unknown> | null {
  try { const v = JSON.parse(output); return v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null; } catch { return null; }
}

/** ¿El resultado deja algo por aclarar (varias fichas, nombres parecidos, en qué caja va)? */
export function isAmbiguous(value: Record<string, unknown> | null): boolean {
  if (!value) return false;
  return value.needsClarification === true || value.ambiguous === true || !!value.askTarget
    || (Array.isArray(value.didYouMean) && value.didYouMean.length > 0 && value.matchCount === 0)
    || (Array.isArray(value.matches) && value.matches.length > 1);
}

/** Funciones clínicas donde SpeakDent ya hizo el trabajo (armar la receta, preparar el grupo de piezas, guardar el examen) y a Niza
 * solo le queda leer summary, nextQuestion o la pregunta del «sí». Pensar en alto ahí solo agregaba segundos (16-dic-2026, Luis:
 * «que no dé tantas vueltas»). Una ambigüedad igual sube a alto. Farmacología e imágenes siguen en alto. */
export const CLINICAL_REPORT_TOOLS: ReadonlySet<string> = new Set(["fill_clinical_document", "structure_document_dictation", "structure_patient_anamnesis", "mark_teeth", "set_tooth_status", "set_tooth_surface", "save_periodontal_exam"]);

/** ¿La última frase del profesional pide escribir, agendar, mover, anular, recetar…? Solo sirve para NO bajar el nivel tras una
 * lectura que es un paso previo (buscar al paciente o la cita antes de escribir): así la escritura no se rechaza por haberse
 * decidido en bajo y no hace falta otra vuelta del modelo. Nunca sube el nivel ni autoriza nada. */
const WRITE_INTENT = /\b(agend(ar|alo|ala|ame|e)\b|agenda (a|al|para|una)\b|reagend|cital[ao]\b|citar\b|cancel|anul|elimin|borr|quit|muev|mov(er|e|ela|elo)\b|cambi|pasal[ao]\b|corr(ige|egir|ijo)|recet|certific|emit|imprim|envi|mand|guard|anot|apunt|registr|marc|recuerd|evolucion(a|ar|ale|alo)\b|agreg|anad|pon(e|le|lo|la|er)?\b|dej(a|ala|alo)\b|cre(a|ar)\b|ingres|actualiz|abon|pagar|pago\b|escrib|llen|complet|firm|descart|lleg(o|ue)\b|no vino|en box|atendid)/i;
export function hasWriteIntent(utterance: string | null | undefined): boolean {
  return typeof utterance === "string" && WRITE_INTENT.test(utterance.normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
}

/** Nivel para la respuesta que sigue a una función, según qué función fue y qué devolvió. Nunca sube por encima de alto.
 * writeIntent: la orden en curso pide escribir; tras leer o navegar se queda en el nivel base para que la escritura salga a la primera. */
export function nextReasoning(name: string, output: string, baseline: ReasoningProfile, writeIntent = false): ReasoningProfile {
  // Cargar un motor no es la tarea: lo que sigue (usar sus funciones) parte del nivel base.
  // Si select_engine trajo además la búsqueda del paciente (patientSearch), una búsqueda ambigua sube a alto como find_patient.
  if (name === "select_engine") {
    const search = parse(output)?.patientSearch;
    if (!search || typeof search !== "object" || Array.isArray(search)) return baseline;
    return nextReasoning("find_patient", JSON.stringify(search), baseline, writeIntent);
  }
  // Evolución dictada: lo clínico ya lo hizo el motor de SpeakDent; a Niza le queda resumir y preguntar (Luis: fluida, no lenta).
  // Una ambigüedad igual sube a alto.
  if (EVOLUTION_MOTOR_TOOLS.has(name) || CLINICAL_REPORT_TOOLS.has(name)) return isAmbiguous(parse(output)) ? "high" : baseline;
  const kind = toolKind(name);
  const value = parse(output);
  const phase = value ? operationPhase(value) : "unknown";
  const task: ReasoningTask = {
    kind: kind === "clinical" ? "clinical" : kind === "write" ? "write" : phase === "failed" || phase === "unknown" && !value ? "unknown" : kind,
    single: true,
    identityVerified: true,
    ambiguous: isAmbiguous(value),
    pendingConfirmation: phase === "awaiting_confirmation",
    clinicalReview: kind === "clinical",
  };
  const profile = candidateReasoning(task);
  if (profile === "low" && writeIntent) return baseline;
  // «medium» de la política significa «el nivel base configurado» (p. ej. si Luis lo deja en high, no se rebaja a medium).
  return profile === "medium" ? baseline : profile === "low" ? lowest("low", baseline) : profile;
}

export const ADAPTIVE_REASONING_INSTRUCTION = "Si una función devuelve retryWithHigherReasoning=true, no se ejecutó nada: vuelve a evaluar la orden del profesional con calma y, si corresponde, repite la misma llamada. No se lo menciones al profesional.";

/** Respuesta para una escritura decidida con el nivel rebajado: no se ejecutó. */
export const reasoningRetryOutput = () => JSON.stringify({ executed: false, retryWithHigherReasoning: true, message: "No se ejecutó: vuelve a evaluar la orden y, si corresponde, repite la llamada." });
/** No se pudo volver al nivel base: la escritura no se hizo y no conviene insistir. */
export const reasoningUnavailableOutput = () => JSON.stringify({ executed: false, error: "No pude preparar esta acción con seguridad. Dile al profesional que no se hizo y que cierre y vuelva a abrir Niza para intentarlo." });

/** Configuración que la ruta de sesión entrega al panel. */
export type AdaptiveConfig = { baseline: ReasoningProfile; adaptive: boolean };
export function adaptiveConfig(effort: string | null | undefined, flag?: string): AdaptiveConfig | null {
  if (effort !== "low" && effort !== "medium" && effort !== "high") return null; // sin razonamiento o niveles fuera de la política
  return { baseline: effort, adaptive: flag?.trim() !== "0" };
}

type Send = (event: unknown) => boolean;

/** Lleva el nivel vigente de la delegación. `floor()` es prudente: al bajar se asume bajado desde el envío; al subir, solo tras la confirmación de OpenAI.
 * Dos interruptores separados: la adaptación (pedir niveles distintos del base) se apaga ante un cambio sin confirmar,
 * pero el freno de escrituras sigue mientras no se confirme la vuelta al nivel base.
 */
export class AdaptiveReasoning {
  private confirmed: ReasoningProfile;
  private pending: { id: string; effort: ReasoningProfile; done: (ok: boolean) => void } | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private adapting: boolean;
  private readonly guard: boolean;
  private seq = 0;
  private readonly send: Send;
  readonly baseline: ReasoningProfile;
  private readonly timeoutMs: number;
  private readonly updates?: LiveSessionUpdates;
  private sharedPending: ReasoningProfile | null = null;
  private sharedUnknown = false;
  constructor(send: Send, baseline: ReasoningProfile, enabled: boolean, timeoutMs = 1500, updates?: LiveSessionUpdates) {
    this.updates = updates;
    this.send = send;
    this.baseline = baseline;
    this.timeoutMs = timeoutMs;
    this.confirmed = baseline;
    this.adapting = enabled;
    this.guard = enabled;
  }
  /** ¿Se siguen pidiendo niveles distintos del base? */
  get enabled() { return this.adapting; }
  /** ¿Hay que seguir vigilando el nivel (adaptación activa o vuelta al base sin confirmar)? */
  get active() { return this.adapting || (this.guard && (this.confirmed !== this.baseline || !!this.pending || !!this.sharedPending || this.sharedUnknown)); }
  /** ¿Pedir este nivel exige un cambio (y esperar a OpenAI)? Si ya rige, no hay nada que esperar. */
  needsChange(effort: ReasoningProfile): boolean { return !!this.pending || !!this.sharedPending || this.sharedUnknown || effort !== this.confirmed; }
  floor(): ReasoningProfile {
    if (this.sharedUnknown) return "low";
    const pending = this.sharedPending ?? this.pending?.effort;
    return pending ? lowest(this.confirmed, pending) : this.confirmed;
  }
  /** ¿Esta llamada se decidió con menos nivel del que exige para ejecutarse? El freno no se apaga con la adaptación. */
  mustRetry(name: string, decidedWith: ReasoningProfile): boolean { return this.guard && below(decidedWith, requiredReasoning(name, this.baseline)); }
  private request(effort: ReasoningProfile): Promise<boolean> {
    const id = "speakdent_reasoning_" + (++this.seq);
    if (this.updates) {
      this.sharedPending = effort;
      return this.updates.request(reasoningUpdate(effort, id), message => confirmedReasoning(message, id, effort), this.timeoutMs).then(outcome => {
        if (outcome === "unknown") this.sharedUnknown = true;
        if (outcome === "confirmed") { this.confirmed = effort; this.sharedUnknown = false; }
        this.sharedPending = null;
        return outcome === "confirmed";
      });
    }
    return new Promise<boolean>(resolve => {
      const timer = setTimeout(() => finish(false), this.timeoutMs);
      const finish = (value: boolean) => { clearTimeout(timer); if (this.pending?.id === id) this.pending = null; resolve(value); };
      this.pending = { id, effort, done: finish };
      let sent = false;
      try { sent = this.send(reasoningUpdate(effort, id)); } catch { sent = false; }
      if (!sent) finish(false);
    });
  }
  /** Pide un nivel y espera la confirmación. Sin adaptación solo se admite volver al base. Si falla, se apaga la adaptación. */
  set(effort: ReasoningProfile): Promise<boolean> {
    const run = async () => {
      if (!this.guard || this.sharedUnknown || (!this.adapting && effort !== this.baseline)) return false;
      if (effort === this.confirmed && !this.pending && !this.sharedPending) return true;
      if (await this.request(effort)) { this.confirmed = effort; return true; }
      this.disable();
      return false;
    };
    const next = this.chain.then(run, run);
    this.chain = next.catch(() => undefined);
    return next;
  }
  /** Mensajes del canal: confirma o rechaza la actualización pendiente. */
  handle(message: Record<string, unknown>): void {
    const p = this.pending;
    if (!p) return;
    if (confirmedReasoning(message, p.id, p.effort)) { this.confirmed = p.effort; p.done(true); return; }
    if (message.type === "error") {
      const e = message.error as { event_id?: unknown } | undefined;
      if (message.event_id === p.id || e?.event_id === p.id) p.done(false);
    }
  }
  /** Sin confirmación no se sabe el nivel: se deja de adaptar y se pide volver al base. El freno sigue hasta que OpenAI lo confirme. */
  disable(): void {
    if (!this.adapting) return;
    this.adapting = false;
    if (this.pending || this.sharedPending || this.sharedUnknown || this.confirmed === this.baseline) return;
    // Shared mode queues recovery behind any other update; no duplicate baseline request.
    if (this.updates) { void this.set(this.baseline); return; }
    void this.request(this.baseline).then(ok => { if (ok) this.confirmed = this.baseline; });
  }
}
