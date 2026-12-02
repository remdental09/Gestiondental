/**
 * Control financiero en tres columnas (presupuestado · ejecutado · pagado), igual para un plan y para todo el paciente.
 * - Presupuestado: total del plan (con descuentos).
 * - Ejecutado: valor de las prestaciones terminadas (las iniciadas aún no cuentan).
 * - Pagado: abonos asociados al plan.
 * Derivados, siempre con el mismo significado:
 * - Por cobrar = ejecutado − pagado (lo ya hecho que no se ha pagado).
 * - Abono adelantado = pagado − ejecutado (anticipo para lo que falta hacer).
 * - Falta ejecutar = presupuestado − ejecutado.
 * - Falta pagar = presupuestado − pagado (nunca negativo).
 * Un plan con «Alta» está cerrado: lo que nunca se ejecutó se descartó, así que «falta ejecutar» y «falta pagar» quedan en 0;
 * presupuestado, ejecutado, pagado y por cobrar se mantienen (lo hecho y no pagado se sigue cobrando).
 * Puro para poder probarlo; no toca la base ni el dictado (el dinero lo confirma un humano).
 */
import { budgetProgress, type BudgetItem } from "./budget-plans.ts";
import { BUDGET_ALTA } from "./budget-status.ts";

export type FinanceSummary = {
  budgeted: number;
  executed: number;
  paid: number;
  toCollect: number;
  advance: number;
  toExecute: number;
  toPay: number;
  /** Hay prestaciones con valor «por definir» (0): los totales están incompletos. */
  hasUndefinedValue: boolean;
};

/** Plan dado de alta a mano por el profesional (única marca manual del estado del plan). */
export const isClosedPlan = (status: string | undefined): boolean => (status ?? "").trim().toLowerCase() === BUDGET_ALTA.toLowerCase();

export function financeSummary(items: BudgetItem[], paid: number, options: { closed?: boolean } = {}): FinanceSummary {
  const progress = budgetProgress(items, paid);
  const budgeted = progress.doneValue + progress.pendingValue;
  return {
    budgeted,
    executed: progress.doneValue,
    paid,
    toCollect: progress.owedForDone,
    advance: progress.advance,
    toExecute: options.closed ? 0 : progress.pendingValue,
    toPay: options.closed ? 0 : Math.max(0, budgeted - paid),
    hasUndefinedValue: items.some(item => item.amount === 0),
  };
}

const EXCLUDED_STATUS = /anul|rechaz/i;

/** Planes que cuentan para el total del paciente: principales, no anulados ni rechazados (las alternativas son solo cotización). */
export function countsForPatientFinance(plan: { isAlternative: boolean; status: string }): boolean {
  return !plan.isAlternative && !EXCLUDED_STATUS.test(plan.status);
}

/** Suma de los planes vigentes del paciente. `paidByBudget`: abonos por id de presupuesto. */
export function patientFinance(
  plans: Array<{ id: number; isAlternative: boolean; status: string; items: BudgetItem[] }>,
  paidByBudget: Record<number, number>,
): FinanceSummary & { planCount: number } {
  const total: FinanceSummary & { planCount: number } = { budgeted: 0, executed: 0, paid: 0, toCollect: 0, advance: 0, toExecute: 0, toPay: 0, hasUndefinedValue: false, planCount: 0 };
  for (const plan of plans) {
    if (!countsForPatientFinance(plan)) continue;
    const summary = financeSummary(plan.items, paidByBudget[plan.id] ?? 0, { closed: isClosedPlan(plan.status) });
    total.planCount += 1;
    total.budgeted += summary.budgeted;
    total.executed += summary.executed;
    total.paid += summary.paid;
    // Cada plan se cobra por separado: lo que un plan debe no se compensa con el anticipo de otro.
    total.toCollect += summary.toCollect;
    total.advance += summary.advance;
    total.toExecute += summary.toExecute;
    total.toPay += summary.toPay;
    total.hasUndefinedValue ||= summary.hasUndefinedValue;
  }
  return total;
}
