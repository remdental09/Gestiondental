/**
 * Dictado de documentos (hoy: certificado médico). El clínico dicta, la IA ordena el texto en los campos del documento y
 * él revisa y corrige antes de guardar el borrador. Este módulo solo normaliza y no depende de la IA ni del navegador.
 */
export const DICTATABLE_DOCUMENT_KINDS = ["certificado"] as const;
export type DictatableDocumentKind = (typeof DICTATABLE_DOCUMENT_KINDS)[number];
export const isDictatableDocumentKind = (value: unknown): value is DictatableDocumentKind => typeof value === "string" && (DICTATABLE_DOCUMENT_KINDS as readonly string[]).includes(value);

/** Mismos límites que `clinical-documents.ts` para cada campo del certificado. */
const LIMITS: Record<DictatableDocumentKind, Record<string, number>> = { certificado: { motivo: 800, observaciones: 1800, vigencia: 300 } };
export const DOCUMENT_DICTATION_MAX_CHARS = 4000;

const clean = (value: unknown, max: number, multiline: boolean) => {
  if (typeof value !== "string") return "";
  const text = multiline ? value.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n") : value.replace(/\s+/g, " ");
  return text.trim().slice(0, max);
};

/** Deja solo los campos del documento, como texto limpio y dentro de su límite. Lo que la IA no devolvió queda vacío. */
export function normalizeDocumentDictation(kind: DictatableDocumentKind, raw: unknown): Record<string, string> {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  return Object.fromEntries(Object.entries(LIMITS[kind]).map(([key, max]) => [key, clean(source[key], max, key === "observaciones")]));
}

/** Sin IA: lo dictado queda como motivo para que el clínico lo ordene a mano. */
export function localDocumentFromText(kind: DictatableDocumentKind, text: string): Record<string, string> {
  return normalizeDocumentDictation(kind, { motivo: text });
}

/** Campos que el dictado completó (los que vienen con texto), para avisarlo y no pisar en vano lo ya escrito. */
export const filledKeys = (content: Record<string, string>) => Object.entries(content).filter(([, value]) => value.trim()).map(([key]) => key);
