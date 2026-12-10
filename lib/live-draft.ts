export function liveDraftRevisionError(hasDraft: boolean, saving: boolean, revision: number, expected: unknown): string | null {
  if (!hasDraft) return "No hay un borrador activo.";
  if (saving) return "El borrador se está guardando. Espera el resultado.";
  if (expected !== revision) return "El borrador cambió o falta su revisión. Lee get_current_evolution_draft antes de continuar.";
  return null;
}

/**
 * Respuesta de append_clinical_evolution. Antes decía siempre «Hay un borrador en pantalla…» y quedaba como fallo
 * aunque el borrador recién se hubiera creado (registro de Luis, 9-dic-2026). Ahora distingue los dos casos.
 */
export function liveDraftOutput(draftExisted: boolean): { draftPending: true; saved: false; created: boolean; inProgress?: true; message: string } {
  return draftExisted
    ? { draftPending: true, saved: false, created: false, message: "Ya había un borrador en pantalla y no se reemplazó. Lee get_current_evolution_draft: si es de esta atención, corrígelo con revise_current_draft; si no, pregunta qué hacer con el anterior." }
    : { draftPending: true, saved: false, created: true, inProgress: true, message: "Dejé el borrador en pantalla para que lo revise. Aún no está guardado: léele lo principal y, si dice que lo guardes, usa save_reviewed_evolution." };
}
