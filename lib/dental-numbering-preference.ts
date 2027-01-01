import type { ToothNumbering } from "./tooth-numbering.ts";
import { chileToFdiTooth, formatFdiTooth, fdiToChile, isFdiTooth } from "./tooth-numbering.ts";

export const DEFAULT_DENTAL_NUMBERING: ToothNumbering = "fdi";
export const isDentalNumbering = (value: unknown): value is ToothNumbering => value === "chile" || value === "fdi";

/** El orden de presentación nunca cambia la clave FDI almacenada. */
export function dentalLabels(tooth: number, numbering: ToothNumbering) {
  const fdi = formatFdiTooth(tooth), chile = fdiToChile(tooth);
  return numbering === "chile"
    ? { primary: chile, secondary: fdi, primarySystem: "Chile", secondarySystem: "FDI" }
    : { primary: fdi, secondary: chile, primarySystem: "FDI", secondarySystem: "Chile" };
}

/**
 * Nomenclatura con que Niza lee un número sin etiqueta («la 14»), en voz y en chat. La fija el panel con la preferencia
 * de Configuración; solo vive en el navegador (en el servidor varios profesionales comparten módulo: ahí se pasa por
 * parámetro). null = todavía no se pudo leer: un número que vale en las dos se pregunta, no se adivina.
 */
let nizaNumbering: ToothNumbering | null = "chile";
export const setNizaNumbering = (value: ToothNumbering | null) => { nizaNumbering = value; };
export const getNizaNumbering = () => nizaNumbering;

const compactFdi = (token: string) => /^\d{2}$/.test(token) && isFdiTooth(Number(token)) ? Number(token) : null;
/** Pieza (FDI compacto) de un número o letra sin etiqueta. Manda la preferencia; si ahí no existe esa pieza, vale la otra numeración. */
export function untaggedTooth(raw: string | number, preference: ToothNumbering | null = nizaNumbering): number | null {
  const token = String(raw).trim(), fdi = compactFdi(token), chile = chileToFdiTooth(token);
  if (preference === "fdi") return fdi ?? chile;
  if (preference === "chile") return chile ?? fdi;
  return fdi && chile ? null : fdi ?? chile;
}

/** Cómo nombrar la pieza al profesional: primero en su nomenclatura. */
export function nizaToothLabel(tooth: number, preference: ToothNumbering | null = nizaNumbering): string {
  const fdi = formatFdiTooth(tooth), chile = fdiToChile(tooth);
  return preference === "chile" ? `${chile} (FDI ${fdi})` : `${fdi} (Chile ${chile})`;
}

const NUMBERS: Record<string, number> = {
  once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, veintiuno: 21, veintiuna: 21,
  veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, "treinta y uno": 31, "treinta y una": 31, "treinta y dos": 32,
};
const WORD = "treinta\\s+y\\s+(?:un[oa]|dos)|veinti(?:un[oa]|d[oó]s|tr[eé]s|cuatro|cinco|s[eé]is|siete|ocho)|dieci(?:s[eé]is|siete|ocho)|once|doce|trece|catorce|quince";
const MONTH = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre";
const UNIT = `(?!\\s*(?:mm|mil[ií]metros?|cm|mg|ml|ncm|n\\/cm|%|grados?|años?|meses|mes\\b|semanas?|d[ií]as?|horas?|hrs?|minutos?|min\\b|segundos?|veces|sesiones|tubos?|mil\\b|pesos|de\\s+(?:${MONTH})))`;
const TAG = "chilen[ao]|nacional|universal|estadounidense|american[ao]|fdi|iso";
// Lista pegada («14,15», «14/15»): lo que sigue tiene que ser otra pieza entera, no un decimal («14,5 mm»).
const NEXT = "(?:[1-8][.][1-8]|[1-8][1-8])(?![\\d.,]\\d|\\d)|(?:[1-8][.][1-8]|[1-8][1-8])(?=[,/]\\d{2}(?!\\d))";
const ITEM = `(?:[1-8][.,][1-8]|\\d{1,2}|${WORD})(?![\\p{L}\\d]|[.:]\\d|[,/](?!${NEXT})\\d)${UNIT}`;
const LEAD = "(?:(?:piezas?|dientes?|muelas?|molar(?:es)?|premolar(?:es)?|caninos?|incisivos?)(?:\\s+(?:superior|inferior|derech[oa]|izquierd[oa]|central|lateral)(?:es|s)?){0,3}(?:\\s+(?:n[uú]mero|n[°º.]))?|la|las)";
const SPOKEN_LIST = new RegExp(`(?<![\\p{L}\\d])(${LEAD}\\s+)(${ITEM}(?:\\s*(?:[,/-]\\s*(?:y\\s+)?|\\s+(?:y|e|o|m[aá]s|a|al|hasta)\\s+)(?:la\\s+)?${ITEM})*)`, "giu");
const FILE_SIZE = /(?<!\p{L})(?:limas?|instrument\p{L}*|conformaci[oó]n|ensanchad\p{L}*|rotatori\p{L}*|reciproc\p{L}*|conductometr\p{L}*)(?!\p{L})/iu;

