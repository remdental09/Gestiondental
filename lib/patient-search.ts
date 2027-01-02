/**
 * Búsqueda de pacientes del buscador fijo de la cabecera: por nombre (sin importar tildes ni mayúsculas),
 * documento (RUT o pasaporte, con o sin puntos, guion o espacios) o teléfono. Solo mira las fichas que la cuenta ya cargó.
 */
export type SearchablePatient = { id: number; name: string; rut?: string; phone?: string };

export const RECENT_PATIENTS_KEY = "gd-recent-patients";

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
const compact = (text: string) => fold(text).replace(/[^a-z0-9]/g, "");

const byName = new Intl.Collator("es-CL");
type Match<P> = { patient: P; rank: number; name: string };
const byRank = (a: Match<unknown>, b: Match<unknown>) => a.rank - b.rank || byName.compare(a.name, b.name);

/** Pacientes que calzan con todo lo escrito; primero los que empiezan así y luego por nombre. */
export function searchPatients<P extends SearchablePatient>(patients: readonly P[], query: string, limit = 8): P[] {
  const typed = fold(query);
  if (!typed || limit === 0) return [];
  // Una sola normalización por consulta. Un RUT o teléfono separado se compara completo.
  const whole = compact(typed);
  const numeric = /^\+?[\d\s.()-]+[\dk]?$/.test(typed) && typed.replace(/\D/g, "").length >= 3;
  const words = (numeric ? [whole] : typed.split(" ")).map(word => {
    const bare = compact(word);
    return { word, bare, document: /\d/.test(bare), phone: /^\d{6,}$/.test(bare) };
  });
  const needsDocument = words.some(w => w.document);
  const needsPhone = words.some(w => w.phone);
  // Un pasaporte escrito con espacios se compara también como una sola cadena.
  const passport = words.length > 1 && needsDocument && whole.length >= 4;
  const found: Match<P>[] = [];
  for (const patient of patients) {
    const name = fold(patient.name);
    const document = needsDocument ? compact(patient.rut ?? "") : "";
    const phone = needsPhone ? (patient.phone ?? "").replace(/\D/g, "") : "";
    if (!(passport && document.includes(whole)) && !words.every(w =>
      name.includes(w.word) || (w.document && document.includes(w.bare)) || (w.phone && phone.includes(w.bare))
    )) continue;
    const rank = name.startsWith(typed) ? 0 : words.every(w => name.startsWith(w.word) || name.includes(" " + w.word)) ? 1 : 2;
    found.push({ patient, rank, name });
    // El orden estable conserva el desempate por posición de entrada. Ninguna fila
    // debajo del corte podrá volver a las primeras K al agregar más coincidencias.
    if (limit > 0 && Number.isInteger(limit) && found.length === 2 * limit) {
      found.sort(byRank);
      found.length = limit;
    }
  }
  return found.sort(byRank).slice(0, limit).map(item => item.patient);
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
