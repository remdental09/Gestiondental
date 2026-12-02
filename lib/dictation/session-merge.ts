/**
 * Suma un dictado nuevo a una atención (sesión) ya guardada, sin reemplazar nada de lo anterior.
 * Una sesión puede durar 3 o 4 horas y dictarse en varios momentos: lo ya guardado se conserva tal cual y lo nuevo
 * se agrega en la misma sección («Procedimientos realizados» con «Procedimientos realizados», etc.). Las líneas que
 * ya estaban (repetidas al volver a dictar) no se duplican; lo demás lo contextualiza la IA al redactar lo nuevo.
 * Función pura: el servidor guarda el resultado con `updateEvolution`, que conserva el texto anterior en su historial.
 */

type Block = { heading: string | null; lines: string[] };

const norm = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Un encabezado de sección es una línea corta, sin puntuación de frase, que abre un bloque de varias líneas. */
const looksLikeHeading = (line: string) => /^[\p{L}][^.:;!?]{2,70}$/u.test(line.trim()) || /^[\p{L}][^.;!?]{2,70}:$/u.test(line.trim());
const headingKey = (heading: string) => norm(heading.replace(/:\s*$/, ""));

function parse(body: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of body.replace(/\r\n/g, "\n").trim().split(/\n{2,}/)) {
    const lines = raw.split("\n").map((line) => line.replace(/\s+$/, "")).filter((line, index, all) => line.trim() !== "" || index < all.length - 1);
    const clean = lines.filter((line) => line.trim() !== "");
    if (!clean.length) continue;
    if (clean.length > 1 && looksLikeHeading(clean[0])) blocks.push({ heading: clean[0].trim(), lines: clean.slice(1) });
    else blocks.push({ heading: null, lines: clean });
  }
  return blocks;
}

const TAIL = new Set(["transcripcion completa"]);

/**
 * @param existing  texto ya guardado de la atención (se conserva íntegro).
 * @param added     texto redactado a partir de lo dictado ahora.
 * @returns el texto de la atención con lo nuevo sumado al final de cada sección.
 */
export function mergeIntoSession(existing: string, added: string): string {
  const base = parse(existing);
  const extra = parse(added);
  if (!extra.length) return existing.trim();
  if (!base.length) return added.trim();
  const seen = new Set(base.flatMap((block) => block.lines.map(norm)).filter(Boolean));
  const fresh = (block: Block) => block.lines.filter((line) => {
    const key = norm(line);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const result = base.map((block) => ({ heading: block.heading, lines: [...block.lines] }));
  const tailAt = () => result.findIndex((block) => block.heading !== null && TAIL.has(headingKey(block.heading)));
  for (const block of extra) {
    const lines = fresh(block);
    if (!lines.length) continue;
    const target = block.heading === null
      ? result.find((candidate) => candidate.heading === null)
      : result.find((candidate) => candidate.heading !== null && headingKey(candidate.heading) === headingKey(block.heading!));
    if (target) { target.lines.push(...lines); continue; }
    const created: Block = { heading: block.heading, lines };
    const tail = tailAt();
    if (tail >= 0) result.splice(tail, 0, created); else result.push(created);
  }
  return result.map((block) => [...(block.heading ? [block.heading] : []), ...block.lines].join("\n")).join("\n\n").trim().slice(0, 30000);
}

/** Etiqueta de una atención para mostrarla al rectificar: «01-12-2026 · 20:58 h». */
export function sessionLabel(note: { clinicalDate?: string; date?: string; recordedAt?: string }, timeZone = "America/Santiago"): string {
  const iso = note.clinicalDate ?? (note.date ? note.date.split("-").reverse().join("-") : "");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split("-").reverse().join("-") : "";
  let time = "";
  if (note.recordedAt) {
    const parsed = new Date(note.recordedAt);
    if (!Number.isNaN(parsed.getTime())) time = new Intl.DateTimeFormat("es-CL", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false }).format(parsed);
  }
  return [date, time ? `${time} h` : ""].filter(Boolean).join(" · ");
}
