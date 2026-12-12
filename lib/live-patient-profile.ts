import { GENDERS, MARITAL_STATUS, EDUCATION_LEVELS } from "./patient-profile.ts";
import { normalizeLabel } from "./live-labels.ts";
import { normalizeNationality } from "./listas/nacionalidades.ts";

/** Los cinco campos de IdentityExtras. Nunca inferir género, nacionalidad o educación por el nombre. */
export const LIVE_PROFILE_KEYS = ["gender", "maritalStatus", "occupation", "nationality", "education"] as const;
export type LiveProfileKey = typeof LIVE_PROFILE_KEYS[number];
export type LiveProfileFields = Partial<Record<LiveProfileKey, string>>;
const aliases: Partial<Record<LiveProfileKey, Record<string, string>>> = {
  gender: { hombre: "Masculino", mujer: "Femenino", masculino: "Masculino", femenino: "Femenino", otro: "Otro", "prefiere no decir": "Prefiere no decir" },
  maritalStatus: { soltero: "Soltero/a", soltera: "Soltero/a", casado: "Casado/a", casada: "Casado/a", separado: "Separado/a", separada: "Separado/a", divorciado: "Divorciado/a", divorciada: "Divorciado/a", viudo: "Viudo/a", viuda: "Viudo/a", "conviviente civil": "Conviviente civil" },
  education: { basica: "Básica", "educacion basica": "Básica", primaria: "Básica", media: "Media", "educacion media": "Media", secundaria: "Media", tecnica: "Técnica", tecnico: "Técnica", universitaria: "Universitaria", universitario: "Universitaria", postgrado: "Postgrado", posgrado: "Postgrado", "sin estudios": "Sin estudios" },
};
export const PROFILE_OPTIONS: Partial<Record<LiveProfileKey, readonly string[]>> = { gender: GENDERS, maritalStatus: MARITAL_STATUS, education: EDUCATION_LEVELS };
// Respuestas habladas con más palabras («es soltera», «enseñanza media completa», «prefiero no decir»): sin esto
// Niza repetía la misma pregunta de «Datos adicionales» y el ingreso no avanzaba (pedido de Luis, 12-dic-2026).
// El orden importa: «técnico profesional» es Técnica y no Universitaria; «no binario» no es femenino ni masculino.
const spokenRules: Partial<Record<LiveProfileKey, Array<[RegExp, string]>>> = {
  gender: [
    [/\b(prefier[eo]|prefiera|no (quiere|quiso|quiero|desea|deseo) (decir|decirlo|responder|contestar)|no (lo )?(dice|informa|responde)|reservado)\b/, "Prefiere no decir"],
    [/\b(no binari[oae]|otro|otra|otre|fluido|intersex|ninguno de los dos)\b/, "Otro"],
    [/\b(femenin[oa]s?|mujer|dama|senora|senorita|nina)\b/, "Femenino"],
    [/\b(masculin[oa]s?|hombre|varon|caballero|senor|nino)\b/, "Masculino"],
  ],
  maritalStatus: [
    [/\b(conviviente|convivientes|convive|union civil|acuerdo de union|auc|pareja de hecho)\b/, "Conviviente civil"],
    [/\bdivorciad[oa]s?\b/, "Divorciado/a"],
    [/\bseparad[oa]s?\b/, "Separado/a"],
    [/\bviud[oa]s?\b/, "Viudo/a"],
    [/\bcasad[oa]s?\b/, "Casado/a"],
    [/\bsolter[oa]s?\b/, "Soltero/a"],
  ],
  education: [
    [/\b(sin estudios?|sin escolaridad|ningun[oa]?|no (tiene )?estudi[oó]s?|no estudio|analfabet[oa])\b/, "Sin estudios"],
    [/\b(postgrado|posgrado|post grado|magister|master|maestria|doctorado|doctor|phd|postitulo|diplomado|especialidad)\b/, "Postgrado"],
    [/\b(tecnic[oa]s?|cft|centro de formacion|instituto|ip)\b/, "Técnica"],
    [/\b(universitari[oa]s?|universidad|profesional|licenciad[oa]|titulad[oa])\b/, "Universitaria"],
    [/\b(media|medio|secundari[oa]|liceo)\b/, "Media"],
    [/\b(basic[oa]|primari[oa]|escuela)\b/, "Básica"],
  ],
};
// Duda o negación («no sé si es casado», «no es soltera»): no se convierte en un dato; Niza vuelve a preguntar.
const UNSURE = /\b(no se|no sabe|no sabemos|no recuerdo|no recuerda|no estoy segur[oa]|quiza|quizas|tal vez|creo|parece|puede ser|como que|o)\b/;
const NEGATION = /\b(no|ni|nunca|tampoco)\b/;
// Frases cuya negación es la respuesta misma.
const NEGATED_ANSWERS = /\b(prefier[eo]|prefiera)? ?no (quiere|quiso|quiero|desea|deseo) (decir|decirlo|responder|contestar)|no (lo )?(dice|informa|responde)|no binari[oae]|no (tiene )?estudi[oó]s?|no estudio\b/g;
function spokenProfileOption(key: LiveProfileKey, spoken: string): string | null {
  const folded = spoken.replace(/\btecnic[oa]s? profesional(es)?\b/g, "tecnica"); // «técnico profesional» es Técnica, no Universitaria
  const rules = spokenRules[key] ?? [];
  if (key === "gender" && rules[0][0].test(folded)) return rules[0][1];
  if (UNSURE.test(folded) || NEGATION.test(folded.replace(NEGATED_ANSWERS, " "))) return null;
  // Varias opciones distintas en la misma frase («no tiene universitaria, solo media») = ambigua: se pregunta.
  const found = new Set(rules.filter(([pattern]) => pattern.test(folded)).map(([, option]) => option));
  return found.size === 1 ? [...found][0] : null;
}
export function normalizeLiveProfileValue(key: LiveProfileKey, value: string): string | null {
  const raw = value.trim().slice(0, 80);
  if (!raw) return null;
  const options = PROFILE_OPTIONS[key];
  if (options) return options.find(option => normalizeLabel(option) === normalizeLabel(raw)) ?? aliases[key]?.[normalizeLabel(raw)] ?? spokenProfileOption(key, normalizeLabel(raw));
  return key === "nationality" ? normalizeNationality(raw) : raw;
}
export function liveProfilePatch(fields: LiveProfileFields): LiveProfileFields {
  return Object.fromEntries(LIVE_PROFILE_KEYS.flatMap(key => fields[key] === undefined ? [] : [[key, fields[key]]]));
}
export const profileKeyForLabel = (label: string): LiveProfileKey | undefined => ({ genero: "gender", "estado civil": "maritalStatus", "profesion u ocupacion": "occupation", nacionalidad: "nationality", "nivel educacional": "education" } as Record<string, LiveProfileKey>)[normalizeLabel(label)];
