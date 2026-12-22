"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { PriceMap } from "@/lib/aranceles";
import type { CustomPrestacion } from "@/lib/custom-prestaciones";
import { DEFAULT_ROUNDING, parsePercent, percentLabel, planAdjustment, pricedTariffs, ROUNDINGS, validPercent, type Rounding, type TariffAdjustment } from "@/lib/tariff-adjust";

const money = (amount: number) => "$" + amount.toLocaleString("es-CL");
const field = "mt-1 min-h-11 w-full rounded-lg border border-[#dfd8d2] bg-white px-3 text-base";
export type AdjustedTariffs = { prices: PriceMap; customs: CustomPrestacion[]; last: TariffAdjustment | null };

/** Reajusta todo el arancel de una vez: se escribe el porcentaje, se ve cómo queda cada precio y se confirma con un toque. */
export function AdjustTariffsDialog({ prices, customs, labelOf, onClose, onChanged }: { prices: PriceMap; customs: CustomPrestacion[]; labelOf: (key: string) => string; onClose: () => void; onChanged: (state: AdjustedTariffs, applied: boolean) => void }) {
  const [direction, setDirection] = useState<1 | -1>(1);
  const [text, setText] = useState("");
  const [rounding, setRounding] = useState<Rounding>(DEFAULT_ROUNDING);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = () => { if (!saving) onClose(); }; });
  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") closeRef.current(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const { rows, count, total } = pricedTariffs(prices, customs);
  const parsed = parsePercent(text);
  const percent = parsed === null ? null : parsed * direction;
  const valid = validPercent(percent);
  const plan = valid ? planAdjustment(rows, percent, rounding) : null;
  const problem = text.trim() && !valid ? (direction > 0 ? "Escribe un porcentaje entre 0,01 y 100." : "Escribe un porcentaje entre 0,01 y 90.")
    : plan?.tooHigh ? "Con ese porcentaje algún precio supera el máximo permitido."
    : plan && !plan.changes.length ? "Con ese porcentaje y redondeo no cambia ningún precio. Prueba con un redondeo menor." : "";
  const ready = !!plan && !problem;

  const submit = async () => {
    if (!ready || saving) return;
    setError(""); setSaving(true);
    try {
      const response = await fetch("/api/aranceles/reajuste", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ percent, rounding, count, total }) });
      const result = await response.json() as Partial<AdjustedTariffs> & { error?: string };
      if (result.prices && result.customs) onChanged({ prices: result.prices, customs: result.customs, last: result.last ?? null }, response.ok);
      if (!response.ok) throw new Error(result.error || "No se pudo aplicar el reajuste.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo aplicar el reajuste."); }
    finally { setSaving(false); }
  };

  return <div role="dialog" aria-modal="true" aria-labelledby="reajuste-titulo" data-back="confirma" className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#38304a]/70 p-4 sm:items-center" data-testid="adjust-tariffs-dialog">
    <form onSubmit={event => { event.preventDefault(); void submit(); }} className="w-full max-w-xl rounded-xl bg-white p-5 shadow-2xl sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div><h2 id="reajuste-titulo" className="text-xl font-semibold text-[#37353e]">Reajustar todos los precios</h2><p className="mt-1 text-sm text-[#646072]">Cambia de una vez tus {count} prestaciones con precio. Los presupuestos ya hechos no cambian.</p></div>
        <button type="button" aria-label="Cerrar" onClick={() => closeRef.current()} className="rounded p-1 text-[#534f61] hover:bg-[#f7f1eb]"><X className="size-5"/></button>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <label className="text-sm font-medium">Precios
          <select className={field} value={direction} onChange={event => setDirection(event.target.value === "-1" ? -1 : 1)} data-testid="adjust-direction"><option value="1">Subir</option><option value="-1">Bajar</option></select>
        </label>
        <label className="text-sm font-medium">Porcentaje (%)
          <input ref={inputRef} className={field} inputMode="decimal" autoComplete="off" maxLength={8} value={text} onChange={event => setText(event.target.value)} placeholder="Ej.: 4,5" data-testid="adjust-percent"/>
        </label>
        <label className="col-span-2 text-sm font-medium sm:col-span-1">Redondear a
          <select className={field} value={rounding} onChange={event => setRounding(Number(event.target.value) as Rounding)} data-testid="adjust-rounding">{ROUNDINGS.map(value => <option key={value} value={value}>{value === 1 ? "Sin redondear" : money(value)}</option>)}</select>
        </label>
      </div>
      {problem && <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-950" data-testid="adjust-problem">{problem}</p>}
      {ready && <div className="mt-4">
        <p className="text-sm font-semibold text-[#37353e]">Así quedan</p>
        <ul className="mt-2 max-h-64 divide-y divide-[#f7f1eb] overflow-y-auto rounded-lg border border-[#efe9e3]" data-testid="adjust-preview">
          {plan.changes.map(([key, before, after]) => <li key={key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 text-sm">
            <span className="text-[#534f61]">{labelOf(key)}</span>
            <span className="text-right"><span className="text-xs text-[#6e6b7b] line-through">{money(before)}</span> <span className="font-semibold text-[#37353e]">{money(after)}</span></span>
          </li>)}
        </ul>
        {plan.changes.length < count && <p className="mt-2 text-xs text-[#6e6b7b]">{count - plan.changes.length === 1 ? "1 precio queda igual" : `${count - plan.changes.length} precios quedan iguales`} por el redondeo.</p>}
      </div>}
      {error && <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800" data-testid="adjust-error">{error}</p>}
      <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
        <button type="button" onClick={() => closeRef.current()} className="min-h-11 rounded-lg border border-[#dfd8d2] px-4 text-sm font-semibold text-[#534f61] hover:bg-[#f7f1eb]">Cancelar</button>
        <button type="submit" disabled={!ready || saving} className="min-h-11 rounded-lg bg-[#594775] px-5 text-sm font-semibold text-white hover:bg-[#70568d] disabled:opacity-60" data-testid="adjust-submit">{saving ? "Aplicando…" : ready ? `Aplicar ${percentLabel(percent!)} a ${plan.changes.length} ${plan.changes.length === 1 ? "precio" : "precios"}` : "Aplicar"}</button>
      </div>
    </form>
  </div>;
}
