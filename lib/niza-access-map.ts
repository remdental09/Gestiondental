import { SPEAKDENT_PATIENT_TABS, SPEAKDENT_SECTIONS, resolvePatientTab, resolveSection } from "./speakdent-map.ts";

type Access = { tools: string[]; operations?: string[]; note?: string };
const access = (tools: string[], operations?: string[], note?: string): Access => ({ tools, ...(operations ? { operations } : {}), ...(note ? { note } : {}) });
const budgetTools = ["list_patient_budgets","search_budget_tariffs","list_budget_protocols","apply_budget_protocol",
  "make_budget","open_budget_draft","get_budget_draft","list_budget_drafts","resume_budget_draft","validate_budget_draft","get_budget_operation_status","edit_budget_draft","discard_budget_draft","show_budget_draft","save_budget_draft",
  "preview_budget_pdf","print_budget","close_budget_preview","output_budget_pdf","prepare_budget_email","send_budget_email","complete_budget_treatment"];
const paymentTools = ["list_patient_payments","manage_patient_finance","prepare_budget_payment","register_budget_payment","open_payment_receipt_scanner"];
const paymentNote = "manage_patient_finance permite corregir (edit_payment) y anular (void_payment) el registro con motivo y confirmación. Sin devolución bancaria.";
const operations = "manage_clinic_operations";
export const SECTION_ACCESS: Record<string, Access> = {
  Inicio: access(["open_section", "list_agenda", "structure_clinical_evolution", "fill_new_patient_form"]),
  Resumen: access(["open_section", "list_agenda", operations], ["dashboard"], "Las cifras del panel mensual se consultan en Dashboard."),
  Dashboard: access(["open_section", operations], ["dashboard"]),
  Pacientes: access(["import_clinical_records", "update_patient_contact", "find_patient", "get_patient_record", "open_patient_record", "fill_new_patient_form", "rename_patient", operations], ["pacientes", "patient_delete"]),
  Agenda: access(["open_agenda_date", "shift_agenda", "list_agenda_blocks", "preview_agenda_block", "search_agenda_availability", "list_app_appointments", "agenda_confirmations", "list_agenda", "get_appointment_availability", "create_appointment", "move_app_appointment", "cancel_app_appointment", "set_appointment_status", "create_agenda_block", "remove_agenda_block", "set_agenda_block_reason", "send_appointment_email", "prepare_appointment_whatsapp", operations], ["horarios", "boxes", "profesionales", "correo_agenda", "resumen_agenda"], "WhatsApp abre el mensaje preparado, el envío se completa en la aplicación externa."),
  Controles: access([operations, "list_call_lists"], ["controles", "control_create", "control_update", "control_delete", "contactos", "contact_mark"]),
  Presupuestos: access(budgetTools, undefined, "La emisión requiere revisión del profesional."),
  "Finanzas y Auditoría": access(["open_section","get_finance_report"], undefined, "Consulta server-side de finanzas y eventos; conciliación de cartola y simulación de liquidación en pantalla."),
  Caja: access(["get_cash_status", operations], ["caja", "cash_open", "cash_movement", "cash_void", "cash_close"]),
  Pagos: access(paymentTools,undefined,paymentNote),
  "Imagenología recibida": access(["list_received_imaging", "open_received_file", operations], ["bandeja", "inbox_classify", "inbox_assign", "inbox_discard"]),
  "Exámenes y pases": access(["list_received_medical", "open_received_file", operations], ["bandeja", "inbox_classify", "inbox_assign", "inbox_discard"]),
  Aranceles: access(["search_budget_tariffs", operations], ["aranceles", "tariff_price", "tariff_catalog", "tariff_preference", "tariff_custom_create", "tariff_custom_update", "tariff_custom_delete"]),
  Configuración: access(["list_team", operations, "list_local_printers", "print_local_document"], ["perfil", "equipo", "clinica", "numeracion", "boxes", "horarios", "profesionales", "correo_agenda", "resumen_agenda", "enlaces_pago", "conexiones"], "Conectar cuentas requiere autorización del titular en el proveedor. La selección de archivos y la impresión dependen del equipo local."),
  Documentación: access(["structure_document_dictation", "read_clinical_file", "list_clinical_documents", "fill_clinical_document", "manage_clinical_document", "list_consent_templates", "print_local_document"], undefined, "Los documentos se revisan antes de emitirlos."),
  Inventario: access([operations], ["inventario", "inventory_item", "inventory_movement"]),
};
export const PATIENT_ACCESS: Record<string, Access> = {
  evoluciones: access(["read_patient_anamnesis", "structure_patient_anamnesis", "get_current_evolution_draft", "amend_clinical_review", "revise_current_draft", "structure_clinical_evolution", "get_clinical_review_plan", "save_clinical_review", "list_patient_evolutions", "get_evolution", "revise_existing_evolution", "remove_existing_evolution"]),
  historial: access(["get_patient_record", "list_patient_evolutions", "open_patient_record"]),
  odontograma: access(["consult_specialty_record","get_dental_chart", "mark_teeth", "set_tooth_status", "set_tooth_surface"]),
  periodontograma: access(["consult_specialty_record","get_dental_chart", "save_periodontal_exam", "manage_periodontal_reading"]),
  imagenes: access(["read_clinical_file", "list_patient_images", "review_patient_image", "upload_patient_image", "manage_patient_image"], undefined, "Para subir un archivo debe estar disponible en el dispositivo."),
  cadcam: access(["upload_cadcam_file", "consult_specialty_record", "manage_specialty_record"], ["cadcam"]),
  productos: access(["consult_specialty_record", "manage_specialty_record"], ["productos"]),
  endodoncia: access(["consult_specialty_record", "manage_specialty_record"], ["endodoncia"]),
  implantologia: access(["consult_specialty_record","manage_implant_record"]),
  ortodoncia: access(["consult_specialty_record", "manage_specialty_record"], ["ortodoncia"]),
  presupuestos: access([...budgetTools, ...paymentTools], undefined, "La emisión requiere revisión del profesional."),
  pagos: access(paymentTools,undefined,paymentNote),
  aranceles: access(["search_budget_tariffs", operations], ["aranceles"]),
};

export function nizaAccessMap(screen?: unknown) {
  if (screen === undefined || screen === "") return {
    sections: SPEAKDENT_SECTIONS.map(s => ({ screen: s.id, ...SECTION_ACCESS[s.id] })),
    patientTabs: SPEAKDENT_PATIENT_TABS.map(s => ({ screen: s.id, ...PATIENT_ACCESS[s.id] })),
    note: "El acceso depende del rol y de la cuenta activa. Las operaciones clínicas y externas requieren la confirmación correspondiente.",
  };
  const ficha = typeof screen === "string" && /^ficha\s*[:·/]\s*/i.test(screen);
  const section = ficha ? null : resolveSection(screen);
  const tab = resolvePatientTab(ficha ? String(screen).replace(/^ficha\s*[:·/]\s*/i, "") : screen);
  if (section && SECTION_ACCESS[section]) return { screen: section, ...SECTION_ACCESS[section] };
  if (tab && PATIENT_ACCESS[tab]) return { screen: tab, ...PATIENT_ACCESS[tab] };
  return { error: "Pantalla desconocida. Consulta el mapa completo." };
}
