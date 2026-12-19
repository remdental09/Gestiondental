import { SPEAKDENT_PATIENT_TABS, SPEAKDENT_SECTIONS, resolvePatientTab, resolveSection } from "./speakdent-map.ts";

type Access = { tools: string[]; operations?: string[]; note?: string };
const access = (tools: string[], operations?: string[], note?: string): Access => ({ tools, ...(operations ? { operations } : {}), ...(note ? { note } : {}) });
const operations = "manage_clinic_operations";
export const SECTION_ACCESS: Record<string, Access> = {
  Inicio: access(["open_section", "list_agenda", "structure_clinical_evolution", "fill_new_patient_form"]),
  Resumen: access(["open_section", "list_agenda", operations], ["list dashboard"], "Las cifras del panel mensual se consultan en Dashboard."),
  Dashboard: access(["open_section", operations], ["list dashboard"]),
  Pacientes: access(["find_patient", "get_patient_record", "open_patient_record", "fill_new_patient_form", "rename_patient", operations], ["pacientes", "patient_delete"]),
  Agenda: access(["list_agenda", "get_appointment_availability", "create_appointment", "move_app_appointment", "cancel_app_appointment", "set_appointment_status", "create_agenda_block", "remove_agenda_block", "send_appointment_email", "prepare_appointment_whatsapp", operations], ["horarios", "boxes", "profesionales", "correo_agenda"]),
  Controles: access([operations, "list_call_lists"], ["controles", "control_create", "control_update", "control_delete", "contactos", "contact_mark"]),
  Presupuestos: access(["list_patient_budgets", "open_budget_draft", "edit_budget_draft", "save_budget_draft", "prepare_budget_email", "send_budget_email", "output_budget_pdf"], undefined, "La emisión requiere revisión del profesional."),
  Caja: access(["get_cash_status", operations], ["caja", "cash_open", "cash_movement", "cash_void", "cash_close"]),
  Pagos: access(["list_patient_payments", "manage_patient_finance", "register_budget_payment"]),
  "Imagenología recibida": access(["list_received_imaging", "open_received_file", operations], ["bandeja", "inbox_classify", "inbox_assign", "inbox_discard"]),
  "Exámenes y pases": access(["list_received_medical", "open_received_file", operations], ["bandeja", "inbox_classify", "inbox_assign", "inbox_discard"]),
  Aranceles: access(["search_budget_tariffs", operations], ["aranceles", "tariff_price", "tariff_catalog", "tariff_preference", "tariff_custom_create", "tariff_custom_update", "tariff_custom_delete"]),
  Configuración: access(["list_team", operations, "list_local_printers", "print_local_document"], ["perfil", "equipo", "clinica", "numeracion", "boxes", "horarios", "profesionales", "correo_agenda", "resumen_agenda", "enlaces_pago", "conexiones"], "Conectar cuentas requiere autorización del titular en el proveedor. La selección de archivos y la impresión dependen del equipo local."),
  Documentación: access(["list_clinical_documents", "fill_clinical_document", "manage_clinical_document", "list_consent_templates", "print_local_document"], undefined, "Los documentos se revisan antes de emitirlos."),
  Inventario: access([operations], ["inventario", "inventory_item", "inventory_movement"]),
};
export const PATIENT_ACCESS: Record<string, Access> = {
  evoluciones: access(["structure_clinical_evolution", "get_clinical_review_plan", "save_clinical_review", "list_patient_evolutions", "get_evolution", "revise_existing_evolution", "remove_existing_evolution"]),
  historial: access(["get_patient_record", "list_patient_evolutions", "open_patient_record"]),
  odontograma: access(["get_dental_chart", "mark_teeth", "set_tooth_status", "set_tooth_surface"]),
  periodontograma: access(["save_periodontal_exam", "manage_periodontal_reading"]),
  imagenes: access(["list_patient_images", "review_patient_image", "upload_patient_image", "manage_patient_image"], undefined, "Para subir un archivo debe estar disponible en el dispositivo."),
  cadcam: access(["consult_specialty_record", "manage_specialty_record"], ["cadcam"]),
  productos: access(["consult_specialty_record", "manage_specialty_record"], ["productos"]),
  endodoncia: access(["consult_specialty_record", "manage_specialty_record"], ["endodoncia"]),
  implantologia: access(["manage_implant_record"]),
  ortodoncia: access(["consult_specialty_record", "manage_specialty_record"], ["ortodoncia"]),
  presupuestos: access(["list_patient_budgets", "open_budget_draft", "edit_budget_draft", "save_budget_draft", "register_budget_payment"], undefined, "La emisión requiere revisión del profesional."),
  pagos: access(["list_patient_payments", "manage_patient_finance", "register_budget_payment"]),
  aranceles: access(["search_budget_tariffs", operations], ["aranceles"]),
};

export function nizaAccessMap(screen?: unknown) {
  if (screen === undefined || screen === "") return {
    sections: SPEAKDENT_SECTIONS.map(s => ({ screen: s.id, ...SECTION_ACCESS[s.id] })),
    patientTabs: SPEAKDENT_PATIENT_TABS.map(s => ({ screen: s.id, ...PATIENT_ACCESS[s.id] })),
    note: "El acceso depende del rol y de la cuenta activa. Las operaciones clínicas y externas requieren la confirmación correspondiente.",
  };
  const section = resolveSection(screen), tab = resolvePatientTab(screen);
  if (section && SECTION_ACCESS[section]) return { screen: section, ...SECTION_ACCESS[section] };
  if (tab && PATIENT_ACCESS[tab]) return { screen: tab, ...PATIENT_ACCESS[tab] };
  return { error: "Pantalla desconocida. Consulta el mapa completo." };
}
