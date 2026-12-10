import { PATIENT_RESET_STEPS, type ResetSqlStep } from "./developer-reset-patient.ts";

/**
 * Eliminación definitiva de un paciente (p. ej. fichas de simulación). Primero las cuotas y
 * calendarios de pago (que apuntan a pagos), luego todo lo que limpia la ficha de pruebas y al final
 * los datos propios del paciente. Cada consulta recibe (?1 = ownerId, ?2 = patientId).
 */
export const PATIENT_DELETE_STEPS: readonly ResetSqlStep[] = [
  { table: "payment_schedule_allocations", sql: "DELETE FROM payment_schedule_allocations WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "payment_schedule_installments", sql: "DELETE FROM payment_schedule_installments WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "payment_schedules", sql: "DELETE FROM payment_schedules WHERE owner_id = ?1 AND patient_id = ?2" },
  ...PATIENT_RESET_STEPS,
  { table: "patient_profiles", sql: "DELETE FROM patient_profiles WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "patient_addresses", sql: "DELETE FROM patient_addresses WHERE owner_id = ?1 AND patient_id = ?2" },
  { table: "patient_intake_links", sql: "UPDATE patient_intake_links SET patient_id = NULL WHERE owner_id = ?1 AND patient_id = ?2" },
];

/** Último paso, aparte porque no se ignora si falla: la fila del paciente. */
export const PATIENT_ROW_DELETE_SQL = "DELETE FROM patients WHERE owner_id = ?1 AND id = ?2";
