import { and, desc, eq, gte, lt, lte, ne, or } from "drizzle-orm";
import { getDb } from "@/db";
import { evolutions, patients } from "@/db/schema";
import { cleanStoredNoteBody } from "@/lib/rich-text";

// Lectura completa de evoluciones para la voz y el conector: lista paginada (todas, no solo las 10 últimas)
// y el texto íntegro de una evolución. Solo lectura y siempre limitada a la cuenta autenticada.
const PAGE = 20;
const PREVIEW = 160;
const isDate = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const positive = (value: unknown) => { const n = Number(value); return Number.isSafeInteger(n) && n > 0 ? n : 0; };

export const evolutionReadTools = [
  {
    name: "list_patient_evolutions",
    title: "Listar todas las evoluciones de una ficha",
    description: "Lista todas las evoluciones vigentes de una ficha identificada, de la más reciente a la más antigua, 20 por página, con fecha, título y un extracto. Filtra opcionalmente por rango de fechas (fromDate/toDate AAAA-MM-DD). Usa nextCursor para seguir. Para leer una completa usa get_evolution. Para evolucionar la última cita usa lastVisit=true y patientId sin fechas ni cursor. Consulta la agenda y comprueba las evoluciones de esa fecha.",
    inputSchema: { type: "object", properties: { patientId: { type: "integer", description: "ID devuelto por find_patient" }, lastVisit: { type: "boolean", description: "Última cita, atención o control del paciente en agenda, aunque falte su evolución" }, fromDate: { type: "string", description: "Desde AAAA-MM-DD (opcional)" }, toDate: { type: "string", description: "Hasta AAAA-MM-DD (opcional)" }, cursor: { type: "string", description: "nextCursor de la página anterior" } }, required: ["patientId"], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "get_evolution",
    title: "Leer una evolución completa",
    description: "Devuelve el texto íntegro de una evolución de una ficha identificada, por su ID (de list_patient_evolutions, get_patient_record o find_evolutions_by_date).",
    inputSchema: { type: "object", properties: { patientId: { type: "integer" }, evolutionId: { type: "integer" } }, required: ["patientId", "evolutionId"], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
];

export async function listPatientEvolutions(ownerId: string, input: Record<string, unknown>) {
  const patientId = positive(input.patientId);
  if (!patientId) return { error: "Ficha inválida." };
  if ((input.fromDate !== undefined && !isDate(input.fromDate)) || (input.toDate !== undefined && !isDate(input.toDate))) return { error: "Usa fechas AAAA-MM-DD." };
  // Cursor «fecha|id»: el orden es fecha descendente y luego id descendente.
  let after: { date: string; id: number } | null = null;
  if (input.cursor !== undefined) {
    const [date, id] = String(input.cursor).split("|");
    if (!isDate(date) || !positive(id)) return { error: "Cursor inválido." };
    after = { date, id: positive(id) };
  }
  const db = getDb();
  const [patient] = await db.select({ id: patients.id, name: patients.name }).from(patients).where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId))).limit(1);
  if (!patient) return { error: "No encontré esa ficha." };
  if (input.lastVisit === true) {
    if (input.cursor !== undefined || input.fromDate !== undefined || input.toDate !== undefined)
      return {error:"Usa lastVisit solo con patientId."};
    const { lastPatientVisit } = await import("@/app/agenda-box-db");
    const visit = await lastPatientVisit(ownerId, patientId);
    const date = visit.clinicalDate ?? visit.candidateDate;
    const existing = date ? await db.select({ id: evolutions.id }).from(evolutions).where(and(
      eq(evolutions.ownerId, ownerId), eq(evolutions.patientId, patientId),
      eq(evolutions.clinicalDate, date), ne(evolutions.status, "anulada")
    )).orderBy(desc(evolutions.id)) : [];
    const nextQuestion = visit.nextQuestion ?? (existing.length > 1
      ? "Hay varias evoluciones del " + date + ". ¿Cuál quieres complementar?"
      : existing.length ? "Ya hay una evolución del " + date + ". ¿Quieres complementarla?" : undefined);
    return { patientId, ...visit, evolutionIds: existing.map(note => note.id), nextQuestion };
  }
  const rows = await db.select({ id: evolutions.id, clinicalDate: evolutions.clinicalDate, title: evolutions.title, body: evolutions.body })
    .from(evolutions)
    .where(and(
      eq(evolutions.ownerId, ownerId), eq(evolutions.patientId, patientId), ne(evolutions.status, "anulada"),
      isDate(input.fromDate) ? gte(evolutions.clinicalDate, input.fromDate) : undefined,
      isDate(input.toDate) ? lte(evolutions.clinicalDate, input.toDate) : undefined,
      after ? or(lt(evolutions.clinicalDate, after.date), and(eq(evolutions.clinicalDate, after.date), lt(evolutions.id, after.id))) : undefined,
    ))
    .orderBy(desc(evolutions.clinicalDate), desc(evolutions.id)).limit(PAGE + 1);
  const page = rows.slice(0, PAGE);
  const last = page[page.length - 1];
  return {
    patient,
    evolutions: page.map(row => { const body = cleanStoredNoteBody(row.body); return { id: row.id, clinicalDate: row.clinicalDate, title: row.title, preview: body.length > PREVIEW ? body.slice(0, PREVIEW) + "…" : body }; }),
    nextCursor: rows.length > PAGE && last ? `${last.clinicalDate}|${last.id}` : null,
  };
}

export async function getEvolution(ownerId: string, input: Record<string, unknown>) {
  const patientId = positive(input.patientId), evolutionId = positive(input.evolutionId);
  if (!patientId || !evolutionId) return { error: "Ficha o evolución inválida." };
  const [row] = await getDb().select({ id: evolutions.id, patientId: evolutions.patientId, clinicalDate: evolutions.clinicalDate, recordedAt: evolutions.recordedAt, title: evolutions.title, body: evolutions.body, status: evolutions.status })
    .from(evolutions).where(and(eq(evolutions.id, evolutionId), eq(evolutions.patientId, patientId), eq(evolutions.ownerId, ownerId))).limit(1);
  return row ? { found: true, evolution: { ...row, body: cleanStoredNoteBody(row.body) } } : { found: false, error: "No encontré esa evolución en la ficha." };
}
