import { normalizePatientName } from "../app/patient-identity.ts";
import { phoneticKey } from "./patient-fuzzy.ts";

// Manos libres Android: con el nombre basta cuando hay una sola ficha (25-dic-2026). El RUT o la fecha de nacimiento
// solo se piden si el nombre no distingue dos fichas; el profesional no los sabe de memoria.
type Named = { name: string; birthDate?: string | null };
const words = (value: string) => normalizePatientName(value).split(" ").filter(Boolean);
const sound = (value: string) => words(value).map(phoneticKey).join(" ");

/** Cada palabra dicha está en el nombre guardado, igual o con el mismo sonido (Pérez/Peres, no Mario/María). */
export function saysPatientName(said: string, stored: string): boolean {
  const free = words(stored).map(phoneticKey), spoken = words(said).map(phoneticKey);
  return spoken.length > 0 && spoken.every(word => {
    const at = free.indexOf(word);
    if (at < 0) return false;
    free.splice(at, 1);
    return true;
  });
}

/** El nombre completo exacto manda. Uno abreviado no debe ocultar otras fichas que también lo llevan. */
export function androidNameMatches<T extends Named>(said: string, patients: T[], found: T[]): T[] {
  const exact = patients.filter(row => normalizePatientName(row.name) === normalizePatientName(said));
  if (exact.length && words(said).length >= 3) return exact;
  const sure = patients.filter(row => saysPatientName(said, row.name));
  return sure.length ? sure : found;
}

const spokenDate = (value: string) => value.split("-").reverse().join("/");

/** Pregunta corta para elegir la ficha: por nombre si alcanza, si no por fecha de nacimiento ya guardada. */
export function androidPatientQuestion(matches: Named[]): { nextQuestion: string; message: string } {
  const byName = "Con la respuesta repite find_patient con ese nombre tal como figura. No pidas RUT ni fecha de nacimiento, no elijas por la pantalla y conserva el relato.";
  if (matches.length === 1) return { nextQuestion: `¿Te refieres a ${matches[0].name}?`, message: byName };
  // Repetir el nombre debe dejar una sola ficha; si no, la pregunta se repetiría sin salida.
  const separable = matches.every(row => {
    const others = matches.filter(other => other !== row);
    return others.every(other => sound(other.name) !== sound(row.name)) &&
      (words(row.name).length >= 3 || others.every(other => !saysPatientName(row.name, other.name)));
  });
  if (matches.length > 3) return separable
    ? { nextQuestion: "Hay varias fichas con ese nombre. ¿Me dices los dos apellidos?", message: byName }
    : { nextQuestion: "Hay varias fichas con ese nombre. ¿Me dices el nombre completo o el RUT?", message: "Repite find_patient con lo que diga y conserva el relato. No elijas por la pantalla." };
  if (separable) return { nextQuestion: `¿Cuál es: ${matches.map(row => row.name).join(" o ")}?`, message: byName };
  const dates = matches.map(row => row.birthDate ?? "");
  if (dates.every(date => /^\d{4}-\d{2}-\d{2}$/.test(date)) && new Set(dates).size === dates.length) return {
    nextQuestion: `¿Cuál es: ${matches.map(row => `${row.name}, nacimiento ${spokenDate(row.birthDate!)}`).join(" o ")}?`,
    message: "Con la respuesta repite find_patient con el nombre y esa fecha en formato nombre | AAAA-MM-DD. No elijas por la pantalla y conserva el relato.",
  };
  return { nextQuestion: "Hay más de una ficha con ese nombre. ¿Me dices el RUT o la fecha de nacimiento?",
    message: "Repite find_patient con el RUT indicado o con el nombre y la fecha dictada en formato nombre | AAAA-MM-DD. No elijas por la pantalla y conserva el relato." };
}
