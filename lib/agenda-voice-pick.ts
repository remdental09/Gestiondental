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
export function voiceBoxChoice<T extends { id: number; name: string; enabled: boolean }>(boxes: readonly T[], spoken: unknown, opts: { askToRemember?: boolean } = {}) {
  const active = boxes.filter(box => box.enabled);
  const options = active.map(box => box.name);
  if (!active.length) return { ok: false as const, response: { created: false, error: "No hay boxes habilitados en la configuración de esta clínica. No se guardó la cita.", options } };
  const said = typeof spoken === "string" ? spokenBoxName(spoken) : "";
  const picked = said ? pickByName(active, said) : null;
  if (picked?.item) return { ok: true as const, box: picked.item };
  // «El predeterminado» sin número y sin box configurado: se dice claro que no hay uno guardado (21-dic-2026).
  const onlyDefault = typeof spoken === "string" && spoken.trim() !== "" && !said && DEFAULT_BOX_WORDS.test(foldSpoken(spoken));
  const remember = opts.askToRemember ? " Si dice que es su box de siempre, repite con box y rememberBox=true: queda como su box predeterminado." : "";
  const nextQuestion = (onlyDefault ? "No tienes un box predeterminado guardado. " : "") + (options.length === 1 ? "¿Agendo en " + options[0] + "?" : "¿En qué box agendo? Disponibles en la configuración: " + options.join(", ") + ".");
  return { ok: false as const, response: { created: false, needsBoxSelection: true, options, nextQuestion, message: (said ? "El box indicado no identifica un box habilitado. Pregunta cuál sin guardar." : "Falta elegir el box; pregunta sin guardar.") + " Conserva paciente, día, hora, duración y motivo; con la respuesta llama de inmediato create_appointment con box, sin volver a confirmar." + remember } };
}

/** Palabras con que se pide el box habitual: «el predeterminado», «el de siempre», «por defecto». */
export const DEFAULT_BOX_WORDS = /\b(predeterminad[oa]s?|por defecto|default|de siempre|habitual|de costumbre|mi box)\b/;
const BOX_FILLER = new Set(["el", "la", "de", "del", "predeterminado", "predeterminada", "por", "defecto", "default", "siempre", "habitual", "costumbre", "mi", "su", "mismo", "misma", "numero", "nro", "n", "es", "esta", "en", "que", "usa", "usar", "agenda", "agendalo", "agendala", "ponlo", "ponla", "lo", "y", "ese", "este"]);
/** Quita las palabras de relleno («el predeterminado es el 1» → «1») sin tocar el nombre del box. */
export function spokenBoxName(value: string): string {
  return foldSpoken(value).split(" ").filter(word => word && !BOX_FILLER.has(word)).join(" ");
}
/** ¿El profesional dijo que ese box es su predeterminado? («el predeterminado es el 1», «el de siempre, el 2»). */
export const saysDefaultBox = (value: unknown) => typeof value === "string" && DEFAULT_BOX_WORDS.test(foldSpoken(value));
