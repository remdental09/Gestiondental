/** Lectura de informes radiológicos, exámenes médicos y pases (normalmente PDF): identificación del documento. No interpreta el contenido clínico. */
export const REPORT_MAX_BYTES = 10 * 1024 * 1024;
export const REPORT_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;

export type ReportFields = { centro: string; fechaInforme: string; fechaExamen: string; examen: string; radiologo: string };
export const DOC_KINDS = ["informe", "radiografia", "tomografia", "examen", "pase", "dispositivo", "otro"] as const;
export type DocKind = typeof DOC_KINDS[number];
/** Lo que se lee del documento: los campos que se guardan más el paciente (solo para sugerir la ficha) y qué es el archivo. */
export type ReportReading = ReportFields & { paciente: string; rut: string; resumen: string; tipoDocumento: DocKind };

/** Exámenes médicos, pases y fotos de dispositivos médicos van a su propia bandeja; todo lo demás sigue en «Imagenología recibida». */
export type MedicalKind = "examen" | "pase" | "dispositivo";
export const isMedicalKind = (kind: string): kind is MedicalKind => kind === "examen" || kind === "pase" || kind === "dispositivo";
/** Los mismos tipos, para las consultas a `report_inbox`. */
export const MEDICAL_KINDS_SQL = "('examen', 'pase', 'dispositivo')";
export const MEDICAL_LABEL = { examen: "Examen médico", pase: "Pase médico", dispositivo: "Dispositivo médico" } as const;
/** Con qué tipo se guarda la imagen en la ficha: un dispositivo médico es un producto con trazabilidad. */
export const MEDICAL_IMAGE_KIND = { examen: "Examen médico", pase: "Pase médico", dispositivo: "Producto biomédico" } as const;
export const SUMMARY_MAX = 900;

