import type { budgets, payments, paymentScheduleAllocations, paymentScheduleInstallments, paymentSchedules } from "@/db/schema";
import type { PaymentSchedule, PaymentScheduleAllocation, PaymentScheduleFrequency } from "@/lib/payment-schedule";
import { displayDate } from "@/app/evolution-view";
import { decodeBudgetData } from "@/lib/budget-plans";
import { chileDay } from "@/lib/chile-day";

export function paymentView(p: typeof payments.$inferSelect) {
  return { id: p.id, patientId: p.patientId, budgetId: p.budgetId, amount: p.amount, method: p.method, concept: p.concept, paidOn: p.paidOn, date: displayDate(p.paidOn), hasReceipt: /^voucher-[a-f0-9]{64}$/.test(p.requestId ?? "") };
}

export function paymentScheduleAllocationView(row: typeof paymentScheduleAllocations.$inferSelect): PaymentScheduleAllocation {
  return { id: row.id, scheduleId: row.scheduleId, installmentId: row.installmentId, paymentId: row.paymentId, amount: row.amount };
}

export function budgetView(b: typeof budgets.$inferSelect) {
  const data = decodeBudgetData(b.items);
  const createdOn = chileDay(b.createdAt);
  return {
    id: b.id,
    patientId: b.patientId,
    // Día de Chile: un presupuesto creado de noche ya es «mañana» en UTC.
    date: displayDate(createdOn),
    createdOn,
    title: b.title,
    status: b.status,
    items: data.items,
    isAlternative: data.isAlternative,
    parentBudgetId: data.parentBudgetId,
  };
}

/** Mismo orden de entrada y campos públicos en la carga de ficha y tras una edición. */
export function schedulesByBudget(
  rows: (typeof paymentSchedules.$inferSelect)[],
  installments: (typeof paymentScheduleInstallments.$inferSelect)[],
) {
  const bySchedule = Map.groupBy(installments, item => item.scheduleId);
  return Map.groupBy(rows.map((row): PaymentSchedule => ({
    id: row.id, patientId: row.patientId, budgetId: row.budgetId, totalAmount: row.totalAmount,
    installmentCount: row.installmentCount, frequency: row.frequency as PaymentScheduleFrequency,
    firstDueOn: row.firstDueOn, status: row.status === "replaced" ? "replaced" : "active",
    createdAt: row.createdAt,
    installments: (bySchedule.get(row.id) ?? [])
      .filter(item => item.budgetId === row.budgetId && item.patientId === row.patientId)
      .map(({ id, scheduleId, number, amount, dueOn }) => ({ id, scheduleId, number, amount, dueOn })),
  })), row => row.budgetId);
}
