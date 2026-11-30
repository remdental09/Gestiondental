"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { BudgetBoardInfo, BudgetPlan } from "@/components/budget-plan";
import { BUDGET_STATUSES, budgetStatus, budgetStatusLabel, type BudgetStatusKey } from "@/lib/budget-status";

const CHIP: Record<BudgetStatusKey, string> = {
  "sin-iniciar": "bg-slate-100 text-slate-700 border-slate-200",
  "en-tratamiento": "bg-sky-50 text-sky-800 border-sky-200",
  terminado: "bg-emerald-50 text-emerald-800 border-emerald-200",
  alta: "bg-[#efeef4] text-[#3a2f5a] border-[#cfc9e3]",
  expirado: "bg-rose-50 text-rose-800 border-rose-200",
};

/**
 * Planes de tratamiento (como «Plan de tratamiento» de Dentalsoft), con filtros por estado. Cada presupuesto es una sola
 * tarjeta completa, siempre a la vista: esta lista le entrega N°, estado calculado, alternativas y el alta.
 */
export function BudgetCardsBoard({ budgets, today, validityDays, onSetAlta, onChangeValidity, renderDetail }: {
  budgets: BudgetPlan[];
  today: string;
  validityDays: number;
  onSetAlta: (budget: BudgetPlan, alta: boolean) => Promise<void>;
  onChangeValidity?: (days: number) => Promise<void>;
  renderDetail: (budget: BudgetPlan, info: BudgetBoardInfo) => ReactNode;
}) {
  const [hidden, setHidden] = useState<Set<BudgetStatusKey>>(() => new Set());
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [editingValidity, setEditingValidity] = useState(false);
  const [validityText, setValidityText] = useState(String(validityDays));

  // Tarjetas: planes principales y alternativas sin principal; las alternativas viven dentro del detalle.
  const roots = budgets.filter(budget => !budget.isAlternative || !budgets.some(primary => primary.id === budget.parentBudgetId && !primary.isAlternative));
  const cards = roots.map(budget => ({ budget, status: budgetStatus(budget, today, validityDays), alternatives: budgets.filter(other => other.isAlternative && other.parentBudgetId === budget.id).length }))
    .sort((a, b) => b.budget.id - a.budget.id);
  const counts = Object.fromEntries(BUDGET_STATUSES.map(({ key }) => [key, cards.filter(card => card.status === key).length])) as Record<BudgetStatusKey, number>;
  const visible = cards.filter(card => !hidden.has(card.status));
  const toggleFilter = (key: BudgetStatusKey) => setHidden(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const setAlta = async (budget: BudgetPlan, alta: boolean) => {
    setBusy(budget.id); setError("");
    try { await onSetAlta(budget, alta); } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo cambiar el estado."); } finally { setBusy(null); }
  };
  const saveValidity = async () => {
    const days = Number(validityText);
    if (!onChangeValidity || !Number.isInteger(days) || days < 7 || days > 730) { setError("La vigencia debe estar entre 7 y 730 días."); return; }
    setError("");
    try { await onChangeValidity(days); setEditingValidity(false); } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar la vigencia."); }
  };

  return <div className="space-y-4" data-testid="budget-cards-board">
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtrar planes por estado">
      {BUDGET_STATUSES.map(({ key, label }) => {
        const active = !hidden.has(key);
        return <button key={key} type="button" aria-pressed={active} onClick={() => toggleFilter(key)} data-testid={`budget-filter-${key}`}
          className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition ${active ? CHIP[key] : "border-[#e6e4ee] bg-white text-[#9a99ab] line-through"}`}>
          <span aria-hidden="true" className={`inline-block size-3 rounded-sm border ${active ? "border-current bg-current" : "border-[#c9c7d6]"}`}/>{label}<span className="font-normal">({counts[key]})</span>
        </button>;
      })}
      <span className="ml-auto text-xs text-[#6b6a7c]">
        {editingValidity
          ? <span className="inline-flex items-center gap-1">Vigencia <input aria-label="Días de vigencia del presupuesto" inputMode="numeric" className="h-8 w-16 rounded border border-[#dddbe6] px-2 text-base sm:text-xs" value={validityText} onChange={event => setValidityText(event.target.value.replace(/\D/g, "").slice(0, 3))}/> días <Button type="button" size="sm" variant="outline" onClick={() => void saveValidity()}>Guardar</Button></span>
          : <>Expira sin iniciar a los {validityDays} días{onChangeValidity && <button type="button" className="ml-1 underline" onClick={() => { setValidityText(String(validityDays)); setEditingValidity(true); }}>Cambiar</button>}</>}
      </span>
    </div>
    {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-sm text-rose-900">{error}</p>}
    {visible.length === 0 && <p className="rounded-lg border border-dashed border-[#dddbe6] p-4 text-sm text-[#6b6a7c]">Ningún plan con los estados elegidos.</p>}
    {visible.map(({ budget, status, alternatives }) => <div key={budget.id} data-testid={`budget-summary-${budget.id}`}>
      {renderDetail(budget, {
        status: { label: budgetStatusLabel(status), className: CHIP[status] },
        alternatives,
        alta: !budget.isAlternative && budget.editable !== false ? { label: status === "alta" ? "Quitar alta" : "Dar de alta", disabled: busy === budget.id, onClick: () => void setAlta(budget, status !== "alta") } : undefined,
      })}
    </div>)}
  </div>;
}
