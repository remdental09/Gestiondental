import { cleanMedications, parseMedications, MEDICATION_MAX } from "./clinical-documents.ts";

/**
 * Dictado de recetas y certificados médicos. El clínico dicta, la IA ordena el texto en los campos del documento y
 * él revisa y corrige antes de guardar el borrador. Este módulo solo normaliza y no depende de la IA ni del navegador.
 */
export const DICTATABLE_DOCUMENT_KINDS = ["certificado", "receta"] as const;
export type DictatableDocumentKind = (typeof DICTATABLE_DOCUMENT_KINDS)[number];
export const isDictatableDocumentKind = (value: unknown): value is DictatableDocumentKind => typeof value === "string" && (DICTATABLE_DOCUMENT_KINDS as readonly string[]).includes(value);

/** Mismos límites que `clinical-documents.ts` para cada campo del certificado. */
const LIMITS: Record<DictatableDocumentKind, Record<string, number>> = {
  certificado: { motivo: 800, observaciones: 1800, vigencia: 300 },
  receta: { medicamentos: 6000, prescripcion: 3000, instrucciones: 1800 },
};
export const DOCUMENT_DICTATION_MAX_CHARS = 4000;

const clean = (value: unknown, max: number, multiline: boolean) => {
  if (typeof value !== "string") return "";
  const text = multiline ? value.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n") : value.replace(/\s+/g, " ");
  return text.trim().slice(0, max);
};

/** Deja solo los campos del documento, como texto limpio y dentro de su límite. Lo que la IA no devolvió queda vacío. */
export function normalizeDocumentDictation(kind: DictatableDocumentKind, raw: unknown): Record<string, string> {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  if (kind === "receta") {
    let medications: unknown = source.medicamentos;
    if (typeof medications === "string") { try { medications = JSON.parse(medications); } catch { medications = []; } }
    return {
      medicamentos: cleanMedications(medications),
      prescripcion: clean(source.prescripcion, 3000, true),
      instrucciones: clean(source.instrucciones, 1800, true),
    };
  }
  return Object.fromEntries(Object.entries(LIMITS[kind]).map(([key, max]) => [key, clean(source[key], max, key === "observaciones")]));
}

/** Sin IA: lo dictado queda como motivo para que el clínico lo ordene a mano. */
export function localDocumentFromText(kind: DictatableDocumentKind, text: string): Record<string, string> {
  return kind === "receta"
    ? normalizeDocumentDictation(kind, { prescripcion: text })
    : normalizeDocumentDictation(kind, { motivo: text });
}

/** Campos que el dictado completó (los que vienen con texto), para avisarlo y no pisar en vano lo ya escrito. */
export const filledKeys = (content: Record<string, string>) => Object.entries(content).filter(([, value]) => value.trim()).map(([key]) => key);

const WRITTEN_LABEL: Record<string, string> = { motivo: "Motivo del certificado", observaciones: "Observaciones", vigencia: "Fecha o vigencia" };

/** Hay algo que redactar: motivo u observaciones. La fecha sola no basta. */
export const canRewriteDocument = (content: Record<string, string>) => Boolean(content.motivo?.trim() || content.observaciones?.trim());

/** Lo escrito a mano, con el nombre de cada campo, para pedirle a la IA que mejore la redacción. */
export function writtenDocumentText(kind: DictatableDocumentKind, content: Record<string, string>): string {
  return Object.keys(LIMITS[kind]).filter(key => content[key]?.trim()).map(key => `${WRITTEN_LABEL[key] ?? key}: ${content[key]!.trim()}`).join("\n");
}

/** Aplica la redacción de la IA sobre lo escrito: un campo que la IA devolvió vacío conserva el texto del clínico. */
export function mergeRewrite(kind: DictatableDocumentKind, written: Record<string, string>, rewritten: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.keys(LIMITS[kind]).map(key => [key, rewritten[key]?.trim() ? rewritten[key]! : written[key] ?? ""]));
}

/**
 * Mezcla un dictado con lo que ya está en el formulario. Los medicamentos dictados se AGREGAN a los que ya había (antes el dictado
 * reemplazaba toda la lista y el borrador quedaba con un solo medicamento); los demás campos se reemplazan solo si el dictado trajo texto.
 */
export function mergeDictation(previous: Record<string, string>, filled: Record<string, string>): Record<string, string> {
  const next = { ...previous, ...Object.fromEntries(Object.entries(filled).filter(([key, value]) => key !== "medicamentos" && value.trim())) };
  if (filled.medicamentos?.trim()) {
    const merged = [...parseMedications(previous.medicamentos), ...parseMedications(filled.medicamentos)].slice(0, MEDICATION_MAX);
    next.medicamentos = merged.length ? JSON.stringify(merged) : previous.medicamentos ?? "";
  }
  return next;
}
