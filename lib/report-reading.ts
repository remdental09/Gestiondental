/** Lectura de informes radiológicos (normalmente PDF): centro, fechas y tipo de examen. No interpreta el contenido clínico. */
export const REPORT_MAX_BYTES = 10 * 1024 * 1024;
export const REPORT_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;

export type ReportFields = { centro: string; fechaInforme: string; fechaExamen: string; examen: string };

export const REPORT_PROMPT = [
  "Lees el encabezado y el pie de un informe radiológico dental (radiografía, tomografía cone beam u otro examen de imagen) y devuelves solo datos de identificación del informe.",
  "centro: el nombre del centro radiológico o de imagenología que emitió el informe, tal como aparece en el logotipo, encabezado o pie (por ejemplo la marca o institución, sin dirección ni teléfono). No es la clínica que derivó al paciente ni el nombre del profesional. Si no se ve, null.",
  "fecha_informe: la fecha en que se emitió el informe, como AAAA-MM-DD. Si el documento trae solo día y mes con año, usa ese año; en formato chileno 28-11-2026 es 28 de noviembre. Si no hay fecha, null.",
  "fecha_examen: la fecha en que se tomó la radiografía o el examen, solo si el documento la indica expresamente como fecha del examen o de la toma; si solo hay una fecha de informe, null.",
  "examen: el tipo de examen pedido o informado, en pocas palabras, copiado del documento (por ejemplo «Tomografía computada cone beam diente 7» o «Radiografía panorámica»). Si no se ve, null.",
  "No devuelvas el nombre del paciente, su edad, el diagnóstico ni los hallazgos. No inventes datos: si algo no aparece claramente, usa null.",
].join("\n");

const FIELD = { anyOf: [{ type: "string" }, { type: "null" }] };
export const REPORT_SCHEMA = {
  type: "object", additionalProperties: false, required: ["centro", "fecha_informe", "fecha_examen", "examen"],
  properties: { centro: FIELD, fecha_informe: FIELD, fecha_examen: FIELD, examen: FIELD },
} as const;

const text = (value: unknown, max: number) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
const isoDate = (value: unknown) => {
  const match = typeof value === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim()) : null;
  if (!match) return "";
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day && year >= 1990 ? `${match[1]}-${match[2]}-${match[3]}` : "";
};

/** Valida la respuesta de la IA; lo que no es legible queda vacío para que el profesional lo complete. */
export function parseReport(value: unknown): ReportFields | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  return { centro: text(raw.centro, 120), fechaInforme: isoDate(raw.fecha_informe), fechaExamen: isoDate(raw.fecha_examen), examen: text(raw.examen, 160) };
}

const chile = (iso: string) => iso ? iso.split("-").reverse().join("-") : "";
export const REPORT_NOTE_PREFIX = "Informe";
/** Descripción con que se guarda: «Informe · INARAD · informe 28-11-2026 · Tomografía…». */
export function reportNote(fields: ReportFields, extra = ""): string {
  const parts = [REPORT_NOTE_PREFIX, fields.centro.trim(), fields.fechaInforme ? `informe ${chile(fields.fechaInforme)}` : "", fields.fechaExamen ? `examen ${chile(fields.fechaExamen)}` : "", fields.examen.trim(), extra.trim()];
  return parts.filter(Boolean).join(" · ");
}
export const isReportNote = (note: string) => note === REPORT_NOTE_PREFIX || note.startsWith(`${REPORT_NOTE_PREFIX} · `);
