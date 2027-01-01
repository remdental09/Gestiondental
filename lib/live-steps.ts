// Pasos de Niza a la vista en el computador (22-dic-2026, Luis): cada función que usa queda como una línea corta en su
// tarjeta, con lo que está haciendo y cómo terminó. Vive solo en la pantalla: no se guarda ni sale del equipo.
import { operationPhase } from "./live-orchestrator.ts";
import { patientTabLabel, resolvePatientTab } from "./speakdent-map.ts";

export type StepState = "working" | "done" | "ask" | "failed";
export type LiveStep = { id: number; label: string; detail: string; state: StepState };
export const MAX_STEPS = 5;

/** Pasos internos: Niza se orienta o ajusta la voz; mostrarlos sería ruido. */
export const SILENT_STEPS: ReadonlySet<string> = new Set(["get_screen_state", "look_at_screen", "list_buttons", "find_ui_element", "consult_speakdent_manual",
  "stop_ui_actions", "show_app", "show_microphone", "voice_volume", "get_budget_operation_status", "get_clinical_review_status", "track_patient_tasks",
  "resolve_clinical_context", "clinical_preferences", "get_evolution_guide"]);

const LABELS: Record<string, string> = {
  select_engine: "Buscar paciente", rename_patient: "Corregir nombre del paciente", fill_new_patient_form: "Completar ingreso del paciente",
  update_patient_contact: "Actualizar contacto", coordinate_clinical_visit: "Coordinar la atención", consult_patient_sequence: "Revisar la ficha por pasos",
  complete_task: "Completar la orden por pasos", close_window: "Cerrar ventana", select_option: "Elegir opción", scroll_screen: "Mover la pantalla", scroll_to_element: "Ir al lugar pedido",
  zoom_screen: "Cambiar tamaño de la pantalla", adjust_image: "Ajustar la imagen", press_key: "Pulsar tecla",
  manage_clinic_operations: "Gestionar la clínica", list_clinical_documents: "Consultar documentos", manage_clinical_document: "Gestionar documento",
  list_consent_templates: "Consultar plantillas", upload_patient_image: "Subir imagen", manage_patient_image: "Gestionar imagen",
  manage_implant_record: "Gestionar implante", manage_periodontal_reading: "Gestionar medición periodontal",
  consult_specialty_record: "Consultar especialidad", manage_specialty_record: "Gestionar especialidad",
  amend_clinical_review: "Corregir propuesta clínica", get_current_evolution_draft: "Leer borrador de evolución",
  save_reviewed_evolution: "Guardar evolución", revise_current_draft: "Corregir borrador de evolución", remove_existing_evolution: "Retirar evolución",
  consult_vademecum: "Consultar vademécum", consult_reviewed_regimen: "Consultar pauta", assess_reviewed_regimen: "Revisar la pauta",
  review_clinical_alerts: "Revisar avisos clínicos", read_patient_anamnesis: "Leer anamnesis", read_clinical_file: "Leer archivo",
  send_appointment_email: "Enviar correo de la cita", prepare_appointment_whatsapp: "Preparar WhatsApp de la cita",
  get_budget_draft: "Leer borrador de presupuesto", list_budget_drafts: "Consultar borradores", resume_budget_draft: "Retomar borrador",
  validate_budget_draft: "Revisar borrador", list_budget_protocols: "Consultar protocolos", apply_budget_protocol: "Aplicar protocolo",
  print_budget: "Imprimir presupuesto", output_budget_pdf: "Preparar PDF", close_budget_preview: "Cerrar vista previa",
  create_reminder: "Crear recordatorio", list_reminders: "Consultar recordatorios", update_reminder: "Cambiar recordatorio", delete_reminder: "Quitar recordatorio",
};

const text = (value: unknown, max = 60) => typeof value === "string" || typeof value === "number" ? String(value).replace(/\s+/g, " ").trim().slice(0, max) : "";

/** Lo concreto del paso: qué botón, qué caja, qué paciente, qué fecha. */
export function stepDetail(name: string, args: Record<string, unknown>): string {
  switch (name) {
    case "select_engine": return text(args.patient);
    case "open_patient_record": { const tab = resolvePatientTab(args.tab ?? "evoluciones"); return tab ? patientTabLabel(tab) : ""; }
    case "open_section": return text(args.section);
    case "press_key": return text(args.key);
    case "complete_task": return text(args.prestacion) || text(args.caras) || text(args.material) || text(args.detalle);
    case "select_option": case "choose_option": return [text(args.label), text(args.option)].filter(Boolean).join(": ");
    case "find_patient": case "search_budget_tariffs": case "scroll_to_element": case "consult_vademecum": return text(args.query);
    case "click": case "press_button": case "type_text": case "fill_field": return text(args.label);
    case "create_appointment": case "open_agenda_date": case "list_agenda": return [text(args.day ?? args.from), text(args.time)].filter(Boolean).join(" · ");
    default: return "";
  }
}

/** Línea del paso, o null si es interno. `label` es el de lib/live-screen-activity.ts cuando existe. */
export function stepFor(name: string, args: Record<string, unknown>, label?: string): { label: string; detail: string } | null {
  if (SILENT_STEPS.has(name) || name === "select_engine" && !text(args.patient)) return null;
  return { label: label ?? LABELS[name] ?? "Trabajar en tu orden", detail: stepDetail(name, args) };
}

/** Cómo terminó, según el recibo de la función. Sin recibo claro no se afirma más que «terminó». */
export function stepState(output: string): StepState {
  let value: Record<string, unknown>;
  try { const parsed = JSON.parse(output); if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return "done"; value = parsed; } catch { return "failed"; }
  if (value.needsChoice === true || value.needsPriceDecision === true) return "ask";
  const phase = operationPhase(value);
  if (phase === "awaiting_input" || phase === "awaiting_confirmation") return "ask";
  return phase === "failed" || phase === "partial" || value.uncertain === true ? "failed" : "done";
}

export const addStep = (steps: LiveStep[], step: LiveStep): LiveStep[] => [...steps, step].slice(-MAX_STEPS);
export const endStep = (steps: LiveStep[], id: number, state: StepState): LiveStep[] => steps.map(step => step.id === id && step.state === "working" ? { ...step, state } : step);