export const REPORT_PROMPT = [
  "Lees un archivo que llegó por correo a una consulta dental: de un centro radiológico (informe, radiografía o tomografía) o de un laboratorio, médico, enfermera u otro profesional de salud (examen o pase médico), o es la foto de un dispositivo médico. Devuelves datos de identificación; no interpretas hallazgos.",
  "tipo_documento: «informe» si es un texto informado por un radiólogo; «radiografia» si es una radiografía 2D (periapical, bite-wing, panorámica, etc.) sin informe; «tomografia» si son cortes o reconstrucciones de tomografía sin informe; «examen» si es un resultado de laboratorio u otro examen médico que no es imagenología dental (sangre, orina, coagulación, biopsia, electrocardiograma, etc.); «pase» si un médico u otro profesional de salud responde o certifica cómo atender al paciente (pase médico, interconsulta respondida, certificado, indicaciones previas a un procedimiento); «dispositivo» si es la foto de un dispositivo médico, de su envase, etiqueta o tarjeta de identificación (implante dental, pilar, tornillo, injerto, membrana, sutura, marcapasos, prótesis, stent, etc.; suele traer REF, LOT, SN, fecha de vencimiento, símbolos de esterilidad, código de barras o QR, y no resultados de un paciente); «otro» si no se puede decir.",
  "Si es «dispositivo»: centro es la marca o el fabricante impreso; examen es qué dispositivo es, como está impreso; radiologo, fecha_informe, fecha_examen y resumen van null (las fechas de fabricación y vencimiento no son la fecha del documento); paciente solo si el nombre está en el correo, en el nombre del archivo o escrito en la tarjeta del paciente, nunca el del fabricante o representante.",
  "centro: el nombre del centro radiológico, laboratorio, centro de salud o consulta que emitió el documento, tal como aparece en el logotipo, encabezado o pie (la marca o institución, sin dirección ni teléfono). No es la clínica que derivó al paciente. Si no se ve, null.",
  "radiologo: el nombre de quien firma el informe, examen o pase (por ejemplo «Dr. Claudio Godoy Téllez»), sin su especialidad. Si no hay firma, null.",
  "paciente: el nombre del paciente tal como está escrito en el documento. Se usa solo para sugerir la ficha. Si no aparece, null.",
  "rut: el RUT del paciente tal como está escrito; nunca el del profesional ni el de la institución. Si no aparece claramente como del paciente, null.",
  "fecha_informe: la fecha en que se emitió el informe, como AAAA-MM-DD. En formato chileno 28-11-2026 es 28 de noviembre. Si no hay fecha, null.",
  "fecha_examen: la fecha en que se tomó la radiografía o el examen, solo si el documento la indica expresamente (por ejemplo en el encabezado de una tomografía o en la propia imagen); si solo hay una fecha de informe, null.",
  "examen: el tipo de examen o el motivo del pase, en pocas palabras, copiado del documento (por ejemplo «Radiografía panorámica», «Hemograma e INR» o «Pase para exodoncia»). Si no se ve, null.",
  "resumen: solo para «examen» y «pase»; para lo demás, null. Copia textual y breve de lo que el documento dice: en un pase, la conclusión y las indicaciones (qué suspender, cuándo, cuidados); en un examen, la conclusión escrita o, si no la hay, los valores que el propio documento marca como alterados y los de coagulación o glicemia, con su unidad. No interpretes, no redactes con tus palabras, no agregues recomendaciones. Si no se lee con claridad, null.",
  "Si junto al archivo viene el correo en que llegó (asunto, nombre del archivo y texto, a veces con un reenvío), úsalo para completar lo que el archivo no muestra: el nombre del paciente suele estar en el asunto o en el nombre del archivo (puede venir como APELLIDO_NOMBRE); el centro radiológico, en el remitente original, el reenvío o la firma del correo; la fecha, en el encabezado del correo. Lo que dice el archivo manda sobre el correo. Ignora saludos, direcciones y teléfonos.",
  "Fuera de «resumen», no devuelvas edad, diagnóstico ni hallazgos. No inventes datos: si algo no aparece claramente, usa null.",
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
  type: "object", additionalProperties: false, required: ["tipo_documento", "centro", "radiologo", "paciente", "rut", "fecha_informe", "fecha_examen", "examen", "resumen"],
  properties: { tipo_documento: { type: "string", enum: [...DOC_KINDS] }, centro: FIELD, radiologo: FIELD, paciente: FIELD, rut: FIELD, fecha_informe: FIELD, fecha_examen: FIELD, examen: FIELD, resumen: FIELD },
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
  return { centro: text(raw.centro, 120), radiologo: text(raw.radiologo, 120), paciente: text(raw.paciente, 160), fechaInforme: isoDate(raw.fecha_informe), fechaExamen: isoDate(raw.fecha_examen), examen: text(raw.examen, 160), rut: text(raw.rut, 20), resumen: kind === "examen" || kind === "pase" ? text(raw.resumen, SUMMARY_MAX) : "", tipoDocumento: kind };
}

const chile = (iso: string) => iso ? iso.split("-").reverse().join("-") : "";
export const REPORT_NOTE_PREFIX = "Informe";
/** Descripción con que se guarda: «Informe · INARAD · informe 28-11-2026 · Tomografía…». */
export function reportNote(fields: ReportFields, extra = ""): string {
  const parts = [REPORT_NOTE_PREFIX, fields.centro.trim(), fields.fechaInforme ? `informe ${chile(fields.fechaInforme)}` : "", fields.fechaExamen ? `examen ${chile(fields.fechaExamen)}` : "", fields.examen.trim(), fields.radiologo.trim() ? `firma ${fields.radiologo.trim()}` : "", extra.trim()];
  return parts.filter(Boolean).join(" · ");
}
/** Descripción de un examen o pase: «Pase médico · Cesfam · 28-11-2026 · Pase para exodoncia · firma Dra. … · indicaciones». */
export function medicalNote(kind: MedicalKind, fields: { center: string; signer: string; date: string; exam: string; summary: string }): string {
  const parts = [MEDICAL_LABEL[kind], fields.center.trim(), chile(fields.date), fields.exam.trim(), fields.signer.trim() ? `firma ${fields.signer.trim()}` : "", fields.summary.trim()];
  return parts.filter(Boolean).join(" · ");
}
export const isReportNote = (note: string) => note === REPORT_NOTE_PREFIX || note.startsWith(`${REPORT_NOTE_PREFIX} · `);
