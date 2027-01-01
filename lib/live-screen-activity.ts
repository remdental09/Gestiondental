import type { LiveNavigation } from "./live-navigation.ts";
import { patientTabLabel } from "./speakdent-map.ts";
import type { LiveScreen } from "./live-screen.ts";
import type { PointResult } from "./live-focus.ts";
import { operationPhase } from "./live-orchestrator.ts";

type Args = Record<string, unknown>;
type Activity = { label: string; target?: LiveNavigation };

const patientActions: Record<string, [string, string]> = {
  get_patient_record: ["Consultar ficha clínica", "evoluciones"],
  list_patient_evolutions: ["Consultar evoluciones", "evoluciones"],
  get_evolution: ["Consultar evolución", "evoluciones"],
  find_evolutions_by_date: ["Buscar evoluciones por fecha", "evoluciones"],
  structure_clinical_evolution: ["Preparar evolución clínica", "evoluciones"],
  get_clinical_review_plan: ["Revisar propuesta clínica", "evoluciones"],
  save_clinical_review: ["Guardar evolución clínica", "evoluciones"],
  revise_existing_evolution: ["Corregir evolución", "evoluciones"],
  append_clinical_evolution: ["Preparar borrador de evolución", "evoluciones"],
  structure_patient_anamnesis: ["Preparar antecedentes clínicos", "evoluciones"],
  structure_document_dictation: ["Preparar documento clínico", "evoluciones"],
  fill_clinical_document: ["Completar documento clínico", "evoluciones"],
  list_patient_images: ["Consultar imágenes de la ficha", "imagenes"],
  review_patient_image: ["Revisar imagen de la ficha", "imagenes"],
  mark_teeth: ["Actualizar odontograma", "odontograma"],
  set_tooth_status: ["Actualizar pieza dental", "odontograma"],
  set_tooth_surface: ["Actualizar superficie dental", "odontograma"],
  save_periodontal_exam: ["Guardar examen periodontal", "periodontograma"],
  complete_budget_treatment: ["Actualizar tratamiento presupuestado", "presupuestos"],
  list_budget_treatments: ["Consultar tratamientos presupuestados", "presupuestos"],
  list_patient_payments: ["Consultar pagos del paciente", "pagos"],
  prepare_budget_payment: ["Preparar pago", "pagos"],
  manage_patient_finance: ["Gestionar pagos y cuotas", "pagos"],
  register_budget_payment: ["Registrar pago", "pagos"],
  open_payment_receipt_scanner: ["Abrir comprobante de pago", "pagos"],
};

const sectionActions: Record<string, [string, string]> = {
  find_patient: ["Buscar paciente", "Pacientes"],
  list_received_imaging: ["Consultar imagenología recibida", "Imagenología recibida"],
  list_received_medical: ["Consultar exámenes, pases y dispositivos médicos", "Exámenes y pases"],
  get_finance_report: ["Consultar finanzas", "Finanzas y Auditoría"],
  get_cash_status: ["Consultar caja", "Caja"],
  list_team: ["Consultar equipo", "Equipo"],
  list_call_lists: ["Consultar listas de seguimiento", "Controles"],
};

const agendaActions = new Map([
  ["list_agenda", "Consultar agenda"], ["agenda_confirmations", "Consultar confirmaciones de citas"],
  ["get_appointment_availability", "Consultar disponibilidad"], ["search_agenda_availability", "Buscar disponibilidad"],
  ["list_agenda_blocks", "Consultar bloqueos"], ["preview_agenda_block", "Revisar impacto del bloqueo"],
  ["create_agenda_block", "Bloquear agenda"], ["remove_agenda_block", "Desbloquear agenda"], ["set_agenda_block_reason", "Guardar el motivo del bloqueo"],
  ["list_app_appointments", "Consultar citas"], ["create_appointment", "Agendar cita"],
  ["move_app_appointment", "Mover cita"], ["cancel_app_appointment", "Cancelar cita"],
  ["move_agenda_event", "Mover evento de agenda"], ["cancel_agenda_event", "Cancelar evento de agenda"],
  ["set_appointment_status", "Actualizar estado de cita"],
]);

