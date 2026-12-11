import { normalizeNationality } from "./listas/nacionalidades.ts";

/** Datos opcionales que el paciente puede dar en el preingreso. Todos son texto libre con sugerencias. */
export type IntakeExtra = { commune: string; region: string; city: string; occupation: string; nationality: string };

const clean = (value: unknown, max: number) => typeof value === "string" ? value.normalize("NFC").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";

export const emptyIntakeExtra = (): IntakeExtra => ({ commune: "", region: "", city: "", occupation: "", nationality: "" });

/** Limpia lo recibido del formulario o de la base. Lo que no está en las listas se acepta igual. */
export function normalizeIntakeExtra(input: unknown): IntakeExtra {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  return { commune: clean(raw.commune, 80), region: clean(raw.region, 80), city: clean(raw.city, 80), occupation: clean(raw.occupation, 80), nationality: normalizeNationality(clean(raw.nationality, 80)) };
}

export const intakeExtraHasData = (extra: IntakeExtra) => Boolean(extra.commune || extra.region || extra.city || extra.occupation || extra.nationality);

/** JSON guardado en `submitted_extra`; vacío = null. */
export function readIntakeExtra(json: string | null | undefined): IntakeExtra | null {
  if (!json) return null;
  try { const extra = normalizeIntakeExtra(JSON.parse(json)); return intakeExtraHasData(extra) ? extra : null; } catch { return null; }
}
