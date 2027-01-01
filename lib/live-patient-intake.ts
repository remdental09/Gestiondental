import { LIVE_PROFILE_KEYS, PROFILE_OPTIONS, normalizeLiveProfileValue, type LiveProfileFields } from "./live-patient-profile.ts";
import { emailFromInput, spokenEmail } from "./spoken-email.ts";
import { fold, numberRuns } from "./dictation/spoken.ts";
import { normalizeIdentityNumbers } from "./dictation/identity-numbers.ts";
import { normalizePatientName, storedNameMatchScore } from "../app/patient-identity.ts";
import { inferGenderFromName, type InferredGender } from "./gender-from-name.ts";
import { chileMobile } from "./celular.ts";
import { asDocumentType, cleanForeignDocument, cleanRutValue, isValidChileanRut, isValidForeignDocument, type DocumentType } from "./patient-document.ts";

// Ingreso de un paciente nuevo por voz (Niza). El modelo entrega lo que oyó; aquí se ordena el formato
// (RUT, fecha, teléfono, correo) sin inventar ni corregir valores. Si un dato no calza, se devuelve como
// problema para que Niza pregunte en vez de adivinar. Solo el nombre y un apellido son obligatorios.

export type LivePatientFields = LiveProfileFields & { name?: string; rut?: string; docType?: DocumentType; documentCountry?: string; birthDate?: string; phone?: string; email?: string; reason?: string; occupation?: string };
export type LivePatientProblem = { field: string; heard: string; message: string; candidate?: string };
export type LivePatientIntake = { attachmentIdentity?: true; rutTargetId?: number; fields: LivePatientFields; problems: LivePatientProblem[]; differentPerson?: boolean; resume?: boolean; skip?: NewPatientStepKey[]; rename?: { patientId: number; expectedName: string }; quick?: boolean; inferredGender?: InferredGender };

export type SpokenRut =
  | { status: "ok"; rut: string }
  | { status: "invalid"; heard: string }
  | { status: "missing_dv"; heard: string }
  | { status: "confirm"; candidate: string }
  | { status: "ambiguous"; heard: string; candidate: string }
  | { status: "unclear" };

const formatRutParts = (body: string, dv: string) => `${body.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ".")}-${dv}`;

const RUT_DIGITS: Record<string, string> = { cero: "0", un: "1", uno: "1", una: "1", dos: "2", tres: "3", cuatro: "4", cinco: "5", seis: "6", siete: "7", ocho: "8", nueve: "9", k: "K", ka: "K", ca: "K" };
export function spokenVerifier(value: string): string | null {
  const v = fold(value).trim().replace(/[.!?,]+$/u, "").replace(/^(?:(?:el\s+)?(?:digito(?:\s+verificador)?|verificador)\s*(?:es\s+)?|(?:guion|raya|menos)\s*|-\s*)/u, "").replace(/^(?:la\s+)?letra\s+/u, "");
  return /^[0-9]$/.test(v) ? v : RUT_DIGITS[v] ?? null;
}
/** Parse explicitly grouped digits without changing any spoken digit. */
function groupedRutBody(value: string): string | null {
  const body = value.trim().replace(/[.,;:]+$/u, "").trim();
  if (/^[\d.\s,;:]+$/u.test(body)) return body.replace(/\D/g, "");
  const tokens = body.split(/[\s.,;:]+/u);
  if (tokens.every(t => /^\d+$/.test(t) || /^[0-9]$/.test(RUT_DIGITS[t] ?? ""))) return tokens.map(t => RUT_DIGITS[t] ?? t).join("");
  const magnitude = /^(.*?)\s+millones?(?:\s+(.*))?$/u.exec(body);
  const cardinal = (part: string, max: number): number | null => {
    if (!part.trim()) return null;
    const runs = numberRuns(part.trim());
    const run = runs[0];
    return runs.length === 1 && run.start === 0 && run.end === part.trim().length && Number.isInteger(run.value) && run.value >= 0 && run.value <= max ? run.value : null;
  };
  if (magnitude) {
    const millions = cardinal(magnitude[1], 99);
    if (millions === null || millions === 0) return null;
    const tail = magnitude[2] ?? "";
    const thousands = /^(.*?)\s+mil(?:\s+(.*))?$/u.exec(tail);
    if (thousands) {
      const high = cardinal(thousands[1], 999), low = thousands[2] ? cardinal(thousands[2], 999) : 0;
      if (high === null || low === null) return null;
      return String(millions * 1_000_000 + high * 1000 + low);
    }
    const rest = tail ? cardinal(tail, 999999) : 0;
    return rest === null ? null : String(millions * 1_000_000 + rest);
  }
  // «quince seiscientos veinticinco seiscientos uno»: tres grupos dichos sin pausa marcada.
  const runs = numberRuns(body);
  if (runs.length === 3 && runs[0].start === 0 && runs[2].end === body.length && runs.every(run => run.spoken) && runs.slice(1).every((run, i) => /^\s+$/u.test(body.slice(runs[i].end, run.start)))) {
    const digits = runs.map(run => String(run.value));
    if (/^\d{1,2}$/.test(digits[0]) && digits[1].length === 3 && digits[2].length === 3) return digits.join("");
  }
  const groups = body.split(/\s*[,;:.]\s*/u);
  if (groups.length === 3) {
    const vals = groups.map(g => cardinal(g, 999));
    if (vals.every(v => v !== null)) {
      const digits = vals.map(String);
      if (/^\d{1,2}$/.test(digits[0]) && digits[1].length === 3 && digits[2].length === 3) return digits.join("");
    }
  }
  // Cifras sueltas mezcladas con pares, como se dicta un celular (PR 1120): «cinco, siete, tres, siete, cero, once»,
  // «cincuenta y siete, treinta y siete, cero, once». Cada número dicho vale sus cifras, en orden; nada se rellena.
  const pieces = numberRuns(body);
  if (pieces.length >= 2 && pieces[0].start === 0 && pieces[pieces.length - 1].end === body.length
    && pieces.every((run, i) => i === 0 || /^[\s.,;:]+$/u.test(body.slice(pieces[i - 1].end, run.start)))
    && pieces.every(run => /^\d+$/.test(run.text) || run.spoken && Number.isInteger(run.value) && run.value >= 0 && run.value < 100)) {
    const digits = pieces.map(run => /^\d+$/.test(run.text) ? run.text : String(run.value)).join("");
    if (/^\d{6,8}$/.test(digits)) return digits;
  }
  return null;
}