const activityLabels: Record<string, string> = {
  list_patient_budgets: "Consultar presupuestos del paciente", make_budget: "Armar presupuesto", open_budget_draft: "Preparar presupuesto",
  edit_budget_draft: "Editar presupuesto", save_budget_draft: "Guardar presupuesto",
  show_budget_draft: "Mostrar borrador", discard_budget_draft: "Descartar borrador", preview_budget_pdf: "Mostrar presupuesto",
  search_budget_tariffs: "Buscar aranceles",
  prepare_budget_email: "Preparar envío de presupuesto", send_budget_email: "Enviar presupuesto",
  fill_form: "Completar formulario", fill_field: "Completar campo",
  click: "Pulsar", type_text: "Escribir",
  choose_option: "Seleccionar opción", press_button: "Pulsar",
  open_patient_record: "Abrir ficha clínica", open_section: "Abrir sección",
  open_agenda_date: "Mostrar fecha en agenda", shift_agenda: "Desplazar agenda",
  open_received_file: "Mostrar archivo recibido",
  consult_dental_knowledge: "Consultar conocimiento odontológico",
  consult_clinical_catalog: "Consultar catálogo clínico",
};

const specialtyTabs: Record<string, string> = {
  implantologia: "implantologia", endodoncia: "endodoncia", periodoncia: "periodontograma",
  rehabilitacion: "odontograma", ortodoncia: "ortodoncia", cadcam: "cadcam", operatoria: "odontograma",
};

function validDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T12:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function todayInChile(): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Destino de las acciones visibles. Las herramientas de control y las consultas internas no cambian la vista. */
/** Solo modifica la presentación, nunca autoriza escrituras. */
export function bookingUtterance(text: string): boolean {
  return /\b(?:agendar|agenda(?:me|lo|la)?|citar|cita(?:me|lo|la)|reservar|reserva(?:me|le)?|dar(?:le)? una hora|tomar una hora|pedir una hora)\b/i.test(text.normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
}
export function screenActivity(name: string, args: Args, current?: LiveScreen, bookingPrep = false): Activity | null {
  if (name === "create_appointment") return { label: "Agendar cita" };
  if (bookingPrep && name === "find_patient") return { label: "Identificar paciente para la cita" };
  if (bookingPrep && name === "get_appointment_availability" && args.boxesOnly !== true) return { label: "Comprobar horario de la cita" };
  const section = Object.hasOwn(sectionActions, name) ? sectionActions[name] : undefined;
  if (section) {
    const search = name === "find_patient" && typeof args.query === "string" ? args.query.trim().slice(0, 180) : "";
    return { label: section[0], target: { kind: "section", section: section[1], ...(search ? { search } : {}) } };
  }
  if (name === "get_appointment_availability" && args.boxesOnly === true) return { label: "Consultar boxes habilitados" };
  const agenda = agendaActions.get(name);
  if (agenda) {
    const day = args.day === "hoy" ? todayInChile() : args.day ?? args.date ?? args.from;
    const week = validDay(args.from) && (validDay(args.to) ? args.to > args.from : name === "list_agenda");
    return { label: agenda, target: validDay(day) ? { kind: "agenda", day, view: week ? "week" : "day" } : { kind: "section", section: "Agenda" } };
  }
  const specialty = (name === "consult_specialty_record" || name === "manage_specialty_record") && typeof args.specialty === "string" && Object.hasOwn(specialtyTabs, args.specialty)
    ? specialtyTabs[args.specialty] : undefined;
  const entry = specialty ? ["Consultar especialidad clínica", specialty] : Object.hasOwn(patientActions, name) ? patientActions[name] : undefined;
  const chart = name === "get_dental_chart";
  if (!entry && !chart) return Object.hasOwn(activityLabels, name) ? { label: activityLabels[name] } : null;
  const label = chart ? "Consultar odontograma y periodontograma" : entry![0];
  const id = args.patientId ?? current?.patientId;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) return { label };
  const tab = chart ? (current?.patientId === id && current.tab === "Periodontograma" ? "periodontograma" : "odontograma") : entry![1];
  const evolutionId = args.evolutionId;
  const exactEvolution = (name === "get_evolution" || name === "revise_existing_evolution") &&
    typeof evolutionId === "number" && Number.isSafeInteger(evolutionId) && evolutionId > 0;
  return { label, target: { kind: "patient", patientId: id, tab, ...(exactEvolution ? { evolutionIds: [evolutionId] } : {}) } };
}

