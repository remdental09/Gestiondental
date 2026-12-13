// Relectura de los documentos clínicos que Niza guarda o emite por voz (receta, certificado, orden, consentimiento).
// Solo se dice «verificado» si el folio releído de la base coincide: ficha, tipo, estado y, al emitir, el sello QR.
// Enviar por correo no se puede releer aquí: ese dato sigue siendo solo el aviso de la herramienta (emailed).
import { cleanMedications } from "./clinical-documents.ts";
type Raw = Record<string, unknown>;
/** Lee un folio de la ficha; devuelve la respuesta cruda del servidor (documents) o lanza si no hay red. */
export type DocumentRead = (patientId: number, documentId: number) => Promise<unknown>;

const record = (value: unknown): Raw | null => (value && typeof value === "object" && !Array.isArray(value) ? value as Raw : null);
const parse = (output: string): Raw | null => { try { return record(JSON.parse(output)); } catch { return null; } };

function documentOf(read: unknown, documentId: number): Raw | null | undefined {
  const body = record(read);
  if (!body || typeof body.error === "string" || !Array.isArray(body.documents)) return undefined;
  const found = body.documents.map(record).find(item => item?.id === documentId);
  return found ?? null;
}

const plain = (text: string) => text.normalize("NFC").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();

/** ¿Lo guardado conserva TODO lo confirmado? (el servidor recorta campos largos: un recorte no es «verificado») */
function sameContent(stored: unknown, expected: Raw): boolean {
  let body: Raw | null = null;
  try { body = record(typeof stored === "string" ? JSON.parse(stored) : stored); } catch { body = null; }
  if (!body) return false;
  return Object.entries(expected).every(([key, value]) => {
    if (typeof value !== "string") return true;
    const saved = typeof body![key] === "string" ? body![key] as string : "";
    return key === "medicamentos" ? saved === cleanMedications(value) : saved === plain(value);
  });
}

/** Agrega el resultado de la relectura al resultado de fill_clinical_document cuando guardó o emitió. */
export async function verifyDocumentWrite(args: Raw, output: string, patientId: number | undefined, read: DocumentRead, expected?: Raw | null): Promise<string> {
  const value = parse(output);
  if (!value || value.verified === true) return output;
  if (typeof value.error === "string" || value.needsVoiceConfirmation === true || value.needsConfirmation === true) return output;
  const saved = value.saved === true, emitted = value.emitted === true;
  const documentId = value.documentId;
  if (!saved && !emitted) return output; // no escribió nada nuevo
  if (!Number.isSafeInteger(documentId) || !Number.isSafeInteger(patientId) || (documentId as number) < 1 || (patientId as number) < 1) {
    return JSON.stringify({ ...value, verified: false, verificationUnavailable: true, verificationNote: "No se pudo releer para verificar. Dilo así: guardado, sin verificar." });
  }
  let doc: Raw | null | undefined;
  try { doc = documentOf(await read(patientId as number, documentId as number), documentId as number); } catch { doc = undefined; }
  if (doc === undefined) return JSON.stringify({ ...value, verified: false, verificationUnavailable: true, verificationNote: "No se pudo releer para verificar. Dilo así: guardado, sin verificar." });
  const kindOk = typeof args.kind !== "string" || !args.kind || doc?.kind === args.kind;
  const stateOk = emitted ? doc?.status === "emitido" && typeof doc?.verifyToken === "string" && !!doc.verifyToken : doc?.status === "borrador" || doc?.status === "emitido";
  const ok = !!doc && doc.patientId === patientId && kindOk && stateOk && typeof doc.content === "string" && !!doc.content.trim() && (!expected || sameContent(doc.content, expected));
  if (ok) return JSON.stringify({ ...value, verified: true, verifiedBy: "relectura" });
  return JSON.stringify({ ...value, verified: false, verificationFailed: true, message: "SpeakDent informó el documento, pero al releerlo no coincide con lo pedido. No lo repitas: pide revisar Documentación de la ficha." });
}