/**
 * El motor de dictado lee «pieza 14» como numeración chilena. Si el profesional eligió FDI, lo dictado a Niza se escribe
 * antes con punto («pieza 1.4»), que el motor entiende siempre como FDI. No toca lo que trae su sistema nombrado
 * («chilena 14»), ni medidas, fechas o tiempos, ni el calibre de una lima.
 */
export function dictationWithNumbering(text: string, preference: ToothNumbering | null = nizaNumbering): string {
  if (preference !== "fdi") return text;
  return text.replace(SPOKEN_LIST, (whole: string, lead: string, list: string, offset: number) => {
    const before = text.slice(0, offset), after = text.slice(offset + whole.length);
    const nounless = /^las?\s/i.test(lead);
    if (new RegExp(`^[\\s,(]*(?:en\\s+|de\\s+)?(?:la\\s+)?(?:(?:numeraci[oó]n|nomenclatura|sistema)\\s+)?(?:${TAG})(?!\\p{L})`, "iu").test(after)) return whole;
    if (nounless) {
      const sentence = (before.split(/[.;\n](?!\d)/).pop() ?? "") + whole + (after.split(/[.;\n](?!\d)/)[0] ?? "");
      if ((/^las\s/i.test(lead) && /(?:^|\s)(?:a|desde|hasta|entre|sobre)\s+$/i.test(before)) || FILE_SIZE.test(sentence)) return whole;
    }
    return lead + list.replace(new RegExp(`[1-8][.,][1-8](?!\\d)|\\d{1,2}|(?<!\\p{L})(?:${WORD})(?!\\p{L})`, "giu"), item => {
      const plain = item.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ");
      const tooth = Number(NUMBERS[plain] ?? plain);
      return isFdiTooth(tooth) ? formatFdiTooth(tooth) : item;
    });
  });
}
/** Hay piezas que cambian de diente según la nomenclatura: solo importa si no se pudo leer la preferencia. */
export const numberingMatters = (text: string) => dictationWithNumbering(text, "fdi") !== text;

const RULE_START = "NOMENCLATURA DENTAL CONFIGURADA:", RULE_END = "[fin de nomenclatura dental]";
/** Regla que recibe Niza en la voz, en su delegación y en el chat. */
export function numberingInstruction(preference: ToothNumbering | null): string {
  const common = " Si nombra el sistema o lo dice con punto («uno punto cuatro»), vale lo que dijo. A las funciones que piden la pieza literal (tooth, teeth, pieza, toothInput) pásala tal como la dijo, sin convertir ni agregar punto, y numbering solo si nombró el sistema; en un relato de evolución, conserva sus palabras. Para toothFDI convierte tú con esta regla. No preguntes qué nomenclatura usa. Si la cambia, rige la nueva desde ese momento.";
  const rule = preference === "chile"
    ? "el profesional eligió la CHILENA. Un número suelto es chileno: 1 a 8 = FDI 1.8 a 1.1; 9 a 16 = FDI 2.1 a 2.8; 17 a 24 = FDI 4.8 a 4.1; 25 a 32 = FDI 3.1 a 3.8; temporales A a T. «Pieza 14» es FDI 2.6, nunca 1.4. Al hablar o escribir nombra las piezas con su número chileno («la 14»), aunque la herramienta devuelva FDI; agrega el FDI solo si hace falta aclarar." + common
    : preference === "fdi"
      ? "el profesional eligió FDI. Un número suelto de dos cifras es FDI: «pieza 14» o «la catorce» es 1.4 (toothFDI 14), nunca la 14 chilena; «36» es 3.6. Al hablar o escribir nombra las piezas en FDI («uno punto cuatro», 1.4), sin el número chileno salvo que lo pida." + common
      : "no se pudo leer. Si un número suelto vale en FDI y en la chilena, pregunta una vez cuál usa antes de actuar; no lo adivines.";
  return ` ${RULE_START} ${rule} ${RULE_END}`;
}
/** Reemplaza la regla en un instructivo ya entregado (cambió la preferencia con Niza abierta). */
export function withNumberingInstruction(text: string, preference: ToothNumbering | null): string {
  const start = text.indexOf(" " + RULE_START), end = text.indexOf(RULE_END, start);
  return start < 0 || end < 0 ? text : text.slice(0, start) + numberingInstruction(preference) + text.slice(end + RULE_END.length);
}
