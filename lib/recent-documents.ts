import type { ClinicalDocumentKind } from "@/lib/clinical-documents";

/** Filtros del resumen de documentos emitidos en Documentación. «receta» agrupa la común y la magistral; «presupuesto» viene de otra tabla (budgets). */
export type RecentDocumentFilter = "todos" | "receta" | "certificado" | "orden" | "consentimiento" | "presupuesto";
export const RECENT_DOCUMENT_FILTERS: { value: RecentDocumentFilter; label: string; one: string }[] = [
  { value: "todos", label: "Todos", one: "documento" },
  { value: "receta", label: "Recetas", one: "receta" },
  { value: "certificado", label: "Certificados", one: "certificado" },
  { value: "orden", label: "Órdenes", one: "orden" },
  { value: "consentimiento", label: "Consentimientos", one: "consentimiento" },
  { value: "presupuesto", label: "Presupuestos", one: "presupuesto" },
];
export const RECENT_PAGE_SIZE = 20;
export const RECENT_MAX_OFFSET = 200;
/** Ventana del conteo por tipo que encabeza el resumen. */
export const RECENT_SUMMARY_DAYS = 30;

export const isRecentDocumentFilter = (value: unknown): value is RecentDocumentFilter => RECENT_DOCUMENT_FILTERS.some(item => item.value === value);

/** Tipos guardados que entran en un filtro (vacío = todos). No se usa con «presupuesto», que no está en patient_documents. */
export const kindsForFilter = (filter: Exclude<RecentDocumentFilter, "presupuesto">): ClinicalDocumentKind[] =>
  filter === "todos" ? [] : filter === "receta" ? ["receta", "receta_magistral"] : [filter];

/** Qué tablas consulta cada filtro: «todos» mezcla documentos y presupuestos. */
export const filterIncludesDocuments = (filter: RecentDocumentFilter) => filter !== "presupuesto";
export const filterIncludesBudgets = (filter: RecentDocumentFilter) => filter === "todos" || filter === "presupuesto";

/** Fila del resumen: un documento clínico emitido o un presupuesto (folios de tablas distintas, pueden repetirse). */
export type RecentSource = "documento" | "presupuesto";
export type RecentEntry = { source: RecentSource; id: number; issuedAt: string };
export const recentEntryKey = (entry: { source?: RecentSource; id: number }) => `${entry.source ?? "documento"}:${entry.id}`;

/**
 * Mezcla dos listas ya ordenadas (más reciente primero) y devuelve la página pedida.
 * Cada lista debe traer al menos offset + limit filas desde el principio para que la página sea exacta.
 */
export function mergeRecentPage<T extends RecentEntry>(documents: T[], budgets: T[], offset: number, limit: number): T[] {
  const newer = (a: T, b: T) => a.issuedAt !== b.issuedAt ? a.issuedAt > b.issuedAt : a.id !== b.id ? a.id > b.id : a.source === "documento";
  const merged: T[] = [];
  let i = 0, j = 0;
  while (merged.length < offset + limit && (i < documents.length || j < budgets.length)) {
    if (j >= budgets.length || (i < documents.length && newer(documents[i], budgets[j]))) merged.push(documents[i++]);
    else merged.push(budgets[j++]);
  }
  return merged.slice(offset);
}

/** Desplazamiento de página válido: entero ≥ 0, múltiplo de lo que se pide, con tope para no recorrer todo el historial. */
export const parseRecentOffset = (value: string | null): number | null => {
  if (value === null || value === "") return 0;
  const offset = Number(value);
  return Number.isSafeInteger(offset) && offset >= 0 && offset <= RECENT_MAX_OFFSET ? offset : null;
};

/** Suma el conteo por tipo (desde la consulta agrupada) en los filtros que ve el profesional. */
export function summarizeKindCounts(rows: { kind: string; total: number }[]): Record<Exclude<RecentDocumentFilter, "todos">, number> & { todos: number } {
  const out = { todos: 0, receta: 0, certificado: 0, orden: 0, consentimiento: 0, presupuesto: 0 };
  for (const row of rows) {
    const total = Number(row.total) || 0;
    const key = row.kind === "receta_magistral" ? "receta" : row.kind;
    if (key === "receta" || key === "certificado" || key === "orden" || key === "consentimiento" || key === "presupuesto") out[key] += total;
    out.todos += total;
  }
  return out;
}

const dayKey = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);

/** Encabezado de día en hora de Chile: «Hoy», «Ayer» o la fecha. */
export function recentDayLabel(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Fecha sin registrar";
  const key = dayKey(date);
  if (key === dayKey(now)) return "Hoy";
  if (key === dayKey(new Date(now.getTime() - 86_400_000))) return "Ayer";
  const sameYear = key.slice(0, 4) === dayKey(now).slice(0, 4);
  return new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", weekday: "long", day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) }).format(date).replace(/^./, c => c.toUpperCase());
}

/** Hora de emisión en Chile (HH:MM). */
export const recentTime = (iso: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
};

/** Agrupa por día manteniendo el orden recibido (más reciente primero). */
export function groupRecentByDay<T extends { issuedAt: string }>(items: T[], now: Date = new Date()): { label: string; items: T[] }[] {
  const groups: { label: string; items: T[] }[] = [];
  for (const item of items) {
    const label = recentDayLabel(item.issuedAt, now);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(item); else groups.push({ label, items: [item] });
  }
  return groups;
}

/** «Últimos 30 días: 12 recetas · 1 certificado». */
export function recentSummaryText(counts: Record<RecentDocumentFilter, number>, days: number): string {
  if (!counts.todos) return `Últimos ${days} días: ningún documento emitido`;
  const parts = RECENT_DOCUMENT_FILTERS.filter(item => item.value !== "todos" && counts[item.value] > 0)
    .map(item => `${counts[item.value]} ${counts[item.value] === 1 ? item.one : item.label.toLowerCase()}`);
  return `Últimos ${days} días: ${parts.join(" · ")}`;
}
