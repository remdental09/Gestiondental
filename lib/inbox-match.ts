/** A qué ficha podría ir un archivo recibido. Solo sugiere: el profesional confirma. */
import { bestStoredNameMatches } from "../app/patient-identity.ts";
import { normalizeRut, validRut } from "./dictation/patient-check.ts";

export type InboxSuggestion<T> = { matches: T[]; by: "rut" | "nombre"; /** El nombre coincide pero el RUT del documento es otro. */ conflict: boolean };

/** Primero el RUT (si es válido); si no calza con ninguna ficha, el nombre. */
export function suggestPatients<T extends { name: string; rut?: string | null }>(name: string, rut: string, patients: readonly T[]): InboxSuggestion<T> {
  const wanted = validRut(rut) ? normalizeRut(rut) : "";
  if (wanted) {
    const byRut = patients.filter(patient => normalizeRut(patient.rut ?? "") === wanted);
    if (byRut.length) return { matches: byRut, by: "rut", conflict: false };
  }
  const matches = name ? bestStoredNameMatches(name, [...patients]) : [];
  const conflict = !!wanted && matches.some(patient => validRut(patient.rut ?? "") && normalizeRut(patient.rut ?? "") !== wanted);
  return { matches, by: "nombre", conflict };
}

/** Se preselecciona solo si hay una única ficha y nada la contradice. */
export const preselected = <T extends { id: number }>(suggestion: InboxSuggestion<T>): number | "" => suggestion.matches.length === 1 && !suggestion.conflict ? suggestion.matches[0].id : "";
