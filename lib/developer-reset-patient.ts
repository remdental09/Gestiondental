/**
 * Limpieza controlada de fichas de prueba (solo desarrollador): elimina todo el historial clínico,
 * financiero, documental y de agenda ligado al paciente, conservando intactos sus datos personales
 * (nombre, RUT/documento, fecha de nacimiento, teléfono, correo, dirección y perfil).
 */
export function normalizeResetName(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

export function resetNameMatches(expected: string, provided: string): boolean {
  const left = normalizeResetName(expected);
  const right = normalizeResetName(provided);
  return Boolean(left) && left === right;
}

export type ResetSqlStep = {
  table: string;
  sql: string;
};

/**
 * Orden estricto de limpieza (tablas hijas antes que padres por claves foráneas).
 * Cada consulta recibe (?1 = ownerId, ?2 = patientId).
 */
export const PATIENT_RESET_STEPS: readonly ResetSqlStep[] = [
  // Hijas de evoluciones, pagos, presupuestos, documentos, implantes, imágenes y citas
  { table: "evolution_diagnoses", sql: "DELETE FROM evolution_diagnoses WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "evolution_edits", sql: "DELETE FROM evolution_edits WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "evolution_links", sql: "DELETE FROM evolution_links WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "evolution_pieces", sql: "DELETE FROM evolution_pieces WHERE owner_id = ?1 AND evolution_id IN (SELECT id FROM evolutions WHERE owner_id = ?1 AND patient_id = ?2)" },
  { table: "evolution_authors", sql: "DELETE FROM evolution_authors WHERE owner_id = ?1 AND evolution_id IN (SELECT id FROM evolutions WHERE owner_id = ?1 AND patient_id = ?2)" },
  { table: "audit_note_claims", sql: "DELETE FROM audit_note_claims WHERE owner_id = ?1 AND note_id IN (SELECT id FROM evolutions WHERE owner_id = ?1 AND patient_id = ?2)" },
  { table: "evolution_removals", sql: "DELETE FROM evolution_removals WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "payment_schedule_allocations", sql: "DELETE FROM payment_schedule_allocations WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "payment_schedule_installments", sql: "DELETE FROM payment_schedule_installments WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "payment_schedules", sql: "DELETE FROM payment_schedules WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "payment_adjustments", sql: "DELETE FROM payment_adjustments WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "payment_allocations", sql: "DELETE FROM payment_allocations WHERE owner_id = ?1 AND payment_id IN (SELECT id FROM payments WHERE owner_id = ?1 AND patient_id = ?2)" },
  { table: "payments", sql: "DELETE FROM payments WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "budget_authors", sql: "DELETE FROM budget_authors WHERE owner_id = ?1 AND budget_id IN (SELECT id FROM budgets WHERE owner_id = ?1 AND patient_id = ?2)" },
  { table: "budget_trash", sql: "DELETE FROM budget_trash WHERE owner_id = ?1 AND patient_id = ?2" },
  // Borradores de Niza y su memoria operativa: si no, Niza seguiría «recordando» presupuestos de la ficha limpiada.
  // Estas dos tablas llaman space_id al espacio clínico (el mismo owner_id).
  { table: "budget_drafts", sql: "DELETE FROM budget_drafts WHERE space_id = ?1 AND patient_id = ?2" },
  { table: "budget_operation_context", sql: "DELETE FROM budget_operation_context WHERE space_id = ?1 AND CASE WHEN json_valid(state) THEN json_extract(state, '$.patientId') END = ?2" },
  { table: "consent_signatures", sql: "DELETE FROM consent_signatures WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "implant_periimplant_assessments", sql: "DELETE FROM implant_periimplant_assessments WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "biomedical_products", sql: "DELETE FROM biomedical_products WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "appointment_attendance", sql: "DELETE FROM appointment_attendance WHERE owner_id = ?1 AND source = 'app' AND ref_id IN (SELECT id FROM appointments WHERE owner_id = ?1 AND patient_id = ?2)" },
  { table: "appointment_priorities", sql: "DELETE FROM appointment_priorities WHERE owner_id = ?1 AND source = 'app' AND ref_id IN (SELECT id FROM appointments WHERE owner_id = ?1 AND patient_id = ?2)" },
  { table: "appointment_times", sql: "DELETE FROM appointment_times WHERE owner_id = ?1 AND source = 'app' AND ref_id IN (SELECT id FROM appointments WHERE owner_id = ?1 AND patient_id = ?2)" },
  { table: "appointment_google_events", sql: "DELETE FROM appointment_google_events WHERE owner_id = ?1 AND appointment_id IN (SELECT id FROM appointments WHERE owner_id = ?1 AND patient_id = ?2)" },
  { table: "drive_attachment_files", sql: "DELETE FROM drive_attachment_files WHERE owner_id = ?1 AND image_id IN (SELECT id FROM clinical_images WHERE owner_id = ?1 AND patient_id = ?2)" },

  // Tablas clínicas y de respaldo del paciente
  { table: "evolutions", sql: "DELETE FROM evolutions WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "budgets", sql: "DELETE FROM budgets WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "patient_documents", sql: "DELETE FROM patient_documents WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "implants", sql: "DELETE FROM implants WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "tooth_statuses", sql: "DELETE FROM tooth_statuses WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "periodontal_exams", sql: "DELETE FROM periodontal_exams WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "endodontic_records", sql: "DELETE FROM endodontic_records WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "endodontic_versions", sql: "DELETE FROM endodontic_versions WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "orthodontic_plans", sql: "DELETE FROM orthodontic_plans WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "patient_anamnesis", sql: "DELETE FROM patient_anamnesis WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "patient_alerts", sql: "DELETE FROM patient_alerts WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "patient_controls", sql: "DELETE FROM patient_controls WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "appointments", sql: "DELETE FROM appointments WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "clinical_images", sql: "DELETE FROM clinical_images WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "cadcam_files", sql: "DELETE FROM cadcam_files WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "drive_backups", sql: "DELETE FROM drive_backups WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "drive_mirror_backups", sql: "DELETE FROM drive_mirror_backups WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "drive_md_files", sql: "DELETE FROM drive_md_files WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "drive_backup_drafts", sql: "DELETE FROM drive_backup_drafts WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "drive_backup_failures", sql: "DELETE FROM drive_backup_failures WHERE owner_id = ?1 AND patient_id = ?2" },

  // Desvincular eventos de calendario sincronizados sin borrarlos de la agenda
  { table: "calendar_events", sql: "UPDATE calendar_events SET patient_id = NULL WHERE owner_id = ?1 AND patient_id = ?2" },
];
