/** Motor de preselección local del futuro importador. No contiene OAuth, llamadas a Gmail ni escrituras clínicas. */
import { INBOX_MAX_BYTES } from "./inbound-mail.ts";
import { normalizeRut, validRut } from "./dictation/patient-check.ts";

export const GMAIL_REPORT_PILOT_AVAILABLE = false;
export const GMAIL_REPORT_READ_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const normalize = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const clinical = /\b(?:radiograf(?:ia|ias|ico|ica|icos|icas)|tomograf(?:ia|ias|ico|ica|icos|icas)|imagenologia|panoramica|periapical|bite wing|cbct|pase medico|informe medico|informe clinico|examen(?:es)? medico(?:s)?|resultado(?:s)? de laboratorio|hemograma|interconsulta|certificado medico|resonancia magnetica)\b/;
const imagingTerms = /\b(?:radiograf(?:ia|ias|ico|ica|icos|icas)|tomograf(?:ia|ias|ico|ica|icos|icas)|imagenologia|panoramica|periapical|bite wing|cbct|centro radiologico)\b/;
const medicalTerms = /\b(?:pase medico|informe medico|informe clinico|examen(?:es)? medico(?:s)?|resultado(?:s)? de laboratorio|hemograma|interconsulta|certificado medico|resonancia magnetica)\b/;
const hint = (text: string) => {
  const value = normalize(text), imaging = imagingTerms.test(value), medical = medicalTerms.test(value);
  return imaging === medical ? "pendiente" as const : imaging ? "imagen" as const : "medico" as const;
};
const nonClinical = /\b(?:factura|facturas|boleta|boletas|cotizacion|cotizaciones|publicidad|promocion|contrato|liquidacion|recibo|comprobante de pago|newsletter|confirmacion de cita)\b/;
const supportedExtension = /\.(?:pdf|docx?|odt|rtf|jpe?g|png|webp)$/i;

export type PilotAttachment = { id: string; name: string; size: number; inline?: boolean };
export type PilotMessage = { id: string; owner: string; from: string; subject: string; snippet?: string; attachments: readonly PilotAttachment[]; hasPortalLink?: boolean };
export type PilotPatient = { id: number; name: string; rut?: string | null };
export type PilotWorkspace = { owner: string; patients: readonly PilotPatient[]; knownSenders: readonly string[] };
export type ReportCandidate = { messageId: string; attachmentId: string; reason: "clinico" | "centro" ; possiblePatientId: number | null; suggestedInbox: "imagen" | "medico" | "pendiente"; requiresReview: true };
export type PilotDecision = { status: "candidate" | "ignore" | "review" | "portal"; reason: string; candidates: ReportCandidate[] };

const blank = (status: PilotDecision["status"], reason: string): PilotDecision => ({ status, reason, candidates: [] });
const validAttachment = (file: PilotAttachment) => Boolean(file.id && supportedExtension.test(file.name) && Number.isSafeInteger(file.size) && file.size > 0 && file.size <= INBOX_MAX_BYTES && !file.inline && !nonClinical.test(normalize(file.name)));
const senderAddress = (value: string) => {
  const input = value.trim().toLowerCase();
  const address = input.match(/<([^<>]+)>$/)?.[1] ?? input;
  return /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(address) ? address : "";
};
function uniquePatient(text: string, patients: readonly PilotPatient[]): number | null {
  // Nunca usar coincidencias parciales de un solo nombre ni subir nombres o RUT a la consulta del proveedor.
  const words = " " + normalize(text) + " ";
  const nameMatches = patients.filter(p => {
    const name = normalize(p.name);
    return name.split(" ").filter(Boolean).length >= 2 && words.includes(" " + name + " ");
  });
  const ruts = [...text.matchAll(/\b(?:\d{1,2}(?:\.\d{3}){2}|\d{7,8})\s*-\s*[\dkK]\b/g)].map(m => m[0]).filter(validRut).map(normalizeRut);
  const uniqueRuts = [...new Set(ruts)];
  if (uniqueRuts.length) {
    if (uniqueRuts.length !== 1) return null;
    const matching = patients.filter(p => normalizeRut(p.rut ?? "") === uniqueRuts[0]);
    if (matching.length !== 1 || nameMatches.some(p => p.id !== matching[0].id)) return null;
    return matching[0].id;
  }
  return nameMatches.length === 1 ? nameMatches[0].id : null;
}

