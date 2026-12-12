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
export function normalizeLiveProfileValue(key: LiveProfileKey, value: string): string | null {
  const raw = value.trim().slice(0, 80);
  if (!raw) return null;
  const options = PROFILE_OPTIONS[key];
  if (options) return options.find(option => normalizeLabel(option) === normalizeLabel(raw)) ?? aliases[key]?.[normalizeLabel(raw)] ?? null;
  return key === "nationality" ? normalizeNationality(raw) : raw;
}
export function liveProfilePatch(fields: LiveProfileFields): LiveProfileFields {
  return Object.fromEntries(LIVE_PROFILE_KEYS.flatMap(key => fields[key] === undefined ? [] : [[key, fields[key]]]));
}
export const profileKeyForLabel = (label: string): LiveProfileKey | undefined => ({ genero: "gender", "estado civil": "maritalStatus", "profesion u ocupacion": "occupation", nacionalidad: "nationality", "nivel educacional": "education" } as Record<string, LiveProfileKey>)[normalizeLabel(label)];
