/**
 * Qué entra en la copia de Drive de cada ficha. Toda tabla de la base debe estar aquí: o se copia, o se
 * anota por qué no (una prueba falla si aparece una tabla nueva sin decidir).
 *
 * `EXTRA_SOURCES` son las partes que se leen tal como están guardadas (todas sus columnas), así una columna
 * nueva entra sola en la copia. Parámetros de cada consulta: ?1 = espacio (owner_id), ?2 = paciente.
 */
export type ExtraSource = {
  /** Nombre de la parte dentro de la copia (`additional.<key>`). */
  key: string;
  /** Nombre para los avisos. */
  label: string;
  table: string;
  /** Otras tablas que la consulta necesita; si falta alguna, todavía no hay nada que copiar. */
  needs?: string[];
  /** Consulta; `has` dice si una tabla opcional existe. */
  sql: (has: (table: string) => boolean) => string;
  /** Columnas que no son de la ficha: punteros de sincronización o marcas que cambian solas. */
  omit?: string[];
  /** Columnas guardadas como JSON. */
  json?: string[];
};

const own = (table: string, order = "id") => () => `SELECT * FROM ${table} WHERE owner_id = ?1 AND patient_id = ?2 ORDER BY ${order}`;
/** Evoluciones del paciente, incluidas las eliminadas (su autoría y sus piezas siguen siendo historia). */
const evolutionIds = (has: (table: string) => boolean) => "SELECT id FROM evolutions WHERE owner_id = ?1 AND patient_id = ?2"
  + (has("evolution_removals") ? " UNION SELECT evolution_id FROM evolution_removals WHERE owner_id = ?1 AND patient_id = ?2" : "");
const ofAppointments = (table: string, has: (table: string) => boolean) => {
  const parts = ["(source = 'app' AND ref_id IN (SELECT id FROM appointments WHERE owner_id = ?1 AND patient_id = ?2))"];
  if (has("calendar_events")) parts.push("(source = 'cal' AND ref_id IN (SELECT id FROM calendar_events WHERE owner_id = ?1 AND patient_id = ?2))");
  return `SELECT * FROM ${table} WHERE owner_id = ?1 AND (${parts.join(" OR ")}) ORDER BY source, ref_id`;
};

