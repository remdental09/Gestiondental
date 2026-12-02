"use client";

import type { FinanceSummary } from "@/lib/budget-finance";

const money = (amount: number) => "$" + amount.toLocaleString("es-CL");

/**
 * Presupuestado · Ejecutado · Pagado, con una sola línea que dice qué pasa con la plata:
 * «Por cobrar» (hecho sin pagar), «Abono adelantado» (pagado de más) o «Al día». Se usa en cada plan y en el total del paciente.
 */
export function FinanceTriad({ summary, testId, title }: { summary: FinanceSummary; testId: string; title?: string }) {
  const status = summary.toCollect > 0
    ? { label: "Por cobrar (ejecutado sin pagar)", value: money(summary.toCollect), tone: "text-[#a43542]" }
    : summary.advance > 0
      ? { label: "Abono adelantado (pagado sobre lo ejecutado)", value: money(summary.advance), tone: "text-[#3a2f5a]" }
      : { label: "Al día con lo ejecutado", value: "✓", tone: "text-emerald-700" };
  const executedPercent = summary.budgeted > 0 ? Math.min(100, Math.round(summary.executed / summary.budgeted * 100)) : 0;
  const paidPercent = summary.budgeted > 0 ? Math.min(100, Math.round(summary.paid / summary.budgeted * 100)) : 0;
  return <div className="rounded-lg bg-[#faf9fc] p-3 text-sm" data-testid={testId}>
    {title && <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#4f4e62]">{title}</p>}
    <dl className="grid grid-cols-3 gap-2">
      <div><dt className="text-xs text-[#6b6a7c]">Presupuestado</dt><dd className="font-semibold text-[#26243a]" data-testid={`${testId}-budgeted`}>{money(summary.budgeted)}</dd></div>
      <div><dt className="text-xs text-[#6b6a7c]">Ejecutado</dt><dd className="font-semibold text-[#26243a]" data-testid={`${testId}-executed`}>{money(summary.executed)}</dd></div>
      <div><dt className="text-xs text-[#6b6a7c]">Pagado</dt><dd className="font-semibold text-[#3a2f5a]" data-testid={`${testId}-paid`}>{money(summary.paid)}</dd></div>
    </dl>
    <div className="mt-2 space-y-1" aria-hidden="true">
      <div className="h-1.5 overflow-hidden rounded-full bg-[#e6e4ee]"><div className="h-full rounded-full bg-[#473a6d]" style={{ width: `${executedPercent}%` }}/></div>
      <div className="h-1.5 overflow-hidden rounded-full bg-[#e6e4ee]"><div className="h-full rounded-full bg-[#c95f35]" style={{ width: `${paidPercent}%` }}/></div>
    </div>
    <p className="mt-1 text-[11px] text-[#6b6a7c]">Barra de arriba: ejecutado · barra de abajo: pagado, sobre lo presupuestado.</p>
    <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-[#ebeaf1] pt-2">
      <p><span className="text-[#6b6a7c]">{status.label}</span><strong className={"ml-2 " + status.tone} data-testid={`${testId}-status`}>{status.value}</strong></p>
      <p className="text-xs text-[#615f73]">Falta ejecutar <strong>{money(summary.toExecute)}</strong> · Falta pagar <strong>{money(summary.toPay)}</strong></p>
    </div>
    {summary.hasUndefinedValue && <p className="mt-2 rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">Hay prestaciones «por definir»: los totales están incompletos.</p>}
  </div>;
}
