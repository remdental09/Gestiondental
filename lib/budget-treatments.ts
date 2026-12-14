/**
 * Lo planificado en los presupuestos de una ficha, para escribir la evolución «según el presupuesto» (pedido de
 * Luis y Alejandro, dic-2026: Niza decía que no podía leer el presupuesto). Solo lectura y SIN DINERO: ni valores,
 * ni descuentos, ni saldos; solo qué tratamiento, dónde y en qué estado, con la frase clínica lista para la nota.
 * Puro (sin red ni base de datos) para poder probarlo.
 */
import { itemStatus, itemTeeth, ITEM_STATUS_LABEL, type BudgetItem, type ItemStatus } from "./budget-plans.ts";
import { budgetStatus, budgetStatusLabel } from "./budget-status.ts";
import { clinicalProcedureName, clinicalWhere } from "./clinical-procedure-text.ts";

export type BudgetTreatmentRow = { id: number; title: string; status: string; createdAt: string; items: BudgetItem[]; isAlternative: boolean };
export type BudgetTreatment = {
  budgetId: number; index: number;
  /** «Restauración de resina compuesta en pieza 2.1, cara M»: sin código del arancel. */
  treatment: string;
  /** Frase para el relato de la evolución: «Se realiza restauración de resina compuesta en pieza 2.1, cara M.» */
  clinicalSentence: string;
  status: ItemStatus; statusLabel: string;
  startedOn: string | null; doneOn: string | null;
  /** Terminado o iniciado en la fecha de atención consultada. */
  onDate: boolean;
};
export type BudgetTreatmentsView = {
  readOnly: true; clinicalDate: string;
  budgets: { budgetId: number; title: string; status: string; alternative: boolean; treatments: BudgetTreatment[] }[];
  /** Lo que el presupuesto ya marca como hecho o iniciado en esa fecha. */
  onDate: BudgetTreatment[];
  /** Lo que sigue pendiente o en curso (candidatos a «lo que hice hoy»). */
  open: BudgetTreatment[];
};

const lower = (text: string) => text.charAt(0).toLocaleLowerCase("es-CL") + text.slice(1);

export function budgetTreatmentsView(rows: BudgetTreatmentRow[], clinicalDate: string): BudgetTreatmentsView {
  const budgets = rows
    .filter((row) => budgetStatus({ items: row.items, status: row.status, createdOn: row.createdAt.slice(0, 10) }, clinicalDate) !== "alta" || row.items.some((item) => item.doneOn === clinicalDate))
    .map((row) => ({
      budgetId: row.id,
      title: row.title,
      status: budgetStatusLabel(budgetStatus({ items: row.items, status: row.status, createdOn: row.createdAt.slice(0, 10) }, clinicalDate)),
      alternative: row.isAlternative,
      treatments: row.items.map((item, index): BudgetTreatment => {
        const treatment = `${clinicalProcedureName(item.label)}${clinicalWhere({ teeth: itemTeeth(item), surfaces: item.surfaces, zone: item.zone, name: item.label })}${item.area ? ` (${item.area})` : ""}`;
        const status = itemStatus(item);
        const finishing = status === "iniciada" ? "Se continúa " : "Se realiza ";
        return {
          budgetId: row.id, index, treatment,
          clinicalSentence: `${finishing}${lower(treatment)}.`,
          status, statusLabel: ITEM_STATUS_LABEL[status],
          startedOn: item.startedOn ?? null, doneOn: item.doneOn ?? null,
          onDate: item.doneOn === clinicalDate || (status === "iniciada" && item.startedOn === clinicalDate),
        };
      }),
    }));
  const all = budgets.flatMap((budget) => budget.treatments);
  return {
    readOnly: true, clinicalDate, budgets,
    onDate: all.filter((item) => item.onDate),
    open: all.filter((item) => item.status === "pendiente" || item.status === "iniciada"),
  };
}