export const EXTRA_SOURCES: ExtraSource[] = [
  { key: "prescriptionReviewReceipts", label: "revisiones farmacológicas de recetas emitidas", table: "prescription_review_receipts", sql: own("prescription_review_receipts"), json: ["alert_counts"] },
  { key: "profile", label: "ficha ampliada", table: "patient_profiles", sql: own("patient_profiles", "patient_id"), omit: ["updated_at"], json: ["data"] },
  { key: "alerts", label: "alertas", table: "patient_alerts", sql: own("patient_alerts"), omit: ["updated_at"] },
  // appointment_id es el enlace con la cita de la agenda (cambia al sincronizar).
  { key: "controls", label: "controles", table: "patient_controls", sql: own("patient_controls"), omit: ["updated_at", "appointment_id"] },
  { key: "diagnoses", label: "diagnósticos", table: "evolution_diagnoses", sql: own("evolution_diagnoses") },
  { key: "evolutionEdits", label: "correcciones de evoluciones", table: "evolution_edits", sql: own("evolution_edits") },
  { key: "removedEvolutions", label: "evoluciones eliminadas", table: "evolution_removals", sql: own("evolution_removals"), omit: ["request_id"], json: ["diagnoses"] },
  { key: "evolutionLinks", label: "vínculos de evoluciones", table: "evolution_links", sql: own("evolution_links", "evolution_id, kind, ref") },
  {
    key: "evolutionPieces", label: "piezas de las evoluciones", table: "evolution_pieces", needs: ["evolutions"], omit: ["updated_at"], json: ["pieces"],
    sql: has => `SELECT * FROM evolution_pieces WHERE owner_id = ?1 AND evolution_id IN (${evolutionIds(has)}) ORDER BY evolution_id`,
  },
  {
    key: "evolutionAuthors", label: "autoría de las evoluciones", table: "evolution_authors", needs: ["evolutions"], omit: ["author_id"],
    sql: has => `SELECT * FROM evolution_authors WHERE owner_id = ?1 AND evolution_id IN (${evolutionIds(has)}) ORDER BY evolution_id`,
  },
  {
    key: "budgetAuthors", label: "autoría de los presupuestos", table: "budget_authors", needs: ["budgets"], omit: ["author_id"],
    sql: () => "SELECT * FROM budget_authors WHERE owner_id = ?1 AND budget_id IN (SELECT id FROM budgets WHERE owner_id = ?1 AND patient_id = ?2) ORDER BY budget_id",
  },
  { key: "payments", label: "pagos", table: "payments", sql: own("payments"), omit: ["request_id"] },
  { key: "paymentAdjustments", label: "correcciones y anulaciones de pagos", table: "payment_adjustments", sql: own("payment_adjustments", "created_at, id"), json: ["before_json", "after_json"] },
  {
    key: "paymentAllocations", label: "abonos por prestación", table: "payment_allocations", needs: ["payments"],
    sql: () => "SELECT * FROM payment_allocations WHERE owner_id = ?1 AND payment_id IN (SELECT id FROM payments WHERE owner_id = ?1 AND patient_id = ?2) ORDER BY id",
  },
  {
    key: "paymentSchedules", label: "planes de cuotas", table: "payment_schedules",
    sql: () => "SELECT * FROM payment_schedules WHERE owner_id = ?1 AND patient_id = ?2 ORDER BY created_at, id",
  },
  {
    key: "paymentScheduleInstallments", label: "cuotas planificadas", table: "payment_schedule_installments", needs: ["payment_schedules"],
    sql: () => "SELECT * FROM payment_schedule_installments WHERE owner_id = ?1 AND patient_id = ?2 ORDER BY schedule_id, number",
  },
  {
    key: "paymentScheduleAllocations", label: "abonos aplicados a cuotas", table: "payment_schedule_allocations", needs: ["payments", "payment_schedules"],
    sql: () => "SELECT * FROM payment_schedule_allocations WHERE owner_id = ?1 AND patient_id = ?2 ORDER BY created_at, id",
  },
  { key: "endodontics", label: "endodoncia", table: "endodontic_records", sql: own("endodontic_records", "patient_id"), omit: ["updated_at"], json: ["data"] },
  { key: "periimplantAssessments", label: "controles periimplantarios", table: "implant_periimplant_assessments", needs: ["implants"], sql: own("implant_periimplant_assessments", "exam_date, id"), omit: ["id", "owner_id", "patient_id", "created_at"], json: ["sites"] },
  {
    // Cada guardado deja una versión; se copia la última de cada día, que es la que la aplicación muestra por fecha.
    key: "endodonticHistory", label: "historial de endodoncia", table: "endodontic_versions", omit: ["id", "saved_at"], json: ["data"],
    sql: () => "SELECT * FROM endodontic_versions WHERE id IN (SELECT MAX(id) FROM endodontic_versions WHERE owner_id = ?1 AND patient_id = ?2 GROUP BY day) ORDER BY day",
  },
  { key: "orthodontics", label: "ortodoncia", table: "orthodontic_plans", sql: own("orthodontic_plans", "patient_id"), omit: ["updated_at"], json: ["data"] },
  // Lo demás de cada cita (día, hora y motivo ya van en «appointments»).
  { key: "appointmentDetails", label: "citas", table: "appointments", sql: own("appointments"), omit: ["day", "time", "reason", "created_at"] },
  {
    key: "calendarEvents", label: "citas de la agenda", table: "calendar_events",
    sql: () => "SELECT * FROM calendar_events WHERE owner_id = ?1 AND patient_id = ?2 ORDER BY start_at, id",
    omit: ["calendar_id", "google_event_id", "html_link", "imported_at", "source_updated_at", "needs_patient"],
  },
  { key: "attendance", label: "asistencia", table: "appointment_attendance", needs: ["appointments"], omit: ["updated_at"], sql: has => ofAppointments("appointment_attendance", has) },
  { key: "attendanceTimes", label: "horas de llegada y atención", table: "appointment_times", needs: ["appointments"], omit: ["updated_at"], sql: has => ofAppointments("appointment_times", has) },
  { key: "priorities", label: "citas prioritarias", table: "appointment_priorities", needs: ["appointments"], omit: ["updated_at"], sql: has => ofAppointments("appointment_priorities", has) },
];

