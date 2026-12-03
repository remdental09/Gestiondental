/** Lectura de informes radiológicos (normalmente PDF): centro, fechas y tipo de examen. No interpreta el contenido clínico. */
export const REPORT_MAX_BYTES = 10 * 1024 * 1024;
export const REPORT_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;

export type ReportFields = { centro: string; fechaInforme: string; fechaExamen: string; examen: string; radiologo: string };
export const DOC_KINDS = ["informe", "radiografia", "tomografia", "otro"] as const;
export type DocKind = typeof DOC_KINDS[number];
/** Lo que se lee del documento: los campos que se guardan más el paciente (solo para sugerir la ficha) y qué es el archivo. */
export type ReportReading = ReportFields & { paciente: string; tipoDocumento: DocKind };

export const REPORT_PROMPT = [
  "Lees un archivo que llegó de un centro radiológico o de una clínica dental: un informe (normalmente PDF) o una radiografía o tomografía sin informe. Devuelves solo datos de identificación; no interpretas hallazgos.",
  "tipo_documento: «informe» si es un texto informado por un radiólogo; «radiografia» si es una radiografía 2D (periapical, bite-wing, panorámica, etc.) sin informe; «tomografia» si son cortes o reconstrucciones de tomografía sin informe; «otro» si no se puede decir.",
  "centro: el nombre del centro radiológico o de imagenología que emitió el documento, tal como aparece en el logotipo, encabezado o pie (la marca o institución, sin dirección ni teléfono). No es la clínica que derivó al paciente. Si no se ve, null.",
  "radiologo: el nombre de quien firma el informe (por ejemplo «Dr. Claudio Godoy Téllez»), sin su especialidad. Si no hay firma, null.",
  "paciente: el nombre del paciente tal como está escrito en el documento. Se usa solo para sugerir la ficha. Si no aparece, null.",
  "fecha_informe: la fecha en que se emitió el informe, como AAAA-MM-DD. En formato chileno 28-11-2026 es 28 de noviembre. Si no hay fecha, null.",
  "fecha_examen: la fecha en que se tomó la radiografía o el examen, solo si el documento la indica expresamente (por ejemplo en el encabezado de una tomografía o en la propia imagen); si solo hay una fecha de informe, null.",
  "examen: el tipo de examen pedido o informado, en pocas palabras, copiado del documento (por ejemplo «Tomografía computada cone beam diente 7» o «Radiografía panorámica»). Si no se ve, null.",
  "Si junto al archivo viene el correo en que llegó (asunto, nombre del archivo y texto, a veces con un reenvío), úsalo para completar lo que el archivo no muestra: el nombre del paciente suele estar en el asunto o en el nombre del archivo (puede venir como APELLIDO_NOMBRE); el centro radiológico, en el remitente original, el reenvío o la firma del correo; la fecha, en el encabezado del correo. Lo que dice el archivo manda sobre el correo. Ignora saludos, direcciones y teléfonos.",
  "No devuelvas edad, diagnóstico ni hallazgos. No inventes datos: si algo no aparece claramente, usa null.",
].join("\n");

export type MailContext = { subject: string; fileName: string; body: string; date: string };
export const MAIL_BODY_MAX = 3000;
/** Texto del correo para la IA: sin «Fwd:», sin espacios sobrantes y acotado. */
export function mailContextText(context: MailContext): string {
  const lines = [
    context.subject ? `Asunto: ${context.subject.replace(/^((fwd?|rv|re):\s*)+/i, "")}` : "",
    context.fileName ? `Nombre del archivo: ${context.fileName}` : "",
    context.date ? `Fecha del correo: ${context.date}` : "",
    context.body.trim() ? `Texto del correo:\n${context.body.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAIL_BODY_MAX)}` : "",
  ].filter(Boolean);
  return lines.join("\n");
}

const FIELD = { anyOf: [{ type: "string" }, { type: "null" }] };
export const REPORT_SCHEMA = {
  type: "object", additionalProperties: false, required: ["tipo_documento", "centro", "radiologo", "paciente", "fecha_informe", "fecha_examen", "examen"],
  properties: { tipo_documento: { type: "string", enum: [...DOC_KINDS] }, centro: FIELD, radiologo: FIELD, paciente: FIELD, fecha_informe: FIELD, fecha_examen: FIELD, examen: FIELD },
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
export function parseReport(value: unknown): ReportReading | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const kind = (DOC_KINDS as readonly unknown[]).includes(raw.tipo_documento) ? raw.tipo_documento as DocKind : "otro";
  return { centro: text(raw.centro, 120), radiologo: text(raw.radiologo, 120), paciente: text(raw.paciente, 160), fechaInforme: isoDate(raw.fecha_informe), fechaExamen: isoDate(raw.fecha_examen), examen: text(raw.examen, 160), tipoDocumento: kind };
}

const chile = (iso: string) => iso ? iso.split("-").reverse().join("-") : "";
export const REPORT_NOTE_PREFIX = "Informe";
/** Descripción con que se guarda: «Informe · INARAD · informe 28-11-2026 · Tomografía…». */
export function reportNote(fields: ReportFields, extra = ""): string {
  const parts = [REPORT_NOTE_PREFIX, fields.centro.trim(), fields.fechaInforme ? `informe ${chile(fields.fechaInforme)}` : "", fields.fechaExamen ? `examen ${chile(fields.fechaExamen)}` : "", fields.examen.trim(), fields.radiologo.trim() ? `firma ${fields.radiologo.trim()}` : "", extra.trim()];
  return parts.filter(Boolean).join(" · ");
}
export const isReportNote = (note: string) => note === REPORT_NOTE_PREFIX || note.startsWith(`${REPORT_NOTE_PREFIX} · `);
