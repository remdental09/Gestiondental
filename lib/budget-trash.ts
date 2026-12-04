/** Papelera de presupuestos: plazo y advertencia antes de eliminar. */
import { budgetTotals, itemStatus, type BudgetItem } from "./budget-plans.ts";

export const TRASH_DAYS = 30;
const DAY = 86_400_000;

/** Fecha límite: lo eliminado antes de ella ya no se puede restaurar y se borra. */
export const trashCutoff = (now: Date) => new Date(now.getTime() - TRASH_DAYS * DAY).toISOString();

export const trashDaysLeft = (deletedAt: string, now: Date) =>
  Math.max(0, Math.ceil((Date.parse(deletedAt) + TRASH_DAYS * DAY - now.getTime()) / DAY));

/** Advertencia previa a eliminar: qué se va, qué se pierde de vista y hasta cuándo se puede recuperar. */
export function deleteBudgetWarning(budget: { title: string; items: BudgetItem[] }, alternatives: number): string {
  const started = budget.items.filter(item => itemStatus(item) === "iniciada").length;
  const done = budget.items.filter(item => itemStatus(item) === "terminada").length;
  const lines = [`¿Eliminar el presupuesto «${budget.title}» ($${budgetTotals(budget.items).total.toLocaleString("es-CL")})?`, ""];
  if (alternatives) lines.push(`• También se eliminan sus ${alternatives === 1 ? "1 alternativa" : `${alternatives} alternativas`}.`);
  if (started || done) lines.push(`• Tiene avance registrado (${done} realizada(s), ${started} iniciada(s)): dejará de verse junto con el plan.`);
  lines.push(`• Va a la papelera: puedes restaurarlo durante ${TRASH_DAYS} días. Después se borra definitivamente.`);
  lines.push("• Las evoluciones no cambian. Lo planificado o realizado solo en este plan deja de verse en el odontograma.");
  return lines.join("\n");
}
