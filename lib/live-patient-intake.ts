import { fold } from "./dictation/spoken.ts";
import { normalizeIdentityNumbers } from "./dictation/identity-numbers.ts";
import { normalizePatientName, storedNameMatchScore } from "../app/patient-identity.ts";
import { cleanForeignDocument, cleanRutValue, isValidChileanRut, isValidForeignDocument, type DocumentType } from "./patient-document.ts";

// Ingreso de un paciente nuevo por voz (Niza). El modelo entrega lo que oyó; aquí se ordena el formato
// (RUT, fecha, teléfono, correo) sin inventar ni corregir valores. Si un dato no calza, se devuelve como
// problema para que Niza pregunte en vez de adivinar. Solo el nombre y un apellido son obligatorios.

export type LivePatientFields = { name?: string; rut?: string; docType?: DocumentType; birthDate?: string; phone?: string; email?: string; reason?: string };
export type LivePatientProblem = { field: string; heard: string; message: string; candidate?: string };
export type LivePatientIntake = { fields: LivePatientFields; problems: LivePatientProblem[]; differentPerson?: boolean };

export type SpokenRut =
  | { status: "ok"; rut: string }
  | { status: "invalid"; heard: string }
  | { status: "missing_dv"; heard: string }
  | { status: "confirm"; candidate: string }
  | { status: "unclear" };

const formatRutParts = (body: string, dv: string) => `${body.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ".")}-${dv}`;

/**
 * RUN/RUT dictado: «8.111.466 raya 8», «8111466-8», «ocho millones ciento once mil cuatrocientos sesenta y seis guion ocho»,
 * «… guion ka», «… dígito verificador 8». Conserva las cifras oídas; el dígito verificador se comprueba (módulo 11),
 * nunca se calcula ni se corrige.
 */
export function spokenRut(value: string): SpokenRut {
  let text = fold(value.normalize("NFC")).replace(/\s+/g, " ").trim();
  text = text.replace(/^(?:el\s+)?(?:r\.?\s*u\.?\s*[tn]\.?)(?:\s+(?:es|numero))?\s*[:,]?\s*/u, "");
  if (!text) return { status: "unclear" };
  text = text
    .replace(/\bdigito(?:\s+verificador)?\b|\bverificador\b/gu, " guion ")
    .replace(/\b(?:raya|guion|menos)\b/gu, " guion ")
    .replace(/[‐-―−]/gu, "-")
    .replace(/\bpuntos?\b/gu, " ")
    .replace(/(\d),(?=\d{3}\b)/gu, "$1.")
    .replace(/[.,;:!?]+$/u, "")
    .replace(/\s+/g, " ")
    .trim();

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
      return isValidChileanRut(candidate) ? { status: "ok", rut: candidate } : { status: "confirm", candidate };
    }
    return { status: "unclear" };
  }
  // Palabras: se reutiliza el normalizador del dictado clínico.
  const normalized = normalizeIdentityNumbers("rut " + text).text;
  const spoken = /^rut (\d{1,3}(?:\.\d{3})*)-([0-9K])$/u.exec(normalized.trim());
  if (spoken) return rutResult(spoken[1].replace(/\D/g, ""), spoken[2]);
  if (!/guion/u.test(text) && /\d|\b(?:uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|millon|millones|mil)\b/u.test(text)) {
    const withoutDv = normalizeIdentityNumbers("rut " + text + " guion 0").text;
    const body = /^rut (\d{1,3}(?:\.\d{3})*)-0$/u.exec(withoutDv.trim())?.[1];
    if (body) return { status: "missing_dv", heard: body };
  }
  return { status: "unclear" };
}

function rutResult(body: string, dv: string): SpokenRut {
  if (body.length < 6 || body.length > 8) return { status: "unclear" };
  const rut = formatRutParts(body, dv);
  return isValidChileanRut(rut) ? { status: "ok", rut } : { status: "invalid", heard: rut };
}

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

const DIGIT_WORDS: Record<string, string> = { cero: "0", uno: "1", una: "1", dos: "2", tres: "3", cuatro: "4", cinco: "5", seis: "6", siete: "7", ocho: "8", nueve: "9" };

/** Teléfono en formato internacional. Un número chileno de 9 cifras (celular 9…, fijo 2…) recibe +56. */
export function spokenPhone(value: string): { phone: string } | { problem: string } {
  const words = fold(value).replace(/\b(?:mas)\b/gu, "+").split(/\s+/u).map(word => DIGIT_WORDS[word] ?? word).join(" ");
  const plus = words.trim().startsWith("+") || words.trim().startsWith("00");
  let digits = words.replace(/\D/g, "");
  if (words.trim().startsWith("00")) digits = digits.slice(2);
  if (plus) return digits.length >= 8 && digits.length <= 15 ? { phone: "+" + digits } : { problem: "No entendí el teléfono completo." };
  if (digits.length === 11 && digits.startsWith("56")) return { phone: "+" + digits };
  if (digits.length === 9) return { phone: "+56" + digits };
  if (digits.length === 8) return { problem: "Faltan cifras: un celular chileno tiene 9 (empieza con 9)." };
  return { problem: "No entendí el teléfono completo." };
}

