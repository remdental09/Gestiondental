export function liveDraftRevisionError(hasDraft: boolean, saving: boolean, revision: number, expected: unknown): string | null {
  if (!hasDraft) return "No hay un borrador activo.";
  if (saving) return "El borrador se está guardando. Espera el resultado.";
  if (expected !== revision) return "El borrador cambió o falta su revisión. Lee get_current_evolution_draft antes de continuar.";
  return null;
}
