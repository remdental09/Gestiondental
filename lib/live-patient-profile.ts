import { GENDERS, MARITAL_STATUS, EDUCATION_LEVELS } from "./patient-profile.ts";
import { normalizeLabel } from "./live-labels.ts";
import { normalizeNationality } from "./listas/nacionalidades.ts";

/** Los cinco campos de IdentityExtras. Nunca inferir nacionalidad o educación por el nombre; el género solo con nombres evidentes (lib/gender-from-name.ts). */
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
    [/\b(femenin[oa]s?|mujer|dama|senora|senorita|nina|female|woman|f)\b/, "Femenino"],
    [/\b(masculin[oa]s?|hombre|varon|caballero|senor|nino|male|man|m)\b/, "Masculino"],
  ],
  // Estados civiles de Chile (Registro Civil): soltero/a, casado/a, viudo/a, divorciado/a, conviviente civil
  // (Ley 20.830), más separado/a (de hecho o judicialmente). En femenino, masculino, diminutivo o inglés (21-dic-2026:
  // «viuda» dejó la caja en blanco).
  maritalStatus: [
    [/\b(convivient[ea]s?|convive|conviven|union civil|acuerdo de union|auc|pareja de hecho|civil union|domestic partner(ship)?)\b/, "Conviviente civil"],
    [/\b(divorciad[oa]s?|divorciadit[oa]|se divorcio|divorce[d]?)\b/, "Divorciado/a"],
    [/\b(separad[oa]s?|separadit[oa]|se separo|separated)\b/, "Separado/a"],
    [/\b(viud[oa]s?|viudit[oa]|enviudo|enviudada?|widow(ed|er)?)\b/, "Viudo/a"],
    [/\b(casad[oa]s?|casadit[oa]|matrimonio|esta casad[oa]|married)\b/, "Casado/a"],
    [/\b(solter[oa]s?|solterit[oa]|single|never married)\b/, "Soltero/a"],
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
  if (key === "education" && /^(?:sin instruccion|sin educacion formal|sin escolarizacion|no fue a la escuela|nunca fue al colegio)$/.test(folded)) return "Sin estudios";
  const rules = spokenRules[key] ?? [];
  if (key === "gender" && rules[0][0].test(folded)) return rules[0][1];
  if (key === "maritalStatus") return spokenMaritalStatus(folded, rules);
  if (UNSURE.test(folded) || NEGATION.test(folded.replace(NEGATED_ANSWERS, " "))) return null;
  // Varias opciones distintas en la misma frase («no tiene universitaria, solo media») = ambigua: se pregunta.
  const found = new Set(rules.filter(([pattern]) => pattern.test(folded)).map(([, option]) => option));
  return found.size === 1 ? [...found][0] : null;
}
/**
 * Estado civil dicho en una frase: basta que nombre un solo estado («es viuda, no tiene pareja», «viuda hace años»,
 * «quedó viuda»). Solo no se acepta si niega ESE estado («no es casada»), si duda («no sé si es viuda») o si nombra
 * dos distintos («viuda o casada»): entonces Niza pregunta.
 */
function spokenMaritalStatus(folded: string, rules: Array<[RegExp, string]>): string | null {
  if (/\b(no se|no sabe|no sabemos|no recuerd[oa]|no estoy segur[oa]|no creo|creo|parece|supongo|quiza|quizas|tal vez|puede ser)\b/.test(folded)) return null;
  const found = new Set<string>();
  for (const [pattern, option] of rules) {
    const global = new RegExp(pattern.source, "g");
    for (const match of folded.matchAll(global)) {
      // Negación en las 4 palabras previas («no es casada», «nunca ha estado casada», «no ha sido casada»): no vale.
      const before = folded.slice(0, match.index).trim().split(" ").slice(-4).join(" ");
      if (/\b(no|ni|nunca|tampoco|jamas|sin)\b/.test(before)) { found.add("?negado"); continue; }
      found.add(option);
    }
  }
  return found.size === 1 && !found.has("?negado") ? [...found][0] : null;
}
export function normalizeLiveProfileValue(key: LiveProfileKey, value: string): string | null {
  const raw = value.trim().slice(0, 80);
  if (!raw) return null;
  const options = PROFILE_OPTIONS[key];
  if (options) return options.find(option => normalizeLabel(option) === normalizeLabel(raw)) ?? aliases[key]?.[normalizeLabel(raw)] ?? spokenProfileOption(key, normalizeLabel(raw));
  if (key === "nationality") { const plain = freeTextAnswer(raw, NATIONALITY_LEAD); return normalizeNationality(plain) ?? plain; }
  return key === "occupation" ? spokenOccupation(raw) : raw;
}

// Solo palabras enteras: «profesional independiente» no es «profesión» + «al independiente» (Codex, PR 1127).
const OCCUPATION_LEAD = /^(?:(?:el|la|su)\s+)?(?:(?:profesi[oó]n|ocupaci[oó]n|oficio|trabajo)(?:\s+u\s+ocupaci[oó]n)?(?:\s*:\s*|\s+es\s+))?(?:(?:es|era|está|esta|trabaja|trabajaba|se dedica|se desempeña|se desempena|ejerce)\s+(?:(?:de|como|en|a)\s+)?)?(?:(?:un|una)\s+)?/iu;
const NATIONALITY_LEAD = /^(?:(?:la|su)\s+)?(?:nacionalidad(?:\s*:\s*|\s+es\s+))?(?:(?:es|de nacionalidad)\s+)?/iu;
const freeTextAnswer = (raw: string, lead: RegExp) => raw.replace(lead, "").replace(/[.!¡¿?]+$/u, "").replace(/\s+/g, " ").trim() || raw.trim();
/**
 * Profesión u oficio: texto libre, nunca se rechaza (21-dic-2026, «en profesión también falla»). Se quita el relleno
 * hablado («es profesora», «trabaja como gasfíter», «su profesión es ingeniero»); lo demás queda tal como se dijo.
 */
export function spokenOccupation(raw: string): string {
  return freeTextAnswer(raw, OCCUPATION_LEAD).slice(0, 80);
}
export function liveProfilePatch(fields: LiveProfileFields): LiveProfileFields {
  return Object.fromEntries(LIVE_PROFILE_KEYS.flatMap(key => fields[key] === undefined ? [] : [[key, fields[key]]]));
}
export const profileKeyForLabel = (label: string): LiveProfileKey | undefined => ({ genero: "gender", "estado civil": "maritalStatus", "profesion u ocupacion": "occupation", nacionalidad: "nationality", "nivel educacional": "education" } as Record<string, LiveProfileKey>)[normalizeLabel(label)];
