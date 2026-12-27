/** `/api/clinical?paciente=ID` trae una sola ficha (`onlyPatient`). Se reemplaza lo de ese paciente y no se toca lo demás. */
type Row = { id: number };
type Owned = Row & { patientId: number };

/** La ficha pedida o una carga completa (servidor anterior durante una publicación). Otra ficha nunca vale. */
export function assertPatientLoad(data: { onlyPatient?: number; patients: Row[] }, patientId: number) {
  if (data.onlyPatient !== undefined && (data.onlyPatient !== patientId || data.patients.some(row => row.id !== patientId)))
    throw new Error("Se recibió otra ficha. Verifica el paciente antes de guardar.");
}

/** Reemplaza las filas del paciente, conserva las de los demás y mantiene el orden de la carga completa. */
export function replaceOwned<T extends Owned>(all: T[], patientId: number, fresh: T[], order: (a: T, b: T) => number): T[] {
  return [...fresh, ...all.filter(row => row.patientId !== patientId)].sort(order);
}

/** Conserva lo que la lectura de una ficha no trae (dirección, perfil, duración de la cita). */
export function keepKnown<T extends Row>(all: T[], fresh: T[]): T[] {
  const known = new Map(all.map(row => [row.id, row]));
  return fresh.map(row => ({ ...known.get(row.id), ...row }));
}