/**
 * RUN/RUT dictado: «8.111.466 raya 8», «8111466-8», «ocho millones ciento once mil cuatrocientos sesenta y seis guion ocho»,
 * «… guion ka», «… dígito verificador 8». Conserva las cifras oídas; el dígito verificador se comprueba (módulo 11),
 * nunca se calcula ni se corrige.
 */
export function spokenRut(value: string): SpokenRut {
  let text = fold(value.normalize("NFC")).replace(/\s+/g, " ").trim();
  // El reconocimiento de voz puede transcribir «RUT» como «root». Corrige solo
  // cuando abre el campo y antes de una cifra, para no tocar el número dictado.
  text = text.replace(/^(?:(?:el|su)\s+)?(?:(?:numero|nro)\s+de[l]?\s+)?(?:rol\s+unico\s+(?:tributario|nacional)|(?:rol\s+)?(?:root|r\.?\s*u\.?\s*[tn]\.?))(?=\s|[:,./-]|\d|$)(?:\s*\/\s*r\.?\s*u\.?\s*[tn]\.?)?(?:\s+(?:es|numero|nro|chileno))*\s*[:,]?\s*/u, "");
  if (!text) return { status: "unclear" };
  text = text
    .replace(/\b(?:digito(?:\s+verificador)?|verificador)\b(?:\s+(?:es|numero))?/gu, " guion ")
    .replace(/\b(?:raya|guion|menos)\b/gu, " guion ")
    .replace(/[‐-―−]/gu, "-")
    // «15-625-601-3» o «1-5-6-2-5-6-0-1-3»: solo el último guion separa el verificador; los demás agrupan cifras.
    .replace(/^(?:[\dk]+\s*-\s*){2,}[\dk]+$/u, match => match.replace(/\s*-\s*(?=[\s\S]*-)/gu, " "))
    .replace(/\bpuntos?\b/gu, ".")
    // ASR may render both the separator and its spoken label: «guion dígito verificador».
    .replace(/(?:-|\bguion\b)\s*[,;:]?\s*\bguion\b/gu, " guion ")
    .replace(/(\d),(?=\d{3}\b)/gu, "$1.")
    .replace(/[.,;:!?]+$/u, "")
    .replace(/\s+/g, " ")
    .trim();

  // Si se oyó el guion pero no el verificador, conserva todo el cuerpo.
  const trailing = /^(.+?)\s*(?:-|\bguion\b)\s*$/u.exec(text);
  if (trailing) {
    const body = groupedRutBody(trailing[1]);
    if (body && /^\d{6,8}$/u.test(body)) return { status: "missing_dv", heard: formatRutParts(body, "?").slice(0, -2) };
  }
  // Split only on an explicit verifier separator. ASR may mix numeric and spoken forms.
  const explicit = /^(.+?)\s*(?:-|\bguion\b)\s*[,;:]?\s*(.+)$/u.exec(text);
  if (explicit) {
    const dv = spokenVerifier(explicit[2]);
    const body = groupedRutBody(explicit[1]);
    if (dv && body !== null) return rutResult(body, dv);
    return { status: "unclear" };
  }
  // Three complete conventional groups without a verifier are incomplete.
  const groups = /^\d{1,2}(?:[. ,;]+\d{3}){2}$/u;
  if (groups.test(text)) return { status: "missing_dv", heard: formatRutParts(text.replace(/\D/g, ""), "?").slice(0, -2) };
  const grouped = /^(\d{1,2}(?:[. ,;]+\d{3}){2})\s+([0-9]|[a-z]+)$/u.exec(text);
  if (grouped) {
    const dv = spokenVerifier(grouped[2]);
    if (dv) return rutResult(grouped[1].replace(/\D/g, ""), dv);
  }

  // Cifras escritas: 8.111.466-8, 8111466-8, 8 111 466 - k.
  const written = /^((?:\d[\d.\s]*\d)|\d)\s*(?:-|guion)\s*([0-9k]|ka)$/u.exec(text);
  if (written) {
    const body = written[1].replace(/\D/g, "");
    const dv = written[2] === "ka" ? "K" : written[2].toUpperCase();
    return rutResult(body, dv);
  }
  // Sin separador: «8.111.466» (falta el dígito verificador) o «81114668» (no se sabe dónde va el guion).
  if (/^[\d.\s]+k?$/u.test(text)) {
    const clean = text.replace(/[^\dk]/g, "");
    if (/\.\d{3}$/u.test(text.replace(/\s/g, "")) && !clean.endsWith("k")) {
      return clean.length >= 6 && clean.length <= 8 ? { status: "missing_dv", heard: formatRutParts(clean, "?").slice(0, -2) } : { status: "unclear" };
    }
    // La transcripción a veces pierde el guion («8 111 466 8»): si el último carácter calza como dígito
    // verificador (módulo 11) se acepta; si no, se pregunta dónde va el guion.
    if (clean.length >= 7 && clean.length <= 9) {
      const candidate = formatRutParts(clean.slice(0, -1), clean.slice(-1).toUpperCase());
      if (!clean.endsWith("k") && clean.length <= 8) return isValidChileanRut(candidate)
        ? { status: "ambiguous", heard: formatRutParts(clean, "?").slice(0, -2), candidate }
        : { status: "missing_dv", heard: formatRutParts(clean, "?").slice(0, -2) };
      return isValidChileanRut(candidate) ? { status: "ok", rut: candidate } : { status: "confirm", candidate };
    }
    return { status: "unclear" };
  }
  // Chilean speech often uses three cardinal groups followed by the DV, with no
  // spoken separator. Accept only complete 1–2 / 3 / 3 groups, not guessed zeroes.
  const runs = numberRuns(text);
  if (runs.length >= 3 && runs.length <= 4 && runs[0].start === 0) {
    const chunks = runs.slice(0, 3);
    const contiguous = chunks.slice(1).every((run, i) => /^[\s.,;:]+$/u.test(text.slice(chunks[i].end, run.start)));
    const parts = chunks.map(run => /^\d+$/.test(run.text) ? run.text : String(run.value));
    if (contiguous && /^\d{1,2}$/.test(parts[0]) && /^\d{3}$/.test(parts[1]) && /^\d{3}$/.test(parts[2])) {
      const tail = text.slice(chunks[2].end).trim().replace(/^[.,;:]+\s*/u, "");
      if (!tail) return { status: "missing_dv", heard: formatRutParts(parts.join(""), "?").slice(0, -2) };
      const dv = spokenVerifier(tail);
      if (dv) return rutResult(parts.join(""), dv);
    }
  }
  // A fully spelled 9-character RUN (or explicit terminal K) cannot be just
  // the body. Preserve each digit, but never invent a missing verifier.
  const digitTokens = text.split(/[\s.,;:]+/u);
  if (digitTokens.every(t => /^\d+$/.test(t) || Object.hasOwn(RUT_DIGITS, t))) {
    const digits = digitTokens.map(t => RUT_DIGITS[t] ?? t).join("");
    if (/^\d{8}[0-9]$|^\d{6,8}K$/u.test(digits)) return rutResult(digits.slice(0, -1), digits.slice(-1));
  }
  // Solo gramática completa: jamás rellenar ceros para acomodar grupos incompletos.
  const body = groupedRutBody(text);
  if (body !== null && /^\d{6,8}$/u.test(body)) {
    const heard = formatRutParts(body, "?").slice(0, -2);
    if (digitTokens.every(t => /^\d+$/u.test(t) || /^[0-9]$/u.test(RUT_DIGITS[t] ?? ""))) {
      const candidate = formatRutParts(body.slice(0, -1), body.slice(-1));
      if (body.length >= 7 && isValidChileanRut(candidate)) return { status: "ambiguous", heard, candidate };
    }
    return { status: "missing_dv", heard };
  }
  return { status: "unclear" };
}

