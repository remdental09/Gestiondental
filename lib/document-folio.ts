import { parseMedications, splitPrescriptionLines } from "./clinical-documents.ts";

export const documentFolio = (id: number) => String(id).padStart(5, "0");
type FolioDocument = { id: number; patientId: number; kind: string; status: string; title: string; content: string; createdAt: string; issuedAt?: string };
export const isUsableDocument = (doc: FolioDocument) => doc.status === "borrador" || doc.status === "emitido";
/** No elegir por antigüedad ni por una vista previa anterior. */
export function selectDocumentByFolio<T extends FolioDocument>(documents: T[], patientId: number, kind: string, wanted?: unknown) {
  const matching = documents.filter(doc => doc.patientId === patientId && doc.kind === kind);
  const candidates = matching.filter(isUsableDocument);
  const specified = wanted !== undefined;
  const id = typeof wanted === "number" ? wanted : typeof wanted === "string" && /^\d+$/.test(wanted) ? Number(wanted) : NaN;
  const exact = specified && Number.isSafeInteger(id) && id > 0 ? matching.find(doc => doc.id === id) : undefined;
  const selected = specified ? exact && isUsableDocument(exact) ? exact : null : candidates.length === 1 ? candidates[0]! : null;
  return { selected, candidates, specified };
}
export function describeDocumentFolio(doc: FolioDocument) {
  let content: Record<string, unknown> = {};
  try { const value = JSON.parse(doc.content); if (value && typeof value === "object" && !Array.isArray(value)) content = value; } catch { /* contenido anterior ilegible */ }
  const prescription = typeof content.prescripcion === "string" ? content.prescripcion : "";
  const medications = doc.kind === "receta" ? [...parseMedications(content.medicamentos).map(m => m.nombre), ...splitPrescriptionLines(prescription).map(m => m.name)] : [];
  const summary = medications.length ? medications.join(", ") : doc.kind === "receta_magistral" ? prescription : "";
  return { documentId: doc.id, folio: documentFolio(doc.id), title: doc.title, status: doc.status, date: doc.issuedAt || doc.createdAt, summary: summary.slice(0, 250) };
}