const budgetWrites = new Set(["make_budget", "open_budget_draft", "edit_budget_draft", "apply_budget_protocol", "save_budget_draft", "discard_budget_draft"]);
const agendaWrites = new Set(["create_appointment", "move_app_appointment", "cancel_app_appointment", "move_agenda_event", "cancel_agenda_event", "set_appointment_status", "create_agenda_block", "remove_agenda_block"]);
const recordWrites: Record<string, string> = { manage_implant_record: "implantologia", manage_periodontal_reading: "periodontograma", manage_patient_image: "imagenes", upload_patient_image: "imagenes" };
const validId = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

/**
 * Dónde se ve lo que Niza acaba de hacer (22-dic-2026, Luis: en el computador el dentista va viendo lo que hace). Se decide con
 * el recibo: si no se hizo nada, la pantalla no se mueve. Mientras falta el «sí», solo se muestra la ficha que se va a cambiar.
 */
export function resultTarget(name: string, args: Args, output: string, current?: LiveScreen): LiveNavigation | undefined {
  let value: Args;
  try { const parsed = JSON.parse(output); if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return; value = parsed as Args; } catch { return; }
  const phase = operationPhase(value);
  if (phase === "failed" || value.blocked === true) return;
  // Una consulta clínica por ID responde sin mover la pantalla (PR 1080): aquí solo se muestra lo que se hizo.
  if (/^(consult|list|get|read)_/.test(name)) return;
  const waiting = phase === "awaiting_confirmation" || phase === "awaiting_input";
  if (budgetWrites.has(name)) {
    const id = value.patientId ?? args.patientId;
    return validId(id) ? { kind: "patient", patientId: id, tab: "presupuestos" } : undefined;
  }
  if (agendaWrites.has(name)) {
    if (waiting || ![value.saved, value.verified, value.created, value.changed, value.cancelled, value.removed].includes(true)) return;
    const appointment = value.appointment && typeof value.appointment === "object" ? value.appointment as Args : {};
    const day = [appointment.day, value.day, args.newDay, args.occurrenceDay, args.day].find(validDay);
    return day ? { kind: "agenda", day, view: "day" } : { kind: "section", section: "Agenda" };
  }
  if (name === "fill_clinical_document") {
    // La Documentación se abre dentro de la ficha (el panel la despliega al llegar). Solo con el documento ya guardado o emitido: mientras se dicta, el avance va en la tarjeta de Niza.
    if (value.direct !== true || value.saved !== true && value.emitted !== true || !validId(value.patientId)) return;
    return { kind: "patient", patientId: value.patientId, tab: "evoluciones" };
  }
  if (Object.hasOwn(recordWrites, name)) {
    // Antes del «sí» no se mueve: la revisión queda atada a la pantalla desde donde se pidió.
    return value.saved === true && validId(args.patientId) ? { kind: "patient", patientId: args.patientId, tab: recordWrites[name] } : undefined;
  }
  return screenActivity(name, args, current)?.target;
}

const pesos = (value: unknown) => typeof value === "number" && value > 0 ? "$" + Math.round(value).toLocaleString("es-CL") : "sin precio";