/** El alcance OAuth real es de lectura amplia. Consultas generales, no nombres/RUT de pacientes.
 * Ventana limitada; la fecha de inicio se fija al activar una integración futura, no se leen históricos por defecto.
 */
export function gmailReportQuery(afterUnixSeconds: number, knownSenders: readonly string[] = []): string {
  if (!Number.isSafeInteger(afterUnixSeconds) || afterUnixSeconds <= 0) throw new Error("fecha de inicio inválida");
  const senders = [...new Set(knownSenders.map(senderAddress).filter(s => /^[a-z0-9._+\-]+@[a-z0-9.-]+$/.test(s)))].slice(0, 30);
  return `in:inbox after:${afterUnixSeconds} { "centro radiológico" radiografía tomografía imagenología panorámica periapical CBCT "informe médico" "pase médico" hemograma "resultado de laboratorio" interconsulta "certificado médico" ${senders.map(s => `from:${s}`).join(" ")} }`;
}

/** Solo candidatos para la bandeja: el archivo definitivo será validado por contenido real y revisado por el profesional.
 * Una coincidencia de paciente nunca justifica importar correo ajeno a salud ni asignar a ficha.
 */
export function planReportMail(message: PilotMessage, workspace: PilotWorkspace): PilotDecision {
  if (!workspace.owner || message.owner !== workspace.owner) return blank("ignore", "cuenta_distinta");
  if (!message.id) return blank("ignore", "sin_identificador");
  const subject = normalize(message.subject);
  const mailText = [message.subject, message.snippet ?? ""].join(" ");
  const approvedSender = !!senderAddress(message.from) && workspace.knownSenders.some(s => senderAddress(s) === senderAddress(message.from));
  const recognized = clinical.test(normalize(mailText)) || /\bcentro radiologico\b/.test(normalize(message.from + " " + message.subject));
  const files = message.attachments.filter(validAttachment);
  if (nonClinical.test(subject) && !clinical.test(subject)) return blank("ignore", "administrativo");
  if (!files.length) return (recognized || approvedSender) && message.hasPortalLink ? blank("portal", "enlace_sin_adjunto_no_abrir") : blank("ignore", "sin_adjunto_compatible");
  const explicit = files.filter(f => clinical.test(normalize(f.name)));
  // Con varios adjuntos sin señal individual, no importar todos (pueden ser facturas, documentos privados, etc.).
  const eligible = recognized || approvedSender ? (explicit.length ? explicit : files.length === 1 ? files : []) : explicit;
  if (!eligible.length) {
    if (recognized || approvedSender) return blank("review", "adjuntos_ambiguos");
    // Una coincidencia por nombre/RUT puede justificar mirar metadatos, no absorber el archivo.
    if (uniquePatient(mailText, workspace.patients) !== null) return blank("review", "paciente_sin_indicio_clinico");
    return blank("ignore", "sin_indicio_clinico");
  }
  const candidates = eligible.slice(0, 5).map(f => ({
    messageId: message.id, attachmentId: f.id, reason: recognized || clinical.test(normalize(f.name)) ? "clinico" as const : "centro" as const,
    possiblePatientId: uniquePatient(mailText + " " + f.name, workspace.patients),
    suggestedInbox: hint(f.name) === "pendiente" ? hint(mailText) : hint(f.name),
    requiresReview: true as const,
  }));
  return { status: "candidate", reason: "revisar_documento_y_confirmar_ficha", candidates };
}

/** Aísla la consulta por cuenta y deduplica identificadores no sensibles. Solo usa metadatos entregados al piloto. */
export function scanReportMail(messages: readonly PilotMessage[], workspace: PilotWorkspace, alreadySeen: ReadonlySet<string> = new Set()) {
  const seen = new Set(alreadySeen);
  const decisions = messages.map(message => planReportMail(message, workspace));
  const candidates: ReportCandidate[] = [];
  for (const decision of decisions) for (const candidate of decision.candidates) {
    const key = JSON.stringify([workspace.owner, candidate.messageId, candidate.attachmentId]);
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push(candidate);
  }
  return { candidates, decisions };
}
