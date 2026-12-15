/**
 * Glosario personal del dictado: cada usuario (dentista, asistente, cualquier clínica) enseña a SU dictado las palabras
 * que el transcriptor le oye mal. Cuando corrige a mano lo mismo dos veces («vidrio y nómero» → «vidrio ionómero»),
 * la próxima vez se corrige solo y queda marcado en «Texto corregido» como «tu glosario».
 *
 * Privacidad: solo se guardan pares cortos «se oyó → se escribe» (1 a 3 palabras por lado), y lo escrito debe ser
 * vocabulario odontológico conocido (diccionario clínico, marcas y fármacos): así un nombre de persona, aunque vaya
 * en minúscula («mariela → mariana»), nunca se aprende. Nunca frases, cifras,
 * piezas, montos, fechas, correos ni nombres propios; tampoco cambios de un término clínico válido por otro
 * (mesial → distal es una corrección clínica, no un error de oído). La extracción corre en el equipo del usuario
 * y el servidor vuelve a filtrar cada par antes de guardarlo.
 *
 * El conteo de cuántas cuentas corrigen lo mismo (sin decir cuáles) alimenta el panel de mejora del administrador
 * de la plataforma: así lo que aprende cada usuario aporta al sistema general, con revisión humana antes de
 * pasar al diccionario común.
 */
import { dentalProtectedWords } from "./dental-lexicon.ts";
import { fold, isNumberWord, type TranscriptCorrection } from "./spoken.ts";

/** Veces que el usuario debe corregir lo mismo para que se aplique solo. */
export const ACTIVATE_AT = 2;
/** Tope de pares guardados por usuario (los más antiguos sin uso se reemplazan). */
export const MAX_TERMS_PER_USER = 300;
/** Tope de pares activos que se aplican y se envían al transcriptor. */
export const MAX_ACTIVE_APPLIED = 120;
const MAX_WORDS = 3;
const MAX_CHARS = 40;
const MAX_TOKENS = 800;

export type LearnedPair = { heard: string; written: string };
export type PersonalTerm = LearnedPair & { id: number; hits: number; active: boolean; updatedAt?: string };

/** Clave para comparar lo oído: sin tildes, sin mayúsculas, espacios simples. */
export const heardKey = (value: string) => fold(value).replace(/[^a-z0-9ñ\s-]/g, " ").replace(/\s+/g, " ").trim();
const clean = (value: string) => value.replace(/\s+/g, " ").trim();

/** Palabras cuyo cambio altera el sentido clínico o el registro: nunca se aprende a reemplazarlas. */
const MEANING_WORDS = new Set(("mesial distal oclusal incisal vestibular palatino palatina lingual bucal labial cervical proximal " +
  "derecha derecho izquierda izquierdo superior inferior arriba abajo no si sin niega nunca nada ni tampoco mas menos " +
  "hoy manana ayer semana semanas dia dias mes meses ano anos pieza piezas diente dientes paciente " +
  "efectivo debito credito transferencia cheque mg ml gramos dosis cada horas").split(/\s+/));
const SHORT_OK = new Set("de del la el los las en y con a al por que se su".split(/\s+/));

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}

const words = (value: string) => clean(value).split(" ").filter(Boolean);
const knownWord = (word: string) => dentalProtectedWords().has(fold(word).replace(/[^a-z0-9]/g, ""));

/**
 * ¿Este par es un error de oído que se puede recordar sin guardar nada del paciente?
 * `exclude`: palabras que no pueden aparecer (p. ej. el nombre del paciente en pantalla).
 */
