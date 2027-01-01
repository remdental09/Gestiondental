import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { budgets, patients } from "@/db/schema";
import { decodeBudgetData } from "@/lib/budget-plans";
import { budgetTreatmentsView, type BudgetTreatmentRow } from "@/lib/budget-treatments";

// Tratamientos de los presupuestos de una ficha, en lenguaje clínico y sin dinero, para que Niza y el conector
// escriban la evolución «según el presupuesto». Solo lectura y siempre limitado a la cuenta autenticada.
const isDate = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const todayInChile = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export const budgetTreatmentsTool = {
  name: "list_budget_treatments",
  title: "Tratamientos del presupuesto (sin valores)",
  description: "Lee de una ficha identificada los tratamientos de sus presupuestos, en lenguaje clínico y SIN valores, descuentos ni saldos: tratamiento, pieza o zona, estado y la frase clínica para la evolución (clinicalSentence). onDate trae lo que el presupuesto ya marca hecho o iniciado en clinicalDate; open, lo pendiente o en curso. Úsala para escribir la evolución según el presupuesto. Solo lectura: no cambia estados ni presupuestos.",
  inputSchema: { type: "object", properties: { patientId: { type: "integer", description: "ID devuelto por find_patient" }, clinicalDate: { type: "string", description: "Fecha de atención AAAA-MM-DD; omitir si es hoy" } }, required: ["patientId"], additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
};

export async function listBudgetTreatments(ownerId: string, input: Record<string, unknown>) {
  const patientId = Number(input.patientId);
  if (!Number.isSafeInteger(patientId) || patientId <= 0) return { found: false, error: "El ID de paciente no es válido." };
  if (input.clinicalDate !== undefined && !isDate(input.clinicalDate)) return { found: false, error: "Usa la fecha AAAA-MM-DD." };
  const clinicalDate = isDate(input.clinicalDate) ? input.clinicalDate : todayInChile();
  const db = getDb();
  const [patient] = await db.select({ id: patients.id, name: patients.name }).from(patients)
    .where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId))).limit(1);
  if (!patient) return { found: false, error: "No encontré esa ficha en Gestión Dental." };
  const stored = await db.select({ id: budgets.id, title: budgets.title, status: budgets.status, createdAt: budgets.createdAt, items: budgets.items })
    .from(budgets).where(and(eq(budgets.ownerId, ownerId), eq(budgets.patientId, patientId))).orderBy(asc(budgets.id)).limit(50);
  const rows: BudgetTreatmentRow[] = [];
  let unreadable = 0;
  for (const row of stored) {
    try {
      const data = decodeBudgetData(row.items);
      rows.push({ id: row.id, title: row.title, status: row.status, createdAt: row.createdAt, items: data.items, isAlternative: data.isAlternative });
    } catch { unreadable += 1; }
  }
  const view = budgetTreatmentsView(rows, clinicalDate);
  return {
    found: true, patient, ...view,
    ...(unreadable ? { unreadableBudgets: unreadable } : {}),
    ...(view.budgets.length ? {} : { message: "La ficha no tiene presupuestos con tratamientos vigentes." }),
  };
}