function rutResult(body: string, dv: string): SpokenRut {
  if (!/^\d{6,8}$/.test(body) || !/^[0-9K]$/.test(dv)) return { status: "unclear" };
  const rut = formatRutParts(body, dv);
  return isValidChileanRut(rut) ? { status: "ok", rut } : { status: "invalid", heard: rut };
}

const LETTER_NAMES: Record<string, string> = {
  a: "A", be: "B", "b larga": "B", "be larga": "B", "be grande": "B", ce: "C", de: "D", e: "E", efe: "F", ge: "G", hache: "H", i: "I", "i latina": "I", jota: "J",
  ka: "K", ca: "K", ele: "L", eme: "M", ene: "N", "ene con tilde": "Ñ", o: "O", pe: "P", cu: "Q", erre: "R", ere: "R", ese: "S", te: "T", u: "U",
  ve: "V", uve: "V", "ve corta": "V", "be corta": "V", "doble ve": "W", "doble u": "W", "uve doble": "W", equis: "X", "i griega": "Y", ye: "Y", zeta: "Z", seta: "Z",
};
const DOCUMENT_DIGITS: Record<string, string> = { cero: "0", uno: "1", una: "1", dos: "2", tres: "3", cuatro: "4", cinco: "5", seis: "6", siete: "7", ocho: "8", nueve: "9" };

export type SpokenDocument = { status: "ok"; document: string } | { status: "confirm"; document: string; literal: string } | { status: "unclear"; heard: string };

/**
 * Pasaporte o documento extranjero dictado: «pasaporte AB 123 456», «pe ce uno dos tres cuatro cinco seis»,
 * «a be guion 1234567». Se arma letra por letra y cifra por cifra, sin corregir nada (no tiene dígito verificador).
 * Si una palabra no es letra ni cifra («ciento veinte»), no se adivina: se pide que lo deletree.
 * «BE 123456» con cifras escritas es ambiguo («be» puede ser la B o las letras BE): se devuelven las dos lecturas
 * para preguntar, nunca se elige una en silencio.
 */