/** Tablas que la copia arma con su propio formato (ver `getDriveSnapshot`). */
export const CORE_TABLES = [
  "patients", "patient_addresses", "patient_anamnesis", "evolutions", "budgets", "appointments", "periodontal_exams",
  "tooth_statuses", "clinical_images", "patient_documents", "consent_signatures", "biomedical_products", "implants",
];

const BACKUP_OWN = "estado de la propia copia en Drive";
const SYNC = "sincronización con Google; no es parte de la ficha";
const SETTINGS = "configuración de la clínica o de la cuenta, no de un paciente";
const SYSTEM = "registro interno del sistema";
const CREDENTIALS = "cuentas y accesos: ninguna llave sale a Drive";
const AGENDA = "gestión de la agenda y avisos, con enlaces de un solo uso; la asistencia sí se copia";

export const NOT_IN_PATIENT_COPY: Record<string, string> = {
  niza_chat_conversations: "conversaciones privadas del profesional; no forman parte de la ficha de un paciente",
  niza_chat_turns: "mensajes privados de Niza; no pertenecen al respaldo de una ficha individual",
  niza_chat_audio: "audio privado de los mensajes hablados a Niza; no pertenece al respaldo de una ficha individual",
  niza_allocation_pool: "fondo técnico de minutos de Niza, ajeno a las fichas de pacientes",
  niza_allocations: "saldo personal de voz de cada cuenta, ajeno a las fichas de pacientes",
  niza_allocation_sessions: "registro técnico de consumo de voz por cuenta, sin contenido clínico",
  budget_drafts: "borradores de presupuesto aún sin guardar, privados de cada profesional; al guardarse pasan a budgets, que sí se respalda",
  budget_operation_context: "memoria operativa técnica de Niza (último borrador y folio trabajados), sin contenido clínico",
  niza_voice_settings: "configuración técnica del modelo de voz de Niza, ajena a las fichas de pacientes",
  niza_voice_events: "registro técnico de conexiones de voz (modelo, código, latencia), sin contenido clínico",
  budget_creation_requests: "registro interno de idempotencia de creación de presupuestos; conserva únicamente identificadores",
  budget_verifications: "índice interno de verificación de presupuestos con tokens de acceso público; no se exportan las llaves ni se altera el respaldo clínico",
  budget_mail_deliveries: "registro interno de idempotencia de correo de presupuestos, no es contenido clínico ni credenciales",
  budget_protocols: SETTINGS, // plantillas personales genéricas, no son parte de una ficha
  tariff_adjustments: SETTINGS, // reajustes del arancel personal (para deshacer); no son parte de una ficha
  tariff_preferences: SETTINGS, // favoritos y unidades personales; no forman parte de la ficha de un paciente
  drive_backups: BACKUP_OWN, drive_mirror_backups: BACKUP_OWN, drive_attachment_files: BACKUP_OWN, drive_md_files: BACKUP_OWN,
  drive_backup_cursor: BACKUP_OWN, drive_backup_drafts: BACKUP_OWN, drive_backup_failures: BACKUP_OWN, backup_runs: BACKUP_OWN, backup_heartbeat: BACKUP_OWN,
  agenda_block_google_sync: SYNC, appointment_google_events: SYNC, google_pending_writes: SYNC, google_calendar_sync: SYNC, google_calendar_cursor: SYNC, calendar_choices: SYNC,
  calendar_event_hints: "teléfonos y correos leídos de Google Calendar para reconocer al paciente",
  appointment_confirmations: AGENDA, appointment_reminders: AGENDA, appointment_whatsapp_links: AGENDA,
  intake_receipt_mails: "acuses de recibo por correo de los preingresos; sin datos clínicos",
  reminders: "recordatorios personales del profesional (su agenda de pendientes), no son parte de la ficha",
  waitlist_entries: "lista de espera de la agenda",
  budget_trash: "presupuestos eliminados: se pueden restaurar 30 días y después se borran",
  call_contacts: "marcas de «a quién llamar», sin datos clínicos",
  patient_intake_links: "preingreso ya traspasado a la ficha",
  cadcam_files: "escaneos y diseños 3D (STL, PLY, exocad…): archivos pesados que viven en el almacenamiento y no se copian a Drive; se descargan desde la pestaña CAD/CAM",
  cadcam_drive_folders: "carpetas que la app creó en el Drive del profesional para el CAD/CAM; es un índice interno, no datos de la ficha",
  report_inbox_senders: "correos adicionales autorizados para reenviar informes; dependen de la cuenta y no pertenecen a ninguna ficha",
  report_inbox: "informes recibidos por correo aún sin asignar a un paciente; al guardarlos en una ficha pasan a sus imágenes, que sí se copian",
  patient_intake_public_links: SETTINGS,
  dictation_feedback: "registro para mejorar el dictado; la nota confirmada va en la evolución",
  personal_glossary: "palabras que cada usuario enseñó a su dictado; sin datos de pacientes", personal_glossary_settings: SETTINGS,
  audit_note_claims: "cálculo derivado de las evoluciones",
  audit_decisions: SETTINGS, agenda_blocks: SETTINGS, box_schedules: SETTINGS, treatment_boxes: SETTINGS, treatment_boxes_seeded: SETTINGS,
  professionals: SETTINGS, professionals_seeded: SETTINGS, professional_document_settings: SETTINGS, professional_payment_links: SETTINGS, professional_registrations: SETTINGS,
  clinician_profiles: SETTINGS, clinic_members: SETTINGS, clinic_settings: SETTINGS, owner_prefs: SETTINGS, budget_formats: SETTINGS,
  custom_prestaciones: SETTINGS, hidden_prestaciones: SETTINGS, prestacion_names: SETTINGS, prestacion_prices: SETTINGS, import_header_mappings: SETTINGS,
  signature_history: "firma del profesional, no del paciente", signature_unlock: CREDENTIALS,
  clinic_inventory_items: "inventario general de la clínica, no pertenece a una ficha", clinic_inventory_movements: "movimientos de inventario de la clínica, no pertenecen a una ficha",
  cash_sessions: "caja de la clínica", cash_movements: "caja de la clínica", finance_payment_audit: "bitácora financiera administrativa de la clínica; requiere respaldo separado del expediente", agenda_digest: SYSTEM, space_quotas: SYSTEM, appointment_priority_mails: SYSTEM,
  pharmacology_regimens: "pautas de referencia globales y su revisión clínica; no pertenecen a una ficha de paciente",
  pharmacology_validation_events: "revisión global de referencias farmacológicas, sin datos de pacientes; no pertenece a la ficha",
  visit_usage_daily: "métricas globales de uso sin identidad ni contenido clínico",
  niza_expression_signals: "indicadores temporales de estilo del profesional. La evolución confirmada se respalda en evolutions",
  niza_sideband_watch: "preferencia técnica de desarrollador para observar la conexión de voz, sin datos clínicos",
  niza_sideband_returns: "reserva temporal de devolución de un comprobante, sin documentos ni datos clínicos",
  niza_tasks: "registro técnico temporal de órdenes, solo estados y huellas, sin argumentos ni datos clínicos",
  niza_task_sessions: "vínculo temporal entre una sesión de voz y su cuenta, sin contenido clínico",
  niza_engine_health: "mediciones técnicas temporales de motores sin datos clínicos",
  niza_operations: "diagnóstico técnico temporal de Niza, sin información de pacientes ni contenido clínico",
  niza_release_metrics: "métricas técnicas de versiones de Niza, sin información clínica, con retención propia",
  niza_incident_daily: "contadores técnicos globales sin datos clínicos; no pertenecen a una ficha",
  live_session_guard: "reserva técnica de voz por cuenta; no pertenece a una ficha y no debe restaurarse desde Drive",
  live_session_efficiency: "métricas técnicas de voz por cuenta, sin datos clínicos; no pertenecen a una ficha",
  _gd_migrations: SYSTEM, live_session_usage: SYSTEM, account_events: SYSTEM, ai_usage: SYSTEM, audio_transcription_leases: SYSTEM, audio_recovery_cancellations: SYSTEM, app_users: CREDENTIALS, auth_rate_limits: CREDENTIALS, auth_sessions: CREDENTIALS, auth_passkeys: CREDENTIALS, auth_passkey_challenges: CREDENTIALS,
  contact_messages: "mensajes del formulario de contacto", cron_health: SYSTEM, cron_rotation: SYSTEM, dictation_health_daily: SYSTEM,
  google_calendar_connections: CREDENTIALS, google_drive_connections: CREDENTIALS, google_drive_mirrors: CREDENTIALS, mail_senders: CREDENTIALS,
};
