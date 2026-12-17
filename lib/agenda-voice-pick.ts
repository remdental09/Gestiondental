/** Box y profesional dichos por voz al agendar o mover con Niza (14-dic-2026, Luis: «agenda completa por voz»).
 * «box dos», «el 2», «Box 2» → el box «Box 2»; «la doctora Pérez», «Pérez» → la profesional «Ana Pérez».
 * Si no calza ninguno, o calza más de uno, no se elige en silencio: se devuelven las opciones para preguntar.
 */
const NUMBERS: Record<string, string> = { uno: "1", una: "1", dos: "2", tres: "3", cuatro: "4", cinco: "5", seis: "6", siete: "7", ocho: "8", nueve: "9", diez: "10" };
const TITLES = new Set(["dr", "dra", "doctor", "doctora", "el", "la", "con", "box", "sala", "sillon", "de", "del"]);

export function foldSpoken(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
    .split(" ").map(word => NUMBERS[word] ?? word).join(" ");
}
const words = (value: string) => foldSpoken(value).split(" ").filter(word => word && !TITLES.has(word));

export type Pick<T> = { item: T } | { item: null; options: string[]; ambiguous: boolean };

/** Elige por nombre dicho: igual (sin tildes ni mayúsculas) o con todas las palabras dichas dentro del nombre. */
export function pickByName<T extends { name: string }>(list: readonly T[], spoken: string): Pick<T> {
  const said = foldSpoken(spoken);
  const exact = list.filter(item => foldSpoken(item.name) === said);
  if (exact.length === 1) return { item: exact[0] };
  const wanted = words(spoken);
  const partial = wanted.length ? list.filter(item => { const have = words(item.name); return wanted.every(word => have.includes(word)); }) : [];
  if (partial.length === 1) return { item: partial[0] };
  return { item: null, options: list.map(item => item.name), ambiguous: partial.length > 1 || exact.length > 1 };
}

/** Selección de box para Niza: incluso con uno solo se pide que el profesional lo elija.
 * No confundir la ausencia de box con autorización para guardar sin box. */
export function voiceBoxChoice<T extends { id: number; name: string; enabled: boolean }>(boxes: readonly T[], spoken: unknown) {
  const active = boxes.filter(box => box.enabled);
  const options = active.map(box => box.name);
  if (!active.length) return { ok: false as const, response: { created: false, error: "No hay boxes habilitados en la configuración de esta clínica. No se guardó la cita.", options } };
  const said = typeof spoken === "string" ? spoken.trim() : "";
  const picked = said ? pickByName(active, said) : null;
  if (picked?.item) return { ok: true as const, box: picked.item };
  const nextQuestion = options.length === 1 ? "¿Agendo en " + options[0] + "?" : "¿En qué box agendo? Disponibles en la configuración: " + options.join(", ") + ".";
  return { ok: false as const, response: { created: false, needsBoxSelection: true, options, nextQuestion, message: said ? "El box indicado no identifica un box habilitado. Pregunta cuál sin guardar." : "Falta elegir el box; pregunta sin guardar." } };
}
