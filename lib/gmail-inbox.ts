import type { ReportReading } from "./report-reading.ts";

export const GMAIL_IMPORT_WINDOW = 3600;
export const GMAIL_IMPORT_OVERLAP = 600;
export const GMAIL_IMPORT_PAGE = 4;
export const GMAIL_MAX_MESSAGE_BYTES = 20 * 1024 * 1024;
// Gmail applies the first filter before returning message IDs. No broad inbox download.
export const GMAIL_IMPORT_CANDIDATES = 'has:attachment -in:spam -in:trash -in:sent -in:drafts {radiografia radiografía radiografias radiografías radiologico radiológico radiologia radiología panoramica panorámica periapical tomografia tomografía CBCT DICOM bitewing "bite wing" odontologia odontología "foto clínica" intraoral "examen medico" "examen médico" laboratorio hemograma coagulacion coagulación glicemia biopsia electrocardiograma "pase medico" "pase médico" "certificado medico" "certificado médico" interconsulta "medical report" xray "x-ray" radiology}';
export function gmailClinicalQuery(from: number, until: number) {
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(until) || from < 1 || until <= from) throw new Error("Ventana Gmail inválida");
  return GMAIL_IMPORT_CANDIDATES + " after:" + Math.max(1,from-1) + " before:" + until;
}
const fold = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[_-]+/g," ");
const clinical = /\b(radiograf\w*|radiolog\w*|panoramic\w*|periapical\w*|tomograf\w*|cbct|dicom|bite\s?wing|odontolog\w*|intraoral\w*|foto(?:grafia)?\s+clinica|examen(?:es)?\s+medic\w*|laboratorio|hemograma|coagulacion|glicemia|biopsia|electrocardiograma|pase\s+medic\w*|certificado\s+medic\w*|interconsulta|medical\s+report|x\s?ray|radiology)\b/;
const unrelated = /\b(factura|boleta|cotizacion|presupuesto|comprobante|voucher|recibo|publicidad|promocion|newsletter|contrato|liquidacion|nomina|curriculum|pasaporte|vacaciones|selfie|logo|firma|banner)\b/;
export function clinicalAttachmentCandidate(name: string, subject: string, body: string) {
  const file = fold(name), title = fold(subject), snippet = fold(body.slice(0,3000));
  if (unrelated.test(file) || unrelated.test(title)) return false;
  return clinical.test(file) || clinical.test(title) || clinical.test(snippet);
}
/** Accept only positive clinical classification. Unknown and ambiguous files are not persisted. */
export function acceptedGmailReading(reading: ReportReading | null, contentType: string): boolean {
  if (!reading || !["informe","radiografia","tomografia","foto","examen","pase"].includes(reading.tipoDocumento)) return false;
  if (reading.tipoDocumento === "foto" && !contentType.startsWith("image/")) return false;
  if (["informe","examen","pase"].includes(reading.tipoDocumento)) return Boolean(reading.examen && (reading.centro || reading.radiologo || reading.paciente || reading.rut));
  return true;
}
export function inboxWindow(scanFrom:number, activatedAt:number, scanUntil:number, now:number) {
  const from=Math.max(activatedAt,scanFrom);
  const until=scanUntil || Math.min(now,Math.max(from+1,from+GMAIL_IMPORT_WINDOW));
  return until>from?{from,until}:null;
}
export function nextInboxWindow(from:number,until:number,activatedAt:number,now:number) {
  // Never rewind more than overlap; older backlogs advance an hour at a time.
  return Math.max(activatedAt,from,until-(until>=now-5?GMAIL_IMPORT_OVERLAP:0));
}
export function gmailDecode(value:string):Uint8Array {
  if (!/^[A-Za-z0-9_-]*={0,2}$/.test(value)) throw new Error("Codificación Gmail inválida");
  return Uint8Array.from(atob(value.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
}
export async function inboxDigest(data:Uint8Array|string):Promise<string>{
  const bytes=typeof data==="string"?new TextEncoder().encode(data):data;
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new Uint8Array(bytes))),b=>b.toString(16).padStart(2,"0")).join("");
}
