/**
 * Pieza elegida en el odontograma. Vive fuera del componente porque al cambiar de pestaña (o de fecha) el odontograma se vuelve
 * a montar y volvía a la 3.6 sin que nadie la hubiera elegido. Solo en memoria y solo de la última ficha: no se guarda nada.
 */
let chosen: { patientId: number; tooth: number } | null = null;

export function rememberTooth(patientId: number | undefined, tooth: number | null) {
  if (tooth === null) chosen = null;
  else if (patientId) chosen = { patientId, tooth };
}
export const chosenTooth = (patientId: number | undefined): number | null => patientId && chosen?.patientId === patientId ? chosen.tooth : null;

let lastFocus: number | undefined;
/** Una navegación ya atendida no vuelve a mandar al volver a la pestaña si después se eligió otra pieza. */
export function focusSuperseded(patientId: number | undefined, tooth: number, nonce: number | undefined): boolean {
  const seen = nonce !== undefined && nonce === lastFocus;
  lastFocus = nonce;
  const now = chosenTooth(patientId);
  return seen && now !== null && now !== tooth;
}
