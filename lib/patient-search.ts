/**
 * Búsqueda de pacientes del buscador fijo de la cabecera: por nombre (sin importar tildes ni mayúsculas),
 * documento (RUT o pasaporte, con o sin puntos, guion o espacios) o teléfono. Solo mira las fichas que la cuenta ya cargó.
 */
export type SearchablePatient = { id: number; name: string; rut?: string; phone?: string };

export const RECENT_PATIENTS_KEY = "gd-recent-patients";

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es-CL").replace(/\s+/g, " ").trim();
const compact = (text: string) => fold(text).replace(/[^a-z0-9]/g, "");

/** Pacientes que calzan con todo lo escrito; primero los que empiezan así y luego por nombre. */
export function searchPatients<P extends SearchablePatient>(patients: readonly P[], query: string, limit = 8): P[] {
  const typed = fold(query);
  if (!typed) return [];
  // Un RUT o teléfono escrito con espacios, puntos o guion se compara como una sola cadena.
  const numeric = /^\+?[\d\s.()-]+[\dk]?$/.test(typed) && typed.replace(/\D/g, "").length >= 3;
  const words = numeric ? [compact(typed)] : typed.split(" ");
  const found: { patient: P; rank: number; name: string }[] = [];
  for (const patient of patients) {
    const name = fold(patient.name);
    const nameWords = name.split(" ");
    const document = compact(patient.rut ?? "");
    const phone = (patient.phone ?? "").replace(/\D/g, "");
    // Un pasaporte escrito con espacios («AB 123 456») se compara también como una sola cadena.
    const whole = compact(typed);
    const byWholeDocument = !numeric && words.length > 1 && /\d/.test(whole) && whole.length >= 4 && document.includes(whole);
    const matches = byWholeDocument || words.every(word => {
      const bare = compact(word);
      if (name.includes(word)) return true;
      if (!/\d/.test(bare)) return false;
      return document.includes(bare) || (bare.length >= 6 && /^\d+$/.test(bare) && phone.includes(bare));
    });
    if (!matches) continue;
    const rank = name.startsWith(typed) ? 0 : words.every(word => nameWords.some(part => part.startsWith(word))) ? 1 : 2;
    found.push({ patient, rank, name });
  }
  return found.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, "es-CL")).slice(0, limit).map(item => item.patient);
}

export const MAX_RECENT_PATIENTS = 5;

export function parseRecentPatientIds(serialized: string | null): number[] {
  try {
    const saved = JSON.parse(serialized || "[]");
    return Array.isArray(saved)
      ? saved.filter((id): id is number => Number.isSafeInteger(id)).slice(0, MAX_RECENT_PATIENTS)
      : [];
  } catch { return []; }
}

/** Deja la ficha recién abierta al principio de las recientes (solo se guardan los identificadores). */
export const rememberPatient = (recent: readonly number[], id: number): number[] =>
  id > 0 ? [id, ...recent.filter(item => item !== id)].slice(0, MAX_RECENT_PATIENTS) : [...recent];

/** ¿La tecla pide abrir el buscador? ⌘K en Mac, Ctrl K en el resto, o «/» fuera de un campo de texto. */
export function isSearchShortcut(event: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }, context: { mac: boolean; typing: boolean }): boolean {
  if (event.altKey) return false;
  // En Mac, Ctrl K dentro de un texto borra hasta el final de la línea: allí solo vale ⌘K.
  if (event.key.toLowerCase() === "k" && !event.shiftKey) return context.mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  return event.key === "/" && !context.typing && !event.metaKey && !event.ctrlKey;
}
