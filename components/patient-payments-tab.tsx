"use client";

import { Button } from "@/components/ui/button";
import { PatientPaymentSummary } from "@/components/patient-payment-summary";
import type { BudgetItem } from "@/lib/budget-plans";
import { budgetTotals } from "@/lib/budget-plans";

type PatientPaymentsBudget = {
  id: number;
  title: string;
  status: string;
  date: string;
  items: BudgetItem[];
  isAlternative: boolean;
  parentBudgetId: number | null;
};

type PatientPaymentsEntry = {
  id: number;
  budgetId: number | null;
  amount: number;
  method: string;
  concept: string;
  date: string;
};

const money = (amount: number) => new Intl.NumberFormat("es-CL", {
  style: "currency",
  currency: "CLP",
  maximumFractionDigits: 0,
}).format(amount);

const paymentMethodLabel: Record<string, string> = {
  efectivo: "Efectivo",
  debito: "Débito",
  credito: "Crédito",
  transferencia: "Transferencia",
  mercadopago: "Mercado Pago",
  transbank: "Transbank · Webpay",
  otro: "Otro",
};

export function PatientPaymentsTab({
  budgets,
  payments,
  onSendCharge,
  onRegisterPayment,
}: {
  budgets: PatientPaymentsBudget[];
  payments: PatientPaymentsEntry[];
  onSendCharge: (budgetId: number) => void;
  onRegisterPayment: (budgetId: number) => void;
}) {
  const chargeableBudgets = budgets
    .filter(budget => !budget.isAlternative && !/anul|rechaz/i.test(budget.status))
    .sort((a, b) => b.id - a.id);

  return <div className="space-y-4" data-testid="patient-payments-tab">
    <section className="surface space-y-4">
      <div>
        <h3 className="font-semibold">Cobros por presupuesto</h3>
        <p className="mt-1 text-sm leading-6 text-[#615f73]">Revisa abonos y saldos de esta ficha. Desde aquí puedes registrar un pago o preparar el enlace para el paciente.</p>
      </div>
      {chargeableBudgets.length ? <div className="space-y-3">
        {chargeableBudgets.map(budget => {
          const total = budgetTotals(budget.items).total;
          const linkedPayments = payments.filter(payment => payment.budgetId === budget.id);
          const paid = linkedPayments.reduce((sum, payment) => sum + payment.amount, 0);
          const balance = Math.max(0, total - paid);
          return <article key={budget.id} className="rounded-xl border border-[#dddbe6] bg-[#f8f7fa] p-4" data-testid="patient-payment-budget">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#615f73]">Folio N° {budget.id} · {budget.date}</p>
                <h4 className="mt-1 break-words font-semibold">{budget.title}</h4>
                <p className="mt-1 text-sm text-[#615f73]">{budget.status}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" className="min-h-10 bg-[#473a6d] hover:bg-[#3a2f5a]" onClick={() => onSendCharge(budget.id)} data-testid="patient-payment-send-charge">Enviar link de pago</Button>
                <Button type="button" variant="outline" className="min-h-10 border-[#473a6d] text-[#473a6d]" onClick={() => onRegisterPayment(budget.id)} data-testid="patient-payment-register">Registrar pago o abono</Button>
              </div>
            </div>
            <dl className="mt-4 grid gap-2 border-t border-[#dddbe6] pt-3 sm:grid-cols-3">
              <div><dt className="text-xs text-[#615f73]">Total presupuestado</dt><dd className="font-semibold">{money(total)}</dd></div>
              <div><dt className="text-xs text-[#615f73]">Abonado</dt><dd className="font-semibold">{money(paid)}</dd></div>
              <div><dt className="text-xs text-[#615f73]">Saldo</dt><dd className="font-semibold">{money(balance)}</dd></div>
            </dl>
            {linkedPayments.length > 0 && <div className="mt-3 space-y-2">
              <h5 className="text-sm font-semibold">Abonos registrados</h5>
              <ul className="space-y-2">
                {linkedPayments.map(payment => <li key={payment.id} className="flex flex-wrap justify-between gap-x-3 gap-y-1 rounded-lg border border-[#e6e4ee] bg-white px-3 py-2 text-sm">
                  <span><strong>{money(payment.amount)}</strong> · {paymentMethodLabel[payment.method] ?? payment.method}{payment.concept ? " · " + payment.concept : ""}</span>
                  <span className="text-[#615f73]">{payment.date}</span>
                </li>)}
              </ul>
            </div>}
          </article>;
        })}
      </div> : <p className="rounded-lg border border-dashed border-[#cfcbdc] p-4 text-sm text-[#615f73]">Esta ficha aún no tiene presupuestos disponibles para cobro.</p>}
      <p className="text-xs leading-5 text-[#615f73]">Compartir un enlace no registra el pago. Los abonos se reflejan aquí cuando se registran en SpeakDent.</p>
    </section>
    <PatientPaymentSummary payments={payments}/>
  </div>;
}
