/** Operaciones compartidas que el formulario permite a los tres roles clínicos.
 * Evoluciones y presupuestos conservan sus rutas con autoría propia.
 */
const SHARED_WRITES = new Set([
  "update_patient_contact",
  "set_tooth_status",
  "set_tooth_surface",
  "save_periodontal_exam",
]);

export function canUseLiveSharedWrite(role: string, name: string): boolean {
  return (role === "titular" || role === "admin" || role === "dentista") && SHARED_WRITES.has(name);
}

export function liveSharedAuditKind(name: string, result: unknown): string | null {
  if (!SHARED_WRITES.has(name) || !result || typeof result !== "object" || Array.isArray(result)) return null;
  const value = result as Record<string, unknown>;
  return value.saved === true && value.verified === true && !value.error
    ? "niza.clinica." + name : null;
}