/** Solo campos de catálogo conocidos, sin volcar respuestas internas ni datos de fichas. */
export function screenReferenceLines(name: string, output: string): string[] | undefined {
  if (name === "preview_agenda_block" || name === "create_agenda_block" || name === "remove_agenda_block") {
    try {
      const value = JSON.parse(output);
      if (name === "preview_agenda_block" && value.ready === true) {
        const b = value.normalized;
        return [String(b.boxName), String(b.day) + " · " + String(b.start) + "–" + String(b.end), String(b.reason), "Citas/eventos afectados: " + String(value.affectedCount), value.googleCheck === "imported_only" ? "Google: copia importada" : ""].filter(Boolean);
      }
      if (value.verified === true) return [name === "create_agenda_block" ? "Bloqueo verificado en SpeakDent" : "Desbloqueo verificado en SpeakDent", "Google Calendar sin modificar"];
    } catch { /* Sin recibo estructurado. */ }
    return undefined;
  }
  if (budgetWrites.has(name)) {
    try {
      const value = JSON.parse(output) as Args;
      if (!Array.isArray(value.rows) || !value.rows.length) return undefined;
      const rows = value.rows as Array<{ treatment?: unknown; where?: unknown; amount?: unknown }>;
      const total = (value.totals as { total?: unknown } | undefined)?.total;
      return [...rows.slice(0, 8).map(row => [String(row.treatment ?? "").slice(0, 80), typeof row.where === "string" ? row.where : "", pesos(row.amount)].filter(Boolean).join(" · ")),
        ...(rows.length > 8 ? ["y " + (rows.length - 8) + " más"] : []), ...(typeof total === "number" && total > 0 ? ["Total " + pesos(total)] : [])];
    } catch { return undefined; }
  }
  if (name === "fill_clinical_document") {
    try {
      const value = JSON.parse(output) as Args;
      return value.direct === true && typeof value.summary === "string" && value.summary.trim() ? [value.summary.trim().slice(0, 600)] : undefined;
    } catch { return undefined; }
  }
  if (name === "create_appointment") {
    try {
      const value = JSON.parse(output);
      if (value.created !== true || value.verified !== true) return undefined;
      const row = value.appointment;
      const when = row && validDay(row.day) && typeof row.time === "string" && /^\d{2}:\d{2}$/.test(row.time) ? row.day + " · " + row.time : "";
      return ["Cita verificada en SpeakDent", when, typeof value.box === "string" ? value.box.slice(0,60) : "", value.calendar === "pending" ? "Google Calendar pendiente" : value.calendar === "queue-error" ? "Revisar sincronización con Google" : ""].filter(Boolean);
    } catch { return undefined; }
  }
  if (name !== "consult_dental_knowledge" && name !== "consult_clinical_catalog") return undefined;
  try {
    const data = JSON.parse(output) as { matches?: unknown; result?: { resultados?: unknown } };
    const rows = name === "consult_dental_knowledge" ? data.matches : data.result?.resultados;
    if (!Array.isArray(rows)) return undefined;
    return rows.slice(0, 6).flatMap(row => {
      if (!row || typeof row !== "object") return [];
      const title = [row.termino, row.nombre, row.titulo, row.marca].find(value => typeof value === "string" && value.trim());
      if (!title) return [];
      const detail = [row.codigo, row.especialidad ?? row.grupo ?? row.tipo].filter(value => typeof value === "string" && value.trim());
      return [[title, ...detail].join(" · ").slice(0, 240)];
    });
  } catch { return undefined; }
}

type Bridge = {
  screen: () => LiveScreen | undefined;
  active: () => boolean;
  blocked: () => boolean;
  navigate: (target: LiveNavigation) => { shown: boolean; message: string } | undefined;
  settle: () => Promise<unknown>;
  focus: (target: LiveNavigation) => Promise<PointResult | null>;
  /** Lo hecho pertenece a esa ficha exacta: se muestra aunque hubiera otra abierta. Una consulta nunca la cambia. */
  switchPatient?: boolean;
  /** La pestaña ya está abierta y a la vista: no se desplaza (el profesional puede estar mirando una pieza). */
  visible?: () => boolean;
};

/** Presenta la vista antes de la operación. Conserva formularios activos y evita cambiar de paciente implícitamente. */
export async function presentScreenActivity(activity: Activity, bridge: Bridge): Promise<string | undefined> {
  const target = activity.target;
  if (!target || !bridge.active()) return;
  const current = bridge.screen();
  if (!current) return "No pude identificar la pantalla actual.";
  if (!bridge.switchPatient && target.kind === "patient" && current.patientId !== undefined && current.patientId !== target.patientId) return "Hay otra ficha abierta. Confirma el paciente antes de cambiarla.";
  const same = target.kind === "patient"
    ? current.patientId === target.patientId && current.tab === patientTabLabel(target.tab) && !target.evolutionIds?.length
    : target.kind === "section" && current.section === target.section && !target.search;
  if (bridge.blocked()) return same ? undefined : "Conservé el formulario abierto con cambios pendientes.";
  if (!same) {
    const result = bridge.navigate(target);
    if (!result?.shown) return result?.message ?? "No pude abrir la vista solicitada.";
    await bridge.settle();
    if (!bridge.active()) return;
    const next = bridge.screen();
    if (target.kind === "patient" && (next?.patientId !== target.patientId || next.tab !== patientTabLabel(target.tab))) return "La ficha solicitada aún no está a la vista.";
    if (target.kind === "section" && next?.section !== target.section) return "La sección solicitada aún no está a la vista.";
    if (target.kind === "agenda" && next?.section !== "Agenda") return "La agenda aún no está a la vista.";
  }
  if (same && bridge.visible?.()) return;
  if (bridge.active()) {
    const point = await bridge.focus(target).catch(() => undefined);
    if (point && !point.inView) return point.message;
  }
}