/** Correo dictado: «ana punto perez arroba correo punto cl». */
export function spokenEmail(value: string): { email: string } | { problem: string } {
  const email = value.trim().toLowerCase()
    .replace(/\s*\b(?:arroba)\b\s*/gu, "@")
    .replace(/\s*\b(?:punto)\b\s*/gu, ".")
    .replace(/\s*\b(?:guion bajo)\b\s*/gu, "_")
    .replace(/\s*\b(?:guion)\b\s*/gu, "-")
    .replace(/\s+/g, "");
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/u.test(email) ? { email } : { problem: "No entendí el correo electrónico." };
}

/** Nombre tal como se dictó, sin agregar ni quitar partes; solo espacios y mayúscula inicial si llegó todo en minúsculas. */
export function cleanSpokenName(value: string): string {
  const name = value.normalize("NFC").replace(/[^\p{L}\p{M}'’\- ]+/gu, " ").replace(/\s+/g, " ").trim();
  return name === name.toLowerCase() ? name.replace(/(^|[\s'’-])(\p{L})/gu, (_, start: string, letter: string) => start + letter.toUpperCase()) : name;
}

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
    if (args.documentType === "extranjero") {
      if (isValidForeignDocument(rawRut)) { fields.rut = cleanForeignDocument(rawRut); fields.docType = "extranjero"; }
      else problems.push({ field: "Documento", heard: rawRut, message: "El documento extranjero debe tener de 4 a 20 letras o números. Pide que lo repita." });
    } else {
      const rut = spokenRut(rawRut);
      if (rut.status === "ok") { fields.rut = rut.rut; fields.docType = "rut"; }
      else if (rut.status === "invalid") problems.push({ field: "RUN / RUT", heard: rut.heard, message: `El dígito verificador no calza con ${rut.heard}. Repite el RUT en voz alta como lo entendiste y pide que lo confirme o corrija; no lo cambies tú.` });
      else if (rut.status === "missing_dv") problems.push({ field: "RUN / RUT", heard: rut.heard, message: `Entendí ${rut.heard} pero falta el dígito verificador (lo que va después del guion). Pregúntalo.` });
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
  return args.differentPerson === true ? { fields, problems, differentPerson: true } : { fields, problems };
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

/** Lo que conviene completar después; nunca bloquea el guardado. */
export function livePatientPending(fields: { name: string; rut: string; birthDate: string; phone: string }): string[] {
  const parts = fields.name.trim().split(/\s+/).filter(Boolean);
  return [
    ...(parts.length === 2 ? ["segundo apellido"] : []),
    ...(!fields.rut.trim() ? ["RUT"] : []),
    ...(!fields.birthDate.trim() ? ["fecha de nacimiento"] : []),
    ...(!fields.phone.trim() ? ["teléfono"] : []),
  ];
}

export const livePatientNames = new Set(["fill_new_patient_form"]);

export const livePatientFunctions = [{
  type: "function" as const,
  name: "fill_new_patient_form",
  strict: false,
  description: "Nuevo ingreso de paciente: abre el formulario «Nuevo paciente» (si no está abierto) y escribe los datos dictados. Basta con nombre y un apellido; RUT, fecha de nacimiento, teléfono, correo y motivo son opcionales y se completan después en «Editar datos». No pidas datos que el profesional no dio ni los inventes. Envía el RUT tal como se dijo (p. ej. «8.111.466 raya 8» o en palabras): la app lo convierte y comprueba el dígito verificador. Si la respuesta trae problems, pregunta solo ese dato con su message, sin adivinar, y vuelve a llamar con el dato corregido. Usa save=true cuando el profesional diga guardar/crear/ingresar la ficha, o cuando dicte los datos básicos y pida ingresarlo; la ficha queda creada solo si created=true. Si responde alreadyRegistered=true, el paciente YA está ingresado: dilo, abre su ficha con open_patient_record y no crees otra; solo si el profesional dice que es otra persona con el mismo nombre, repite con differentPerson=true (con el mismo RUT nunca se crea otra).",
  parameters: {
    type: "object",
    properties: {
      name: { type: "string", description: "Nombres y apellidos tal como se dictaron" },
      rut: { type: "string", description: "RUN/RUT tal como se dictó, con su dígito verificador (o el documento extranjero)" },
      documentType: { type: "string", enum: ["rut", "extranjero"], description: "rut (por defecto) o extranjero" },
      birthDate: { type: "string", description: "Fecha de nacimiento: DD/MM/AAAA, AAAA-MM-DD o como se dictó" },
      phone: { type: "string", description: "Teléfono, si lo dictó" },
      email: { type: "string", description: "Correo, si lo dictó" },
      reason: { type: "string", description: "Motivo de consulta, si lo dictó" },
      save: { type: "boolean", description: "true para crear la ficha ahora con lo que haya en el formulario" },
      differentPerson: { type: "boolean", description: "true solo si la app avisó que ya hay una ficha con ese nombre y el profesional confirmó que es otra persona" },
    },
    additionalProperties: false,
  },
}];


