import { CLINICAL_DOCUMENT_KINDS, isClinicalDocumentKind } from "./clinical-documents.ts";

export const listClinicalDocumentsTool = {
  type: "function" as const,
  name: "list_clinical_documents",
  strict: false,
  description: "Consulta los documentos clínicos de un paciente identificado con find_patient. Sin kind lista todos los tipos y estados, incluidos borradores, emitidos, anulados y reemplazados. Con kind filtra por tipo. Si hay nextOffset continúa con offset para ver las páginas restantes. Usa el folio exacto para gestionar un documento existente. No modifica ni envía documentos y no requiere abrir la ficha.",
  parameters: {
    type: "object", additionalProperties: false, required: ["patientId"],
    properties: {
      patientId: { type: "integer", minimum: 1 },
      kind: { type: "string", enum: [...CLINICAL_DOCUMENT_KINDS] },
      offset: { type: "integer", minimum: 0, description: "nextOffset de la página anterior." },
    },
  },
};

export async function runListClinicalDocuments(args: Record<string, unknown>, request: typeof fetch = fetch): Promise<Record<string, unknown>> {
  const { patientId, kind } = args;
  const offset = args.offset ?? 0;
  if (typeof patientId !== "number" || !Number.isSafeInteger(patientId) || patientId < 1 ||
      (kind !== undefined && !isClinicalDocumentKind(kind)) ||
      typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000)
    return { ok: false, message: "Indica una ficha, tipo y página válidos." };
  const params = new URLSearchParams({ patientId: String(patientId), catalogo: "1", desde: String(offset) });
  if (kind !== undefined) params.set("kind", kind as string);
  try {
    const response = await request("/api/documentos?" + params, { cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(15000) });
    const data = await response.json() as { documents?: unknown; nextOffset?: unknown; error?: string };
    if (!response.ok || !Array.isArray(data.documents)) return { ok: false, message: data.error || "No se pudieron consultar los documentos." };
    return { ok: true, patientId, documents: data.documents, nextOffset: data.nextOffset ?? null };
  } catch {
    return { ok: false, message: "No se pudieron consultar los documentos. Puedes repetir la lectura." };
  }
}