export function learnableReason(pair: LearnedPair, exclude: readonly string[] = []): string | null {
  const heard = clean(pair.heard), written = clean(pair.written);
  if (!heard || !written) return "vacío";
  if (heard.length > MAX_CHARS || written.length > MAX_CHARS) return "demasiado largo";
  const hw = words(heard), ww = words(written);
  if (hw.length > MAX_WORDS || ww.length > MAX_WORDS) return "demasiadas palabras";
  const both = [...hw, ...ww];
  if (/[0-9@/\\#$%+=:_<>]/.test(heard + written)) return "tiene cifras o símbolos";
  if (both.some((word) => isNumberWord(word.replace(/[^\p{L}]/gu, "")))) return "tiene números";
  if (heardKey(heard) === heardKey(written)) return "solo cambia tildes o mayúsculas";
  const blocked = new Set(exclude.map((word) => heardKey(word)).filter((word) => word.length >= 3));
  if (both.some((word) => blocked.has(heardKey(word)))) return "nombre de una persona";
  // Nombres propios: una palabra con mayúscula que no es del vocabulario odontológico no se guarda.
  if (ww.some((word) => /^\p{Lu}/u.test(word) && !knownWord(word))) return "parece un nombre propio";
  if (hw.some((word) => /^\p{Lu}\p{Ll}/u.test(word) && !knownWord(word) && hw.indexOf(word) > 0)) return "parece un nombre propio";
  // Lo escrito debe ser vocabulario odontológico conocido: la mayúscula sola no basta para descartar nombres de personas.
  if (ww.some((word) => { const key = heardKey(word); return !SHORT_OK.has(key) && !knownWord(word); })) return "no es vocabulario odontológico conocido";
  const foldedHeard = hw.map((word) => heardKey(word));
  const foldedWritten = ww.map((word) => heardKey(word));
  if ([...foldedHeard, ...foldedWritten].some((word) => MEANING_WORDS.has(word))) return "cambia el sentido clínico";
  // Si todo lo oído ya era un término válido, el cambio es clínico (otro diagnóstico, otro material), no de oído.
  const meaningfulHeard = foldedHeard.filter((word) => !SHORT_OK.has(word));
  if (meaningfulHeard.length && meaningfulHeard.every((word) => word.length >= 4 && knownWord(word))) return "lo oído ya era un término válido";
  if (!foldedWritten.some((word) => word.length >= 4)) return "palabra demasiado corta";
  const a = foldedHeard.join(""), b = foldedWritten.join("");
  if (Math.min(a.length, b.length) < 3) return "palabra demasiado corta";
  if (levenshtein(a, b) > Math.max(2, Math.round(Math.max(a.length, b.length) * 0.45))) return "no suena parecido";
  return null;
}

type Token = { raw: string; key: string };
const tokens = (text: string): Token[] => text.split(/\s+/).filter(Boolean).map((raw) => ({ raw: raw.replace(/^[«"'(¿¡]+|[»"'),.;:!?]+$/g, ""), key: heardKey(raw) })).filter((token) => token.raw);

/**
 * Compara el texto que propuso la app con el que dejó el usuario, palabra a palabra, y devuelve solo los
 * reemplazos cortos que parecen errores de oído (lo agregado o borrado no se aprende).
 */
export function extractLearnablePairs(before: string, after: string, exclude: readonly string[] = []): LearnedPair[] {
  const a = tokens(before), b = tokens(after);
  if (!a.length || !b.length || a.length > MAX_TOKENS || b.length > MAX_TOKENS) return [];
  // Subsecuencia común más larga sobre las claves.
  const lcs = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    lcs[i][j] = a[i].key === b[j].key ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  }
  // Solo se aprende de una corrección sobre el mismo texto, no de un dictado distinto.
  if (lcs[0][0] < Math.max(a.length, b.length) * 0.6) return [];
  const out: LearnedPair[] = [];
  const seen = new Set<string>();
  let i = 0, j = 0;
  let removed: Token[] = [], added: Token[] = [];
  const flush = () => {
    if (removed.length && added.length) {
      const pair = { heard: removed.map((t) => t.raw).join(" "), written: added.map((t) => t.raw).join(" ") };
      const key = `${heardKey(pair.heard)}→${heardKey(pair.written)}`;
      if (!seen.has(key) && learnableReason(pair, exclude) === null) { seen.add(key); out.push(pair); }
    }
    removed = []; added = [];
  };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i].key === b[j].key) { flush(); i++; j++; }
    else if (j < b.length && (i === a.length || lcs[i][j + 1] >= lcs[i + 1][j])) { added.push(b[j]); j++; }
    else { removed.push(a[i]); i++; }
  }
  flush();
  return out;
}

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Letras con y sin tilde equivalentes, para que «vidrio y nomero» también calce con «vidrio y nómero». */
const ACCENTS: Record<string, string> = { a: "[aáàä]", e: "[eéèë]", i: "[iíìï]", o: "[oóòö]", u: "[uúùü]", n: "[nñ]" };
const flexible = (heard: string) => [...fold(clean(heard))].map((ch) => ch === " " ? "\\s+" : ACCENTS[ch] ?? escape(ch)).join("");

/** Aplica los pares activos del usuario. Cada cambio queda visible en «Texto corregido» como «tu glosario». */
export function applyPersonalGlossary(text: string, terms: readonly LearnedPair[]): { text: string; corrections: TranscriptCorrection[] } {
  const corrections: TranscriptCorrection[] = [];
  if (!terms.length || !text) return { text, corrections };
  let out = text;
  const ordered = [...terms].filter((term) => learnableReason(term) === null).sort((x, y) => y.heard.length - x.heard.length);
  for (const term of ordered) {
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${flexible(term.heard)}(?![\\p{L}\\p{N}])`, "giu");
    out = out.replace(pattern, (match) => {
      const written = clean(term.written);
      const value = /^\p{Lu}/u.test(match) && /^\p{Ll}/u.test(written) ? written[0].toUpperCase() + written.slice(1) : written;
      if (!corrections.some((c) => c.original === match && c.corrected === value)) {
        corrections.push({ original: match, corrected: value, origin: "aprendido", applied: true, reason: "Lo corregiste antes: aprendido de tus correcciones (Mi perfil → Mi glosario)." });
      }
      return value;
    });
  }
  return { text: out, corrections };
}
