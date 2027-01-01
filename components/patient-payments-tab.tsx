"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PaymentVoid } from "@/components/payment-void";
import { FinanceTriad } from "@/components/finance-triad";
import { PatientFinanceSummary } from "@/components/patient-finance-summary";
import { PatientPaymentSummary } from "@/components/patient-payment-summary";
import { budgetItemTotal, budgetTotals, ITEM_STATUS_LABEL, itemStatus, type BudgetItem } from "@/lib/budget-plans";
import { financeSummary, isClosedPlan } from "@/lib/budget-finance";
import { buildPaymentInstallments, PAYMENT_SCHEDULE_FREQUENCY_LABEL, PAYMENT_SCHEDULE_FREQUENCIES, type PaymentSchedule, type PaymentScheduleFrequency, type PaymentScheduleAllocation } from "@/lib/payment-schedule";
import { santiagoDateISO } from "@/app/agenda-week";

type PatientPaymentsBudget = {
  id: number;
  title: string;
  status: string;
  date: string;
  items: BudgetItem[];
  isAlternative: boolean;
  parentBudgetId: number | null;
  paymentSchedules?: PaymentSchedule[];
};

type PatientPaymentsEntry = {
  id: number;
  budgetId: number | null;
  amount: number;
  method: string;
  concept: string;
  date: string;
  paidOn?: string;
  hasReceipt?: boolean;
  scheduleAllocations?: PaymentScheduleAllocation[];
};

type Patient = { id: number; name: string };

type PlanDraft = { installmentCount: number; frequency: PaymentScheduleFrequency; firstDueOn: string; expectedBalance: number; expectedActiveScheduleId: string | null };