export function spokenDocument(value: string): SpokenDocument {
  let text = fold(value.normalize("NFC")).replace(/[.,;:#°]/g, " ").replace(/\s+/g, " ").trim();
  text = text.replace(/^(?:(?:el|su)\s+)?(?:pasaporte|passport|documento(?: extranjero)?|dni|cedula(?: de identidad)?)(?:\s+(?:numero|nro|n|es))*\s*/u, "").trim();
  const tokens = text.split(" ").filter(token => token && token !== "guion" && token !== "-" && token !== "letra" && token !== "numero" && token !== "y");
  let result = "", literal = "", ambiguous = false;
  const writtenDigits = tokens.some(token => /\d/.test(token));
  for (let index = 0; index < tokens.length; index += 1) {
    const pair = index + 1 < tokens.length ? `${tokens[index]} ${tokens[index + 1]}` : "";
    const triple = index + 2 < tokens.length ? `${pair} ${tokens[index + 2]}` : "";
    if (triple && LETTER_NAMES[triple]) { result += LETTER_NAMES[triple]; literal += LETTER_NAMES[triple]; index += 2; continue; }
    if (pair && LETTER_NAMES[pair]) { result += LETTER_NAMES[pair]; literal += LETTER_NAMES[pair]; index += 1; continue; }
    const token = tokens[index];
    if (DOCUMENT_DIGITS[token]) { result += DOCUMENT_DIGITS[token]; literal += DOCUMENT_DIGITS[token]; continue; }
    if (LETTER_NAMES[token]) {
      result += LETTER_NAMES[token];
      // Con cifras escritas, un grupo de letras como «be» o «pe» puede venir tal cual del pasaporte.
      const asWritten = cleanForeignDocument(token);
      literal += asWritten.length > 1 && writtenDigits ? asWritten : LETTER_NAMES[token];
      if (asWritten.length > 1 && writtenDigits) ambiguous = true;
      continue;
    }
    if (/^[a-z0-9-]+$/u.test(token) && /\d/.test(token)) { result += cleanForeignDocument(token); literal += cleanForeignDocument(token); continue; }
    if (/^[a-z]{1,3}$/u.test(token)) { result += token.toUpperCase(); literal += token.toUpperCase(); continue; }
    return { status: "unclear", heard: value.trim() };
  }
  if (ambiguous && literal !== result && isValidForeignDocument(literal)) return { status: "confirm", document: result, literal };
  return isValidForeignDocument(result) ? { status: "ok", document: result } : { status: "unclear", heard: result || value.trim() };
}

/** ¿Dijo «pasaporte»? Entonces no es RUT aunque el modelo no lo haya marcado. */
export const mentionsPassport = (value: string) => /\b(?:pasaporte|passport)\b/u.test(fold(value));

const pad = (value: number) => String(value).padStart(2, "0");

/** Fecha de nacimiento a AAAA-MM-DD: «15/03/1980», «1980-03-15», «15 de marzo de 1980», «quince de marzo de mil novecientos ochenta». */
export function spokenBirthDate(value: string, today: string): { date: string } | { problem: string } {
  const text = value.normalize("NFC").trim();
  let day = 0, month = 0, year = 0;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/u.exec(text);
  const numeric = /^(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{2,4})$/u.exec(text);
  if (iso) [year, month, day] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (numeric) {
    if (numeric[3].length !== 4) return { problem: "Falta el año completo (cuatro cifras)." };
    [day, month, year] = [Number(numeric[1]), Number(numeric[2]), Number(numeric[3])];
  } else {
    const normalized = normalizeIdentityNumbers("fecha de nacimiento " + text).text;
    const spoken = /fecha de nacimiento (\d{2})\/(\d{2})\/(\d{4})\s*[.,]?$/u.exec(normalized.trim());
    if (!spoken) return { problem: "No entendí la fecha de nacimiento." };
    [day, month, year] = [Number(spoken[1]), Number(spoken[2]), Number(spoken[3])];
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return { problem: "Esa fecha no existe." };
  const result = `${year}-${pad(month)}-${pad(day)}`;
  if (result > today) return { problem: "La fecha de nacimiento no puede ser futura." };
  if (year < Number(today.slice(0, 4)) - 125) return { problem: "Revisa el año de nacimiento." };
  return { date: result };
}

/** Cifras de un teléfono dicho o escrito: cada número vale sus cifras, y una pausa («nueve, mil ciento veintidós») separa grupos. */
function phoneDigits(said: string): string {
  return said.split(/[,;]/u).map(part => {
    for (const run of numberRuns(part).filter(item => item.spoken).reverse()) part = part.slice(0, run.start) + " " + String(run.value) + " " + part.slice(run.end);
    return part.replace(/\D/g, "");
  }).join("");
}

/**
 * Teléfono en formato internacional. Un número chileno de 9 cifras (celular 9…, fijo 2…) recibe +56. Se aceptan pares,
 * grupos, «doble uno», el 0 inicial antiguo y «+56» repetido; nunca se agregan ni se quitan cifras para que calce.
 */
export function spokenPhone(value: string): { phone: string } | { problem: string } {
  const said = fold(value).replace(/\bmas\b/gu, "+")
    .replace(/\b(doble|triple)\s+(\p{L}+|\d)(?![\d\p{L}])/gu, (match, times: string, digit: string) => {
      const run = numberRuns(digit)[0];
      return run && run.value < 10 ? ` ${(run.value + " ").repeat(times === "doble" ? 2 : 3)}` : match;
    });
  const international = /^\s*(?:\+|00)/u.test(said);
  let digits = phoneDigits(said);
  // «nueve mil ciento veintidós…» sin pausa marcada: el 9 del celular va aparte del grupo de mil.
  if (!international && digits.length !== 9 && /\bnueve mil\b/u.test(said)) {
    const split = phoneDigits(said.replace(/\bnueve mil\b/u, "nueve, mil"));
    if (/^(?:56)?9\d{8}$/u.test(split)) digits = split;
  }
  if (/^\s*00/u.test(said)) digits = digits.slice(2);
  if (international && !digits.startsWith("56")) return digits.length >= 8 && digits.length <= 15 ? { phone: "+" + digits } : { problem: "No entendí el teléfono completo." };
  const mobile = chileMobile(digits);
  if (mobile) return { phone: "+" + mobile };
  const national = international || digits.length > 9 && digits.startsWith("56") ? digits.slice(2) : digits;
  if (/^[2-9]\d{8}$/u.test(national)) return { phone: "+56" + national };
  if (!national) return { problem: "No entendí el teléfono completo." };
  const heard = national.split("").join(" "), missing = 9 - national.length;
  if (national.length < 9) return { problem: `Entendí ${heard}: ${missing === 1 ? "falta 1 cifra" : `faltan ${missing} cifras`} (un celular chileno tiene 9 y empieza con 9).` };
  if (national.length > 9) return { problem: `Entendí ${heard}: ${missing === -1 ? "sobra 1 cifra" : `sobran ${-missing} cifras`} (un celular chileno tiene 9 y empieza con 9).` };
  return { problem: `Entendí ${heard}, pero un celular chileno empieza con 9.` };
}

/** Correo dictado («ana punto perez arroba jotmail» → ana.perez@hotmail.com): ver lib/spoken-email.ts. */
export { emailFromInput, spokenEmail };

/** Nombre tal como se dictó, sin agregar ni quitar partes; solo espacios y mayúscula inicial si llegó todo en minúsculas. */
export function cleanSpokenName(value: string): string {
  const name = value.normalize("NFC").replace(/[^\p{L}\p{M}'’\- ]+/gu, " ").replace(/\s+/g, " ").trim();
  return name === name.toLowerCase() ? name.replace(/(^|[\s'’-])(\p{L})/gu, (_, start: string, letter: string) => start + letter.toUpperCase()) : name;
}

const PROFILE_KEY_ALIASES: Record<(typeof LIVE_PROFILE_KEYS)[number], string[]> = {
  gender: ["genero", "género", "sexo", "sex"],
  maritalStatus: ["estadoCivil", "estado_civil", "civilStatus", "marital_status", "estado civil"],
  occupation: ["profesion", "profesión", "profession", "oficio", "ocupacion", "ocupación", "trabajo", "job"],
  nationality: ["nacionalidad"],
  education: ["educacion", "educación", "escolaridad", "nivelEducacional", "nivel_educacional"],
};
const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** Ordena los datos que dictó el profesional para el formulario «Nuevo paciente». */
export function prepareLivePatientIntake(args: Record<string, unknown>, today: string): LivePatientIntake {
  const fields: LivePatientFields = {};
  const problems: LivePatientProblem[] = [];
  const nameParts = [text(args.name, 180) || [text(args.firstNames, 90), text(args.lastNames, 90)].filter(Boolean).join(" ")].filter(Boolean);
  if (nameParts.length) {
    const name = cleanSpokenName(nameParts[0]);
    if (name.split(" ").filter(Boolean).length >= 2) fields.name = name;
    else problems.push({ field: "Nombre y apellidos", heard: name, message: "Falta al menos un apellido. Pregunta el apellido." });
  }
  const rawRut = text(args.rut, 120);
  if (rawRut) {
    const type: DocumentType = mentionsPassport(rawRut) ? "pasaporte" : asDocumentType(args.documentType);
    if (type !== "rut") {
      // Pasaporte u otro documento extranjero: no tiene dígito verificador ni se valida como RUT.
      const document = spokenDocument(rawRut);
      const label = type === "pasaporte" ? "Pasaporte" : "Documento";
      if (document.status === "ok") { fields.rut = document.document; fields.docType = type; }
      else if (document.status === "confirm") problems.push({ field: label, heard: rawRut, candidate: document.document, message: `No sé si el ${type === "pasaporte" ? "pasaporte" : "documento"} es ${document.literal} o ${document.document}. Pregunta cuál es, o pide que deletree las letras una por una; no elijas tú.` });
      else problems.push({ field: label, heard: document.heard, message: `No entendí el ${type === "pasaporte" ? "pasaporte" : "documento"} (${document.heard}). Pide que lo deletree letra por letra y cifra por cifra; debe tener de 4 a 20 letras o números. No lo valides como RUT.` });
      const country = text(args.documentCountry, 60);
      if (country) fields.documentCountry = cleanSpokenName(country);
    } else {
      const rut = spokenRut(rawRut);
      if (rut.status === "ok") { fields.rut = rut.rut; fields.docType = "rut"; }
      else if (rut.status === "invalid") problems.push({ field: "RUN / RUT", heard: rut.heard, message: `El dígito verificador no calza con ${rut.heard}. Repite el RUT en voz alta como lo entendiste y pide que lo confirme o corrija; no lo cambies tú.` });
      else if (rut.status === "missing_dv") problems.push({ field: "RUN / RUT", heard: rut.heard, message: `Entendí ${rut.heard}. ¿Qué dígito va después del guion? En la próxima llamada envía rut con ese mismo cuerpo y el dígito que responda, no solo el dígito.` });
      else if (rut.status === "ambiguous") problems.push({ field: "RUN / RUT", heard: rut.heard, candidate: rut.candidate, message: `¿El RUT completo es ${rut.candidate} o ${rut.heard} es el cuerpo y falta el verificador? Pide que indique dónde va el guion.` });
      else if (rut.status === "confirm") problems.push({ field: "RUN / RUT", heard: rawRut, candidate: rut.candidate, message: `No escuché el guion y, leído como ${rut.candidate}, el dígito verificador no calza. Pregunta cuál es el dígito verificador (lo que va después del guion) o pide repetir el RUT.` });
      else problems.push({ field: "RUN / RUT", heard: rawRut, message: "No entendí el RUT. Pide que lo repita cifra por cifra, con el dígito verificador al final." });
    }
  }
  const rawBirth = text(args.birthDate, 80);
  if (rawBirth) {
    const birth = spokenBirthDate(rawBirth, today);
    if ("date" in birth) fields.birthDate = birth.date;
    else problems.push({ field: "Fecha de nacimiento", heard: rawBirth, message: birth.problem + " Pregunta la fecha de nacimiento." });
  }
  const skip = parseNewPatientSkip(args.skip);
  for (const key of LIVE_PROFILE_KEYS) {
    // El modelo a veces nombra la caja en español («profesion», «estadoCivil»): sin esto no se escribía nada y Niza volvía a preguntar.
    const raw = [key, ...PROFILE_KEY_ALIASES[key]].map(name => text(args[name], key === "occupation" ? 120 : 80)).find(Boolean) ?? "";
    if (!raw) continue;
    if (key === "education") {
      if (skip.includes(key)) continue;
      if (/^(?:siguiente|omitir|saltar|salta|pasar)(?: por favor)?[.!]?$/iu.test(raw.trim())) {
        skip.push(key);
        continue;
      }
    }
    const value = normalizeLiveProfileValue(key, raw);
    if (value !== null) fields[key] = value;
    else problems.push({ field: key, heard: raw, message: "No entendí esa opción. Pregunta cuál: " + (PROFILE_OPTIONS[key] ?? []).join(", ") + ". También puede decir siguiente (entonces llama con skip de esa caja)." });
  }
  const rawPhone = text(args.phone, 60);
  if (rawPhone) {
    const phone = spokenPhone(rawPhone);
    if ("phone" in phone) fields.phone = phone.phone;
    else problems.push({ field: "Teléfono", heard: rawPhone, message: phone.problem + " Pide que lo repita." });
  }
  const rawEmail = text(args.email, 254);
  if (rawEmail) {
    const email = spokenEmail(rawEmail);
    if ("email" in email) fields.email = email.email;
    else problems.push({ field: "Correo electrónico", heard: rawEmail, message: email.problem + " Pide que lo deletree." });
  }
  const reason = text(args.reason, 240);
  if (reason) fields.reason = reason;
  // Género evidente por el nombre («Edelmira», «Juan»): se completa solo y no se pregunta; si es raro o ambiguo, se pregunta.
  const inferredGender = fields.name && fields.gender === undefined && !problems.some(problem => problem.field === "gender") ? inferGenderFromName(fields.name) : null;
  return { fields, problems, ...(args.resume === true ? { resume: true } : {}), ...(args.differentPerson === true ? { differentPerson: true } : {}), ...(skip.length ? { skip } : {}), ...(args.quick === true ? { quick: true } : {}), ...(inferredGender ? { inferredGender } : {}) };
}

// ——— Ingreso guiado caja por caja (pedido de Luis, 10-dic-2026) ———
// Niza pregunta una caja a la vez, en este orden, hasta que el dentista diga «está bien», «ok» o «con eso basta»
// (entonces se guarda con lo que haya). Primero lo básico que Luis suele dictar: nombre y apellido, RUT, teléfono.
export type NewPatientStepKey = "name" | "rut" | "phone" | "birthDate" | "email" | "reason" | keyof LiveProfileFields;
export const NEW_PATIENT_STEPS: Array<{ key: NewPatientStepKey; label: string; ask: string }> = [
  { key: "name", label: "nombre y apellido", ask: "¿Nombre y apellido del paciente?" },
  { key: "rut", label: "RUT o pasaporte", ask: "¿Cuál es su RUT, con el dígito verificador?" },
  { key: "phone", label: "teléfono", ask: "¿Cuál es su teléfono celular?" },
  { key: "birthDate", label: "fecha de nacimiento", ask: "¿Cuál es su fecha de nacimiento?" },
  { key: "gender", label: "género", ask: "¿Cuál es su género? Femenino, masculino, otro o prefiere no decir." },
  { key: "maritalStatus", label: "estado civil", ask: "¿Cuál es su estado civil?" },
  { key: "occupation", label: "profesión u ocupación", ask: "¿Cuál es su profesión u ocupación?" },
  { key: "nationality", label: "nacionalidad", ask: "¿Cuál es su nacionalidad?" },
  { key: "education", label: "nivel educacional", ask: "¿Cuál es su nivel educacional? Básica, media, técnica, universitaria, postgrado o sin estudios." },
  { key: "email", label: "correo electrónico", ask: "¿Cuál es su correo electrónico?" },
  { key: "reason", label: "motivo de consulta", ask: "¿Cuál es el motivo de consulta?" },
];
const STEP_KEYS = new Set<string>(NEW_PATIENT_STEPS.map(step => step.key));

/**
 * Datos adicionales que no calzan dos veces seguidas con una opción (género, estado civil, educación): se dejan
 * en blanco y se pasa a la caja siguiente, para que Niza no quede pegada repitiendo la misma pregunta.
 * `misses` cuenta los intentos fallidos por caja durante el ingreso; se reinicia al terminarlo.
 */
export function settleProfileMisses(intake: LivePatientIntake, misses: Record<string, number>): { intake: LivePatientIntake; autoSkipped: NewPatientStepKey[] } {
  const profileKeys = new Set<string>(LIVE_PROFILE_KEYS);
  const autoSkipped: NewPatientStepKey[] = [];
  const problems = intake.problems.filter(problem => {
    if (!profileKeys.has(problem.field)) return true;
    misses[problem.field] = (misses[problem.field] ?? 0) + 1;
    if (misses[problem.field] < 2) return true;
    autoSkipped.push(problem.field as NewPatientStepKey);
    return false;
  });
  for (const key of Object.keys(intake.fields)) if (profileKeys.has(key)) delete misses[key];
  if (!autoSkipped.length) return { intake, autoSkipped };
  return { intake: { ...intake, problems, skip: [...new Set([...(intake.skip ?? []), ...autoSkipped])] }, autoSkipped };
}

/** Lo que Niza dice cuando completó el género por el nombre: lo menciona una vez, sin preguntarlo. */
export const inferredGenderNote = (gender: InferredGender) => `Puse género ${gender.toLowerCase()} por el nombre; dilo en una frase corta y no lo preguntes (si el profesional lo corrige, envía gender). `;

/** Lo que Niza dice cuando una caja quedó en blanco por no calzar dos veces. */
export const autoSkippedNote = (keys: NewPatientStepKey[]) => keys.length ? `No calzó ${keys.map(key => NEW_PATIENT_STEPS.find(step => step.key === key)?.label ?? key).join(", ")} con ninguna opción; lo dejé en blanco para completarlo después. ` : "";

/** Cajas que el profesional pidió saltar («siguiente», «no lleva»). El nombre no se salta: sin él no hay ficha. */
export function parseNewPatientSkip(value: unknown): NewPatientStepKey[] {
  const list = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
  return [...new Set(list.filter((item): item is NewPatientStepKey => typeof item === "string" && STEP_KEYS.has(item) && item !== "name"))];
}

export type NewPatientGuide = { asking?: NewPatientStepKey; nextQuestion?: string; remaining: string[]; canSave: boolean; message: string };

/**
 * Qué pregunta sigue en el ingreso guiado. `draft` son las cajas del formulario; `skipped` las que se saltaron.
 * Sin más cajas por preguntar, ofrece guardar. canSave exige nombre y al menos un apellido.
 */
export function newPatientGuide(draft: LivePatientFields, skipped: NewPatientStepKey[] = [], quick = false): NewPatientGuide {
  const canSave = (draft.name ?? "").trim().split(/\s+/).filter(Boolean).length >= 2;
  // El nombre cuenta como completo solo con nombre y al menos un apellido (una ficha abierta desde el buscador puede traer solo el nombre).
  const empty = (key: NewPatientStepKey) => (key === "name" ? !canSave : !String(draft[key] ?? "").trim() && !skipped.includes(key));
  const next = NEW_PATIENT_STEPS.find(step => empty(step.key));
  const remaining = NEW_PATIENT_STEPS.filter(step => empty(step.key)).map(step => step.label);
  if (next?.key === "name" && (draft.name ?? "").trim()) return { asking: "name", nextQuestion: "¿Cuál es el apellido del paciente?", remaining, canSave, message: "Falta al menos un apellido: pregunta «¿Cuál es el apellido del paciente?». Sin él no se puede guardar." };
  // Ficha rápida: con nombre y apellido basta; lo demás queda para «Editar datos» y no se pregunta.
  if (quick && canSave) return { remaining, canSave, message: "Ficha rápida: no preguntes nada más. Di «ficha creada» y que el resto se completa después en «Editar datos»." };
  if (next) return { asking: next.key, nextQuestion: next.ask, remaining, canSave, message: `Pregunta solo esto: ${next.ask} Pregúntale solo las cajas de este formulario, nada más: no inventes otras (previsión, dirección). Si el profesional dice «está bien», «ok» o «con eso basta», guarda con save=true${canSave ? "" : " (cuando tenga nombre y apellido)"}.` };
  return { remaining: [], canSave, message: "Ya están todos los datos del formulario; no preguntes nada más (ni datos que el formulario no tiene). Pregunta «¿Lo guardo?» y, con su sí, llama con save=true." };
}

/** ¿Es la misma persona del ingreso en curso? Cada palabra de uno está en el otro (sin tildes ni mayúsculas): «Ana Prueba» = «Ana Pérez Prueba». */
export function namesMatch(stored: string, spoken: string): boolean {
  const words = (value: string) => fold(value).split(/\s+/).filter(Boolean);
  const left = words(stored), right = words(spoken);
  if (!left.length || !right.length) return false;
  const [short, long] = left.length <= right.length ? [left, right] : [right, left];
  return short.every(word => long.includes(word));
}

export type RegisteredPatient = { id: number; name: string; rut?: string | null; birthDate?: string | null };

/**
 * ¿El paciente dictado ya tiene ficha? Mismo RUT, o el mismo nombre (también cuando uno de los dos tiene menos
 * componentes, p. ej. «Ana Pérez» frente a «Ana Pérez Rojas»). Así Niza abre la ficha existente en vez de duplicarla.
 */
export function registeredMatches<T extends RegisteredPatient>(fields: LivePatientFields, patients: T[]): { byRut: T[]; byName: T[] } {
  const rut = fields.rut && (fields.docType ?? "rut") === "rut" ? cleanRutValue(fields.rut) : fields.rut ? cleanForeignDocument(fields.rut) : "";
  const byRut = rut ? patients.filter(patient => patient.rut && (cleanRutValue(patient.rut) === rut || cleanForeignDocument(patient.rut) === rut)) : [];
  const name = fields.name ? normalizePatientName(fields.name) : "";
  const byName = name ? patients.filter(patient => !byRut.includes(patient) && (normalizePatientName(patient.name) === name || storedNameMatchScore(fields.name, patient.name) > 0 || storedNameMatchScore(patient.name, fields.name) > 0)) : [];
  return { byRut: byRut.slice(0, 5), byName: byName.slice(0, 5) };
}

/** Aviso de homónimo. Si la única coincidencia es la ficha abierta, lo dice: suele ser un dato que faltaba. */
export function registeredNameMessage(matches: RegisteredPatient[], openPatientId: number | null | undefined): string {
  const names = matches.map(item => item.name + (item.rut ? " (RUT " + item.rut + ")" : "")).join("; ");
  if (matches.length === 1 && openPatientId != null && matches[0].id === openPatientId)
    return `Ya hay ficha con ese nombre: ${names}, y es la que está abierta en pantalla (patientId ${openPatientId}). Pregunta una vez si es para esa ficha: si lo es, agrega el dato con update_patient_contact y no crees otra; solo si dice que es otra persona, repite con differentPerson=true.`;
  return `Ya hay ficha con ese nombre: ${names}. Pregunta si es esa persona y abre su ficha; solo si dice que es otra persona, repite con differentPerson=true.`;
}

/** Lo que conviene completar después; nunca bloquea el guardado. */
export function livePatientPending(fields: { name: string; rut: string; birthDate: string; phone: string }): string[] {
  const parts = fields.name.trim().split(/\s+/).filter(Boolean);
  return [
    ...(parts.length === 2 ? ["segundo apellido"] : []),
    ...(!fields.rut.trim() ? ["RUT o pasaporte"] : []),
    ...(!fields.birthDate.trim() ? ["fecha de nacimiento"] : []),
    ...(!fields.phone.trim() ? ["teléfono"] : []),
  ];
}

/** Corrección explícita de una ficha ya seleccionada, nunca un nuevo ingreso. */
export function prepareLivePatientRename(args: Record<string, unknown>): LivePatientIntake {
  const patientId = typeof args.patientId === "number" ? args.patientId : 0;
  const expectedName = typeof args.expectedName === "string" ? args.expectedName : "";
  const rawName = typeof args.name === "string" ? args.name.trim() : "";
  const name = cleanSpokenName(rawName);
  const problems: LivePatientProblem[] = [];
  if (!rawName || rawName.length > 180 || !/^[\p{L}\p{M}'’\- ]+$/u.test(rawName) || name.split(/\s+/).length < 2) {
    problems.push({ field: "Nombre y apellidos", heard: rawName, message: "Indica el nombre corregido y al menos un apellido, tal como debe quedar." });
  }
  return { fields: problems.length ? {} : { name }, problems, rename: { patientId, expectedName } };
}

export const livePatientNames = new Set(["fill_new_patient_form", "rename_patient"]);

export const livePatientFunctions = [{
  type: "function" as const,
  name: "fill_new_patient_form",
  strict: false,
  description: "Nuevo ingreso de paciente: abre el formulario «Nuevo paciente» (si no está abierto) y escribe los datos dictados. Es un ingreso GUIADO caja por caja: la respuesta trae nextQuestion (la siguiente caja vacía, incluyendo género, estado civil, profesión, nacionalidad y nivel educacional); pregunta solo esa, en voz alta, y vuelve a llamar con lo que responda. Si dice «siguiente», «no lleva» o «no tiene», llama con skip de esa caja. En género, estado civil, profesión y nivel educacional pasa la respuesta tal como la dijo («es viuda», «trabaja de gasfíter», «enseñanza media completa»): la app la lleva a la opción; si dos veces no calza, la deja en blanco y trae la pregunta siguiente. Si en una frase dicta varios datos, escríbelos todos y pregunta lo que siga. Ficha rápida: si pide «ficha rápida», «solo el nombre» o «nombre y RUT nomás», llama con quick=true y lo que dictó: se crea y no preguntes nada más. El género no se pregunta si el nombre es evidente (SpeakDent lo completa); si responde nextQuestion de género, el nombre es raro: pregúntalo. Basta con nombre y un apellido para guardar: cuando diga «está bien», «ok», «con eso basta», «listo» o «guárdalo», llama con save=true sin preguntar más. No inventes datos que no dio. Envía el RUT tal como se dijo, sin reinterpretar cifras: la app lo convierte y comprueba el dígito verificador. Si falta solamente el verificador, pregunta solo ese dígito y en la siguiente llamada envía el cuerpo devuelto por la app más el dígito dictado. Con RUT válido, pasa a nextQuestion sin otra vuelta de validación. Si la app devuelve un error de RUT, no avances hasta corregirlo o hasta que el profesional pida saltarlo. Si el paciente es extranjero sin RUT y da su pasaporte, usa documentType=pasaporte, pon el número en rut tal como se deletreó y, si lo dijo, el país en documentCountry: el pasaporte no tiene dígito verificador ni se valida como RUT. Si la respuesta trae problems, pregunta solo ese dato con su message, sin adivinar, y vuelve a llamar con el dato corregido. Usa save=true cuando el profesional diga guardar/crear/ingresar la ficha, o cuando dicte los datos básicos y pida ingresarlo; la ficha queda creada solo si created=true. Si responde alreadyRegistered=true, el paciente YA está ingresado: dilo, abre su ficha con open_patient_record y no crees otra; solo si el profesional dice que es otra persona con el mismo nombre, repite con differentPerson=true (con el mismo RUT nunca se crea otra).",
  parameters: {
    type: "object",
    properties: {
      name: { type: "string", description: "Nombres y apellidos tal como se dictaron" },
      fromAttachment: { type: "boolean", description: "Solo por orden del profesional de ingresar al paciente del adjunto leído. Pasa el nombre y RUN/RUT completos del paciente. No pidas que los repita." },
      rut: { type: "string", description: "RUT, RUN, root, rol RUT, rol único tributario o nacional del paciente. Usa esta función incluso si el ingreso ya creó la ficha. RUT chileno: conviértelo a cifras sueltas seguidas, sin puntos ni espacios, guion y dígito verificador (0-9 o K): «8.111.466 raya 8» → 8111466-8, «diez millones… trece, ka» → 10000013-K. Pasaporte o documento extranjero: el número de pasaporte / documento extranjero tal como se deletreó" },
      documentType: { type: "string", enum: ["rut", "pasaporte", "extranjero"], description: "rut (por defecto); pasaporte si dice «pasaporte» o el paciente es extranjero sin RUT y da su pasaporte; extranjero para otro documento de su país (DNI, cédula)" },
      occupation: { type: "string", description: "Profesión, oficio u ocupación, texto libre tal como la dijo (cualquiera: «dueña de casa», «jubilado», «gasfíter», «estudiante»); nunca se rechaza" },
      gender: { type: "string", description: "Género si el profesional lo dice o corrige. Si no lo dice, omítelo: SpeakDent lo deduce de nombres evidentes y solo pide preguntarlo si el nombre es raro o ambiguo" },
      maritalStatus: { type: "string", description: "Estado civil tal como lo dijo («viuda», «casado», «conviviente civil», «divorciada», «separado», «soltera»)" },
      nationality: { type: "string", description: "Nacionalidad declarada; no deducir del documento ni de la residencia" },
      education: { type: "string", description: "Nivel educacional declarado" },
      documentCountry: { type: "string", description: "País que emitió el pasaporte o documento extranjero, si lo dijo" },
      birthDate: { type: "string", description: "Fecha de nacimiento: DD/MM/AAAA, AAAA-MM-DD o como se dictó" },
      phone: { type: "string", description: "Teléfono, si lo dictó" },
      email: { type: "string", description: "Correo, si lo dictó" },
      reason: { type: "string", description: "Motivo de consulta, si lo dictó" },
      skip: { type: "array", items: { type: "string", enum: NEW_PATIENT_STEPS.filter(step => step.key !== "name").map(step => step.key) }, description: "Cajas que el profesional dijo saltar («siguiente», «no lleva», «no tiene»): no se vuelven a preguntar" },
      quick: { type: "boolean", description: "Ficha rápida: true si pide «ficha rápida», «solo el nombre» o «nombre y RUT nomás». Se crea con nombre y apellido (y RUT si lo dio) y no se pregunta nada más" },
      save: { type: "boolean", description: "true para crear la ficha ahora con lo que haya en el formulario. Úsalo cuando el profesional diga «está bien», «ok», «con eso basta», «guárdalo» o «listo»" },
      resume: { type: "boolean", description: "Solo retomar un ingreso activo en pantalla tras un corte; sin crear otra ficha ni introducir datos en esta llamada." },
      differentPerson: { type: "boolean", description: "true solo si la app avisó que ya hay una ficha con ese nombre y el profesional confirmó que es otra persona" },
    },
    additionalProperties: false,
  },
}, {
  type: "function" as const,
  name: "rename_patient",
  strict: false,
  description: "Actualiza el nombre de una ficha existente por ID y nombre anterior exactos. Devuelve saved, verified y, si procede, el nombre actualizado.",
  parameters: {
    type: "object",
    properties: {
      patientId: { type: "integer", minimum: 1, description: "ID de la ficha abierta e identificada por el profesional" },
      expectedName: { type: "string", description: "Nombre registrado exacto antes de corregir, leído de la ficha" },
      name: { type: "string", description: "Nombre completo corregido, exactamente como lo dicta el profesional" },
    },
    required: ["patientId", "expectedName", "name"],
    additionalProperties: false,
  },
}];


