"use client";

import type { BudgetItem } from "@/lib/budget-plans";
import { patientFinance } from "@/lib/budget-finance";
import { FinanceTriad } from "@/components/finance-triad";

type FinanceBudget = { id: number; isAlternative: boolean; status: string; items: BudgetItem[] };
type FinancePayment = { budgetId: number | null; amount: number };

/** Total del paciente: presupuestado, ejecutado y pagado de todos sus planes vigentes (una sola vista, arriba de los planes). */
export function PatientFinanceSummary({ budgets, payments }: { budgets: FinanceBudget[]; payments: FinancePayment[] }) {
  const paidByBudget: Record<number, number> = {};
  let unlinkedPaid = 0;
  for (const payment of payments) {
    if (payment.budgetId === null) unlinkedPaid += payment.amount;
    else paidByBudget[payment.budgetId] = (paidByBudget[payment.budgetId] ?? 0) + payment.amount;
  }
  const summary = patientFinance(budgets, paidByBudget);
  // Con un solo plan el detalle ya está en su tarjeta: no se repite.
  if (summary.planCount < 2) return null;
  return <FinanceTriad summary={summary} testId="patient-finance" title={`Total del paciente · ${summary.planCount} planes`} unlinkedPaid={unlinkedPaid}/>;
}