const money = (amount: number) => "$" + Math.round(amount).toLocaleString("es-CL");
const paymentMethodLabel: Record<string, string> = {
  efectivo: "Efectivo",
  debito: "Débito",
  credito: "Crédito",
  transferencia: "Transferencia",
  mercadopago: "Mercado Pago",
  transbank: "Transbank · Webpay",
  otro: "Otro",
};
const escapeHtml = (value: unknown) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function PatientPaymentsTab({
  patient,
  budgets,
  payments,
  onSendCharge,
  onRegisterPayment,
  onPrintBudget,
  onSaveSchedule,
}: {
  patient: Patient;
  budgets: PatientPaymentsBudget[];
  payments: PatientPaymentsEntry[];
  onSendCharge: (budgetId: number) => void;
  onRegisterPayment: (budgetId: number) => void;
  onPrintBudget: (budgetId: number) => void;
  onSaveSchedule: (budgetId: number, draft: PlanDraft) => Promise<PaymentSchedule>;
}) {
  const chargeableBudgets = budgets
    .filter(budget => !budget.isAlternative && !/anul|rechaz/i.test(budget.status))
    .sort((a, b) => b.id - a.id);
  const [planningBudgetId, setPlanningBudgetId] = useState<number | null>(null);
  const [installmentCountText, setInstallmentCountText] = useState("3");
  const [frequency, setFrequency] = useState<PaymentScheduleFrequency>("monthly");
  const [firstDueOn, setFirstDueOn] = useState(() => santiagoDateISO(new Date()));
  const [planError, setPlanError] = useState("");
  const [planSaving, setPlanSaving] = useState(false);
  const [statementError, setStatementError] = useState("");
  const planningBudget = chargeableBudgets.find(budget => budget.id === planningBudgetId) ?? null;
  const planningActiveSchedule = planningBudget?.paymentSchedules?.find(schedule => schedule.status === "active") ?? null;
  const installmentCount = Number(installmentCountText);
  const planningPayments = planningBudget ? payments.filter(payment => payment.budgetId === planningBudget.id) : [];
  const planningTotal = planningBudget ? budgetTotals(planningBudget.items).total : 0;
  const planningPaid = planningPayments.reduce((sum, payment) => sum + payment.amount, 0);
  const planningBalance = Math.max(0, planningTotal - planningPaid);
  const planPreview = useMemo(
    () => buildPaymentInstallments(planningBalance, installmentCount, firstDueOn, frequency),
    [planningBalance, installmentCount, firstDueOn, frequency],
  );

  const openPlanner = (budgetId: number) => {
    setPlanningBudgetId(budgetId);
    setInstallmentCountText("3");
    setFrequency("monthly");
    setFirstDueOn(santiagoDateISO(new Date()));
    setPlanError("");
  };

  const savePlan = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!planningBudget || planSaving) return;
    if (!planPreview.length || planPreview.length !== installmentCount) {
      setPlanError("Revisa el saldo, la cantidad de cuotas y la fecha de inicio.");
      return;
    }
    setPlanSaving(true);
    setPlanError("");
    try {
      await onSaveSchedule(planningBudget.id, { installmentCount, frequency, firstDueOn, expectedBalance: planningBalance, expectedActiveScheduleId: planningActiveSchedule?.id ?? null });
      setPlanningBudgetId(null);
    } catch (error) {
      setPlanError(error instanceof Error ? error.message : "No se pudo guardar el plan de cuotas.");
    } finally {
      setPlanSaving(false);
    }
  };

  const openPrintDocument = (title: string, body: string) => {
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      setStatementError("Safari bloqueó la ventana. Permite ventanas emergentes para imprimir o guardar en PDF.");
      return;
    }
    setStatementError("");
    printWindow.opener = null;
    printWindow.document.open();
    printWindow.document.write("<!doctype html><html lang='es'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>" + escapeHtml(title) + "</title><style>@page{size:auto;margin:16mm}*{box-sizing:border-box}body{font:14px/1.5 Arial,sans-serif;color:#2b2834;margin:0}h1{font-size:22px;margin:0 0 4px;color:#594775}h2{font-size:16px;margin:22px 0 8px}p{margin:4px 0}.muted{color:#6b6777}.top{border-bottom:2px solid #594775;padding-bottom:12px;margin-bottom:16px}.summary{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:16px 0}.cell{border:1px solid #e9e0d8;border-radius:8px;padding:10px}.cell span{display:block;color:#6b6777;font-size:12px}.cell strong{font-size:16px}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{text-align:left;padding:8px 6px;border-bottom:1px solid #e9e0d8;vertical-align:top}th{font-size:12px;color:#6b6777}.right{text-align:right}.notice{margin-top:20px;padding-top:10px;border-top:1px solid #e9e0d8;color:#6b6777;font-size:11px}@media print{button{display:none}}</style></head><body>" + body + "</body></html>");
    printWindow.document.close();
    window.setTimeout(() => { printWindow.focus(); printWindow.print(); }, 400);
  };

  const printStatement = (budget: PatientPaymentsBudget, linkedPayments: PatientPaymentsEntry[], total: number, paid: number, balance: number) => {
    const itemsTotal = budgetTotals(budget.items);
    const items = budget.items.map(item => "<tr><td>" + escapeHtml(item.label) + (item.phase ? "<br><span class='muted'>" + escapeHtml(item.phase) + "</span>" : "") + "</td><td class='right'>" + money(budgetItemTotal(item)) + "</td></tr>").join("");
    const receipts = linkedPayments.map(payment => "<tr><td>" + escapeHtml(payment.date) + "</td><td>" + escapeHtml(paymentMethodLabel[payment.method] ?? payment.method) + (payment.concept ? "<br><span class='muted'>" + escapeHtml(payment.concept) + "</span>" : "") + "</td><td class='right'>" + money(payment.amount) + "</td></tr>").join("");
    const activeSchedule = budget.paymentSchedules?.find(schedule => schedule.status === "active");
    const remaining = activeSchedule?.installments.reduce((sum,installment)=>sum+Math.max(0,installment.amount-linkedPayments.flatMap(payment=>payment.scheduleAllocations??[]).filter(allocation=>allocation.installmentId===installment.id).reduce((paid,allocation)=>paid+allocation.amount,0)),0);
    const mismatch=activeSchedule && remaining !== balance;
    const scheduleRows = activeSchedule?.installments.map(installment => {
      const installmentPaid = linkedPayments.flatMap(payment => payment.scheduleAllocations ?? []).filter(allocation => allocation.installmentId === installment.id).reduce((sum, allocation) => sum + allocation.amount, 0);
      return "<tr><td>Cuota " + installment.number + " · vence " + escapeHtml(installment.dueOn) + "</td><td class='right'>" + money(installment.amount) + "</td><td class='right'>" + money(installmentPaid) + "</td></tr>";
    }).join("") ?? "";
    const content = "<main><header class='top'><h1>Cartola de pagos</h1><p><strong>" + escapeHtml(patient.name) + "</strong></p><p>Presupuesto N° " + budget.id + " · " + escapeHtml(budget.title) + "</p><p class='muted'>Fecha: " + escapeHtml(santiagoDateISO(new Date())) + "</p></header><section class='summary'><div class='cell'><span>Total presupuestado</span><strong>" + money(total) + "</strong></div><div class='cell'><span>Abonado</span><strong>" + money(paid) + "</strong></div><div class='cell'><span>Saldo pendiente</span><strong>" + money(balance) + "</strong></div></section><h2>Detalle del presupuesto</h2><table><thead><tr><th>Prestación · fase</th><th class='right'>Valor</th></tr></thead><tbody>" + items + "</tbody></table><p class='muted'>Descuento incluido: " + money(itemsTotal.discount) + "</p><h2>Pagos y abonos registrados</h2>" + (receipts ? "<table><thead><tr><th>Fecha</th><th>Medio · concepto</th><th class='right'>Monto</th></tr></thead><tbody>" + receipts + "</tbody></table>" : "<p class='muted'>Sin pagos registrados.</p>") + (scheduleRows ? (mismatch?"<h2>Plan de cuotas pendiente de reorganización</h2><p>El plan anterior no coincide con el saldo actual. Los abonos registrados se conservan.</p>":"<h2>Plan de cuotas vigente</h2>")+"<table><thead><tr><th>Cuota</th><th class='right'>Planificado</th><th class='right'>Abonado</th></tr></thead><tbody>" + scheduleRows + "</tbody></table>" : "") + "<p class='notice'>Documento interno de control de pagos. No es una boleta ni un documento tributario. Un cobro por enlace solo aparece como pago recibido cuando el profesional lo registra en SpeakDent.</p></main>";
    openPrintDocument("Cartola de pagos · Presupuesto " + budget.id, content);
  };

  const printReceipt = (budget: PatientPaymentsBudget, payment: PatientPaymentsEntry) => {
    const content = "<main><header class='top'><h1>Comprobante interno de pago</h1><p><strong>" + escapeHtml(patient.name) + "</strong></p><p>Presupuesto N° " + budget.id + " · " + escapeHtml(budget.title) + "</p></header><section class='summary'><div class='cell'><span>Fecha</span><strong>" + escapeHtml(payment.date) + "</strong></div><div class='cell'><span>Medio de pago</span><strong>" + escapeHtml(paymentMethodLabel[payment.method] ?? payment.method) + "</strong></div><div class='cell'><span>Monto recibido</span><strong>" + money(payment.amount) + "</strong></div></section><p><strong>Concepto:</strong> " + escapeHtml(payment.concept || "Pago o abono") + "</p><p><strong>Registro SpeakDent:</strong> " + payment.id + "</p><p class='notice'>Comprobante interno de registro. No reemplaza una boleta ni otro documento tributario.</p></main>";
    openPrintDocument("Comprobante interno · Pago " + payment.id, content);
  };

  return <div className="space-y-4" data-testid="patient-payments-tab">
    {chargeableBudgets.length > 1 && <PatientFinanceSummary budgets={chargeableBudgets} payments={payments}/>}
    <section className="surface space-y-4">
      <div>
        <h3 className="font-semibold">Cobros por presupuesto</h3>
        <p className="mt-1 text-sm leading-6 text-[#646072]">Revisa el presupuesto emitido, los pagos recibidos, el saldo y las cuotas de esta ficha. El dentista confirma cada pago; un enlace enviado no lo registra automáticamente.</p>
      </div>
      {chargeableBudgets.length ? <div className="space-y-4">
        {chargeableBudgets.map(budget => {
          const total = budgetTotals(budget.items).total;
          const linkedPayments = payments.filter(payment => payment.budgetId === budget.id).sort((a, b) => (b.paidOn ?? "").localeCompare(a.paidOn ?? "") || b.id - a.id);
          const paid = linkedPayments.reduce((sum, payment) => sum + payment.amount, 0);
          const balance = Math.max(0, total - paid);
          const summary = financeSummary(budget.items, paid, { closed: isClosedPlan(budget.status) });
          const activeSchedule = budget.paymentSchedules?.find(schedule => schedule.status === "active") ?? null;
          const previousSchedules = budget.paymentSchedules?.filter(schedule => schedule.status === "replaced") ?? [];
          const paidByInstallment = new Map<string, number>();
          for (const payment of linkedPayments) for (const allocation of payment.scheduleAllocations ?? []) {
            paidByInstallment.set(allocation.installmentId, (paidByInstallment.get(allocation.installmentId) ?? 0) + allocation.amount);
          }
          const plannedRemaining = activeSchedule?.installments.reduce((sum, installment) => sum + Math.max(0, installment.amount - (paidByInstallment.get(installment.id) ?? 0)), 0) ?? 0;
          const scheduleMismatch = Boolean(activeSchedule && plannedRemaining !== balance);
          const totals = budgetTotals(budget.items);
          return <article key={budget.id} className="rounded-xl border border-[#e9e0d8] bg-[#fbf8f6] p-4" data-testid="patient-payment-budget">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#646072]">Folio N° {budget.id} · {budget.date}</p>
                <h4 className="mt-1 break-words font-semibold">{budget.title}</h4>
                <p className="mt-1 text-sm text-[#646072]">{budget.status}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" className="min-h-10 border-[#594775] text-[#594775]" onClick={() => onPrintBudget(budget.id)} data-testid="patient-payment-print-budget">Ver presupuesto emitido</Button>
                <Button type="button" variant="outline" className="min-h-10 border-[#594775] text-[#594775]" onClick={() => openPlanner(budget.id)} data-testid="patient-payment-plan">{activeSchedule ? "Reorganizar cuotas" : "Planificar cuotas"}</Button>
                <Button type="button" variant="outline" className="min-h-10 border-[#594775] text-[#594775]" onClick={() => printStatement(budget, linkedPayments, total, paid, balance)} data-testid="patient-payment-statement">Imprimir cartola</Button>
                <Button type="button" className="min-h-10 bg-[#594775] hover:bg-[#4b3b62]" onClick={() => onSendCharge(budget.id)} data-testid="patient-payment-send-charge">Enviar link de pago</Button>
                <Button type="button" variant="outline" className="min-h-10 border-[#594775] text-[#594775]" onClick={() => onRegisterPayment(budget.id)} data-testid="patient-payment-register">Registrar pago o abono</Button>
              </div>
            </div>

            <details className="mt-4 rounded-lg border border-[#efe9e3] bg-white p-3" data-testid="patient-payment-budget-detail">
              <summary className="cursor-pointer font-medium text-[#594775]">Ver prestaciones, fases y valores del presupuesto</summary>
              <ul className="mt-3 divide-y divide-[#f5ede6]">
                {budget.items.map((item, index) => <li key={index} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2">
                  <div className="min-w-0"><p className="break-words font-medium">{item.label}</p><p className="text-sm text-[#646072]">{item.phase || "Sin fase"} · {ITEM_STATUS_LABEL[itemStatus(item)]}</p></div>
                  <strong className="shrink-0">{money(budgetItemTotal(item))}</strong>
                </li>)}
              </ul>
              <dl className="mt-3 grid gap-2 border-t border-[#efe9e3] pt-3 sm:grid-cols-3">
                <div><dt className="text-xs text-[#646072]">Subtotal</dt><dd className="font-semibold">{money(totals.subtotal)}</dd></div>
                <div><dt className="text-xs text-[#646072]">Descuento incluido</dt><dd className="font-semibold">{money(totals.discount)}</dd></div>
                <div><dt className="text-xs text-[#646072]">Total del presupuesto</dt><dd className="font-semibold">{money(total)}</dd></div>
              </dl>
            </details>

            <div className="mt-3">
              <FinanceTriad summary={summary} testId={"patient-payment-finance-" + budget.id}/>
            </div>

            {activeSchedule && <section className="mt-4 rounded-lg border border-[#e9e0d8] bg-white p-3" data-testid="patient-payment-schedule">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><h5 className="font-semibold">Plan de cuotas vigente</h5><p className="mt-1 text-sm text-[#646072]">{activeSchedule.installmentCount} cuotas · {PAYMENT_SCHEDULE_FREQUENCY_LABEL[activeSchedule.frequency]} · saldo planificado {money(activeSchedule.totalAmount)}</p></div>
                <p className="text-sm text-[#646072]">Pendiente de cuotas: <strong>{money(plannedRemaining)}</strong></p>
              </div>
              {scheduleMismatch && <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-sm text-amber-950">El saldo del presupuesto cambió respecto del plan. Reorganiza las cuotas para que coincidan.</p>}
              <ol className="mt-3 space-y-2">
                {activeSchedule.installments.map(installment => {
                  const installmentPaid = paidByInstallment.get(installment.id) ?? 0;
                  const remaining = Math.max(0, installment.amount - installmentPaid);
                  const overdue = remaining > 0 && installment.dueOn < santiagoDateISO(new Date());
                  const label = remaining <= 0 ? "Pagada" : installmentPaid > 0 ? "Parcial" : overdue ? "Vencida" : "Pendiente";
                  return <li key={installment.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-[#efe9e3] px-3 py-2 text-sm">
                    <span><strong>Cuota {installment.number}</strong> · vence {installment.dueOn} · {label}</span>
                    <span className="text-right">{money(installment.amount)}{installmentPaid > 0 ? " · abonado " + money(installmentPaid) : ""}{remaining > 0 ? " · falta " + money(remaining) : ""}</span>
                  </li>;
                })}
              </ol>
              <p className="mt-2 text-xs leading-5 text-[#646072]">Los pagos registrados se aplican automáticamente a la cuota pendiente más antigua. Si registras un abono, se distribuye entre cuotas cuando hace falta.</p>
            </section>}

            {previousSchedules.length > 0 && <details className="mt-3 rounded-lg border border-[#efe9e3] bg-white p-3">
              <summary className="cursor-pointer text-sm font-medium text-[#646072]">Ver planes anteriores ({previousSchedules.length})</summary>
              <ul className="mt-2 space-y-2">{previousSchedules.map(schedule => <li key={schedule.id} className="rounded-lg bg-[#fbf8f6] p-2 text-sm"><strong>{schedule.installmentCount} cuotas · {PAYMENT_SCHEDULE_FREQUENCY_LABEL[schedule.frequency]}</strong> · total {money(schedule.totalAmount)} · creado {schedule.createdAt.slice(0, 10)}</li>)}</ul>
            </details>}

            <dl className="mt-4 grid gap-2 border-t border-[#e9e0d8] pt-3 sm:grid-cols-3">
              <div><dt className="text-xs text-[#646072]">Total presupuestado</dt><dd className="font-semibold">{money(total)}</dd></div>
              <div><dt className="text-xs text-[#646072]">Abonado</dt><dd className="font-semibold">{money(paid)}</dd></div>
              <div><dt className="text-xs text-[#646072]">Saldo</dt><dd className="font-semibold">{money(balance)}</dd></div>
            </dl>
            {linkedPayments.length > 0 && <div className="mt-3 space-y-2">
              <h5 className="text-sm font-semibold">Abonos registrados</h5>
              <ul className="space-y-2">
                {linkedPayments.map(payment => <li key={payment.id} aria-label={"Pago " + payment.id + " · " + money(payment.amount) + " · " + (paymentMethodLabel[payment.method] ?? payment.method) + " · " + payment.date} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border border-[#efe9e3] bg-white px-3 py-2 text-sm">
                  <span className="min-w-0"><strong>{money(payment.amount)}</strong> · {paymentMethodLabel[payment.method] ?? payment.method}{payment.concept ? " · " + payment.concept : ""} · {payment.date}</span>
                  <div className="flex flex-wrap gap-2">{payment.hasReceipt && <a className="inline-flex min-h-9 items-center rounded-md border border-[#594775] px-3 text-[#594775]" href={"/api/payment-receipts?paymentId="+payment.id} target="_blank" rel="noopener noreferrer">Ver voucher original</a>}<Button type="button" size="sm" variant="outline" onClick={() => printReceipt(budget, payment)} data-testid="patient-payment-receipt">Comprobante interno</Button><PaymentVoid key={[patient.id,budget.id,payment.id,payment.amount,payment.method,payment.paidOn].join("-")} patientId={patient.id} budgetId={budget.id} paymentId={payment.id}/></div>
                </li>)}
              </ul>
            </div>}
          </article>;
        })}
      </div> : <p className="rounded-lg border border-dashed border-[#dbd3cc] p-4 text-sm text-[#646072]">Esta ficha aún no tiene presupuestos disponibles para cobro.</p>}
      {statementError && <p role="alert" className="text-sm text-rose-800">{statementError}</p>}
      <p className="text-xs leading-5 text-[#646072]">La cartola y el comprobante son documentos internos, no tributarios. Compartir un enlace no registra el pago; los abonos aparecen aquí cuando el profesional los registra en SpeakDent.</p>
    </section>
    <PatientPaymentSummary payments={payments}/>
    <Dialog open={planningBudgetId !== null} onOpenChange={open => { if (!open && !planSaving) setPlanningBudgetId(null); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto border-[#e9e0d8] bg-white sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Planificar cuotas</DialogTitle>
          <DialogDescription>El plan se calcula sobre el saldo actual del presupuesto. Los pagos posteriores se imputan a las cuotas más antiguas y siempre se registran por separado como pagos recibidos.</DialogDescription>
        </DialogHeader>
        {planningBudget && <form onSubmit={savePlan} className="space-y-4">
          <div className="rounded-lg border border-[#e9e0d8] bg-[#fbf8f6] p-3">
            <p className="font-semibold">Folio N° {planningBudget.id} · {planningBudget.title}</p>
            <p className="mt-1 text-sm text-[#646072]">Saldo actual: <strong>{money(planningBalance)}</strong></p>
          </div>
          <label className="block space-y-1.5 text-sm font-medium">Cantidad de cuotas
            <select className="h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm" value={installmentCountText} onChange={event => setInstallmentCountText(event.target.value)}>
              {[2,3,4,5,6,8,10,12,18,24,36].map(count => <option key={count} value={count}>{count} cuotas</option>)}
            </select>
          </label>
          <label className="block space-y-1.5 text-sm font-medium">Frecuencia
            <select className="h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm" value={frequency} onChange={event => setFrequency(event.target.value as PaymentScheduleFrequency)}>
              {PAYMENT_SCHEDULE_FREQUENCIES.map(value => <option key={value} value={value}>{PAYMENT_SCHEDULE_FREQUENCY_LABEL[value]}</option>)}
            </select>
          </label>
          <label className="block space-y-1.5 text-sm font-medium">Primera fecha de pago
            <Input type="date" min={santiagoDateISO(new Date())} value={firstDueOn} onChange={event => setFirstDueOn(event.target.value)} required/>
          </label>
          <div className="rounded-lg border border-[#efe9e3] bg-[#fbf8f6] p-3">
            <p className="font-semibold">Vista previa del plan</p>
            {planPreview.length ? <ol className="mt-2 space-y-2">
              {planPreview.map(item => <li key={item.number} className="flex flex-wrap justify-between gap-2 border-b border-[#efe9e3] py-2 text-sm last:border-0"><span>Cuota {item.number} · {item.dueOn}</span><strong>{money(item.amount)}</strong></li>)}
            </ol> : <p className="mt-2 text-sm text-[#646072]">Ajusta la cantidad de cuotas para que cada una sea de al menos $1.</p>}
          </div>
          {planningActiveSchedule && <p className="text-sm text-amber-900">Al guardar, el plan vigente quedará como anterior. Sus abonos y pagos se conservarán en el historial.</p>}
          {planError && <p role="alert" className="text-sm font-medium text-rose-800">{planError}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPlanningBudgetId(null)} disabled={planSaving}>Cancelar</Button>
            <Button type="submit" className="bg-[#594775] hover:bg-[#4b3b62]" disabled={planSaving || !planPreview.length}>{planSaving ? "Guardando…" : planningActiveSchedule ? "Guardar nuevo plan" : "Guardar plan de cuotas"}</Button>
          </DialogFooter>
        </form>}
      </DialogContent>
    </Dialog>
  </div>;
}
