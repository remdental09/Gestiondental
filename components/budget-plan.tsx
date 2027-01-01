"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { FileText, MapPin, Plus, Trash2, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { budgetItemsProblem, budgetItemTotal, budgetPhases, budgetProgress, budgetTotals, itemStatus, itemWhereText, ITEM_STATUS_LABEL, type BudgetItem, type ItemStatus } from "@/lib/budget-plans";
import type { Prestacion } from "@/lib/prestaciones-catalog";
import { WherePicker } from "@/components/zone-picker";
import { BudgetProtocols } from "@/components/budget-protocols";
import type { ProtocolRow } from "@/lib/budget-protocols";
import { BILLING_UNITS, MAX_BUDGET_ITEMS, budgetLineAmount, parseBudgetDecimal, type BillingUnit } from "@/lib/budget-pricing";
import { parseZone, priceUnitFromName } from "@/lib/treatment-zones";
import { catalogTariffKey, customTariffKey, effectiveTariffUnit, rankTariffs, tariffMatches, type TariffPreferences } from "@/lib/arancel-smart";
import { cartola, type Allocation } from "@/lib/payment-allocation";
import { financeSummary, isClosedPlan } from "@/lib/budget-finance";
import { FinanceTriad } from "@/components/finance-triad";

export type BudgetPlan = {
  id: number;
  patientId: number;
  title: string;
  items: BudgetItem[];
  status: string;
  date: string;
  createdOn?: string;
  isAlternative: boolean;
  parentBudgetId: number | null;
  /** Quién lo armó; en una clínica puede ser el colega (p. ej. el ortodoncista). `mine: false` = lo armó otro profesional. */
  authorName?: string;
  mine?: boolean;
  /** `false`: lo armó otro dentista invitado; solo su autor o el dueño de la clínica lo modifican. */
  editable?: boolean;
};

export type BudgetPaymentEntry = {
  id: number;
  amount: number;
  method: string;
  concept: string;
  date: string;
  paidOn?: string;
  /** Ítems a los que se aplicó el abono; sin asignación = abono libre. */
  allocations?: Allocation[];
};

const money = (amount: number) => Number.isFinite(amount) ? "$" + amount.toLocaleString("es-CL") : "—";
const chileToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const displayIso = (iso: string) => iso.split("-").reverse().join("-");
const paymentMethodLabel: Record<string, string> = { efectivo: "Efectivo", debito: "Débito", credito: "Crédito", transferencia: "Transferencia", otro: "Otro" };

type CatalogModule = typeof import("@/lib/prestaciones-catalog");

/** Campo de prestación con sugerencias del catálogo; el texto libre sigue siendo válido. */
type OwnPrestacion = { id: number; name: string; price: number | null; specialty: string };
const foldText = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function PrestacionField({ personalOnly, value, onChange, onPick, hidden, names, customs, onPickCustom, preferences, prices }: { personalOnly: boolean; value: string; onChange: (label: string) => void; onPick: (label: string, code: string) => void; hidden: string[]; names: Record<string, string>; customs: OwnPrestacion[]; onPickCustom: (item: OwnPrestacion) => void; preferences: TariffPreferences; prices: Record<string, number> }) {
  const [catalog, setCatalog] = useState<CatalogModule | null>(null);
  const [open, setOpen] = useState(false);
  const matches = useMemo<Prestacion[]>(() => {
    if (personalOnly || !catalog || !open) return [];
    const words = foldText(value).trim().split(/\s+/).filter(Boolean);
    const renamed = words.length > 0 && words.join("").length >= 2 ? Object.entries(names).filter(([, name]) => words.every(word => foldText(name).includes(word))).flatMap(([code]) => { const found = catalog.prestacionByCode(code); return found ? [found] : []; }) : [];
    const candidates = catalog.PRESTACIONES.filter(item => tariffMatches(value, item.name, names[item.code] ?? "", item.code, item.group));
    const merged = words.length ? [...renamed, ...candidates, ...catalog.searchPrestaciones(value, 12 + hidden.length)] : catalog.PRESTACIONES.filter(item => preferences[catalogTariffKey(item.code)]?.favorite || prices[item.code]);
    const seen = new Set<string>();
    return rankTariffs(merged.filter(item => !hidden.includes(item.code) && !seen.has(item.code) && seen.add(item.code)), item => catalogTariffKey(item.code), preferences, item => prices[item.code]).slice(0, 8);
  }, [personalOnly, catalog, hidden, names, open, value, preferences, prices]);
  const ownMatches = useMemo(() => {
    const words = foldText(value).trim().split(/\s+/).filter(Boolean);
    return open ? rankTariffs(customs.filter(item => words.length ? tariffMatches(value, item.name, item.specialty) : preferences[customTariffKey(item.id)]?.favorite || item.price), item => customTariffKey(item.id), preferences, item => item.price).slice(0, 5) : [];
  }, [customs, open, value, preferences]);
  return <div className="relative">
    <Input
      maxLength={180} value={value} autoComplete="off" role="combobox" aria-expanded={open && (matches.length > 0 || ownMatches.length > 0)} aria-autocomplete="list"
      onFocus={() => { setOpen(true); if (!personalOnly && !catalog) void import("@/lib/prestaciones-catalog").then(setCatalog); }}
      onBlur={() => setTimeout(() => setOpen(false), 120)}
      onChange={(event) => { onChange(event.target.value); setOpen(true); }}
      placeholder="Ej.: rehabilitación protésica, sellante, exodoncia…"
    />
    {open && (ownMatches.length > 0 || (catalog && matches.length > 0)) && <ul role="listbox" aria-label="Prestaciones sugeridas" className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-[#eae1d9] bg-white py-1 shadow-lg">
      {ownMatches.map((item) => <li key={`own-${item.id}`} role="option" aria-selected={false}>
        <button type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-[#f7f1eb]" onMouseDown={(event) => event.preventDefault()} onClick={() => { onPickCustom(item); setOpen(false); }}>
          <span className="block">{item.name}</span>
          <span className="block text-xs text-[#594775]">{preferences[customTariffKey(item.id)]?.favorite ? "★ · " : ""}Mi prestación{item.price ? ` · ${money(item.price)}` : " · Sin precio"} · {effectiveTariffUnit(item.name, preferences[customTariffKey(item.id)])}</span>
        </button>
      </li>)}
      {catalog && matches.map((item) => <li key={item.code} role="option" aria-selected={false}>
        <button type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-[#f7f1eb]" onMouseDown={(event) => event.preventDefault()} onClick={() => { onPick(names[item.code] ?? catalog.prestacionLabel(item.name), item.code); setOpen(false); }}>
          <span className="block">{names[item.code] ?? catalog.prestacionLabel(item.name)}</span>
          <span className="block text-xs text-[#6e6b7b]">{preferences[catalogTariffKey(item.code)]?.favorite ? "★ · " : ""}{catalog.prestacionLabel(item.group)} · {item.code} · {prices[item.code] ? money(prices[item.code]) : "Sin precio"} · {effectiveTariffUnit(names[item.code] ?? catalog.prestacionLabel(item.name), preferences[catalogTariffKey(item.code)])}</span>
        </button>
      </li>)}
    </ul>}
  </div>;
}

const FILTERS = ["Todas", "Piezas", "Grupo", "Sextante", "Cuadrante", "Arcada", "Boca", "General"] as const;
type BudgetFilter = typeof FILTERS[number];
function budgetFilter(item: BudgetItem): BudgetFilter {
  const zone = parseZone(item.zone)?.option;
  if (zone?.group === "grupo") return "Grupo";
  if (zone?.group === "sextante") return "Sextante";
  if (zone?.group === "cuadrante") return "Cuadrante";
  if (zone?.key.startsWith("arc-")) return "Arcada";
  if (zone?.key === "boca" || zone?.key === "parcial") return "Boca";
  return item.teeth?.length ? "Piezas" : "General";
}
function BudgetDecimalField({ label, value, scale, grouped = false, onChange, invalid = false }: { label: string; value: number; scale: number; grouped?: boolean; onChange: (value: number | null) => void; invalid?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const display = Number.isFinite(value) ? value.toLocaleString("es-CL", { useGrouping: grouped, maximumFractionDigits: scale }) : "";
  return <label className="min-w-0 space-y-1 text-sm font-medium">{label}<Input type="text" inputMode="decimal" autoComplete="off" aria-invalid={invalid || (draft !== null && parseBudgetDecimal(draft, scale, grouped) === null) || undefined} value={draft ?? display} onChange={event => { setDraft(event.target.value); onChange(parseBudgetDecimal(event.target.value, scale, grouped)); }} onBlur={() => { if (draft !== null && parseBudgetDecimal(draft, scale, grouped) !== null) setDraft(null); }} /></label>;
}

/** Arancel propio de una prestación: por código del catálogo o, si no tiene código, por el nombre de una prestación propia. */
export function arancelFor(item: Pick<BudgetItem, "code" | "label" | "customTariffId">, prices: Record<string, number>, customs: Array<{ id?: number; name: string; price: number | null }>): number | null {
  if (item.code) return prices[item.code] ?? null;
  if (item.customTariffId !== undefined) return customs.find(own => own.id === item.customTariffId)?.price ?? null;
  const label = item.label.trim().toLowerCase();
  if (!label) return null;
  const matched = customs.filter(own => own.name.trim().toLowerCase() === label);
  return matched.length === 1 ? matched[0].price : null;
}

export function BudgetItemsEditor({ items, onChange, invalidIndex = null }: { items: BudgetItem[]; onChange: (items: BudgetItem[]) => void; /** Prestación que impidió guardar: se marca en rojo y se lleva a la vista. */ invalidIndex?: number | null }) {
  const sectionRefs = useRef<Array<HTMLElement | null>>([]);
  const [filter, setFilter] = useState<BudgetFilter>("Todas");
  const [phaseFilter, setPhaseFilter] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<number | string | null>(0);
  useEffect(() => {
    if (invalidIndex === null) return;
    setFilter("Todas");
    setPhaseFilter(null);
    const section = sectionRefs.current[invalidIndex];
    section?.scrollIntoView({ block: "center", behavior: "smooth" });
    section?.querySelector<HTMLInputElement>("input[aria-invalid='true']")?.focus({ preventScroll: true });
  }, [invalidIndex]);
  const [personalOnly, setPersonalOnly] = useState(true);
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [customs, setCustoms] = useState<OwnPrestacion[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [preferences, setPreferences] = useState<TariffPreferences>({});
  // Aranceles propios del profesional: al elegir una prestación del catálogo se completa el valor si estaba vacío.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/aranceles").then(response => response.ok ? response.json() as Promise<{ personalOnly?: boolean; prices?: Record<string, number>; hidden?: string[]; names?: Record<string, string>; preferences?: TariffPreferences }> : null).then(result => { if (cancelled || !result) return; setPersonalOnly(result.personalOnly === true); if (result.prices) setPrices(result.prices); if (result.hidden) setHidden(result.hidden); if (result.names) setNames(result.names); if (result.preferences) setPreferences(result.preferences); }).catch(() => {});
    fetch("/api/aranceles/custom").then(response => response.ok ? response.json() as Promise<{ items?: OwnPrestacion[] }> : null).then(result => { if (!cancelled && result?.items) setCustoms(result.items); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);
  const lookupProtocolPrice = (row: ProtocolRow) => {
    if (row.code && (personalOnly || hidden.includes(row.code))) return null;
    const amount = arancelFor(row, prices, customs);
    const name = row.code ? names[row.code] : row.customTariffId ? customs.find(own => own.id === row.customTariffId)?.name : undefined;
    return { label: name ?? row.label, price: amount };
  };
  const update = (index: number, patch: Partial<BudgetItem>) => onChange(items.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));
  const updatePricing = (index: number, quantity: number, unitPrice: number) => update(index, { quantity, unitPrice, amount: budgetLineAmount(quantity, unitPrice) ?? 0 });
  // Clave estable por prestación: al quitar una, la siguiente no hereda el estado (zona, numeración) de la quitada.
  const [rowKeys, setRowKeys] = useState(() => ({ next: items.length, list: items.map((_, i) => i) }));
  if (rowKeys.list.length !== items.length) {
    const list = rowKeys.list.slice(0, items.length);
    let next = rowKeys.next;
    while (list.length < items.length) list.push(next++);
    setRowKeys({ next, list });
  }
  const keyOf = (index: number) => rowKeys.list[index] ?? `n${index}`;
  const removeItem = (index: number) => { setRowKeys(k => ({ next: k.next, list: k.list.filter((_, i) => i !== index) })); onChange(items.filter((_, itemIndex) => itemIndex !== index)); };
  // Si una prestación llega ya puesta (desde Aranceles, el dictado o una plantilla) o el arancel se cargó después,
  // el valor vacío se completa con el arancel propio. Una sola vez por prestación: si el clínico borra el valor, no se vuelve a rellenar.
  const autofilled = useRef(new Set<string>());
  useEffect(() => {
    let changed = false;
    const next = items.map((item, index) => {
      if (item.amount > 0) return item;
      if (item.unitPrice !== undefined || item.quantity !== undefined) return item;
      const price = arancelFor(item, prices, customs);
      const key = `${index}|${item.code ?? ""}|${item.label.trim().toLowerCase()}`;
      if (!price || autofilled.current.has(key)) return item;
      autofilled.current.add(key);
      changed = true;
      return { ...item, amount: price };
    });
    if (changed) onChange(next);
  }, [items, prices, customs, onChange]);
  return <div className="grid min-w-0 items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(220px,0.42fr)]">
    <div className="min-w-0 space-y-3">
    <div className="flex items-center justify-between gap-3">
      <div><h3 className="font-semibold">Prestaciones y fases</h3><p className="text-xs text-[#6e6b7b]">Selecciona una zona y abre solo la prestación que quieras editar.</p></div>
      <Button type="button" variant="outline" size="sm" disabled={items.length >= MAX_BUDGET_ITEMS} onClick={() => { setFilter("Todas"); setPhaseFilter(null); setExpanded(rowKeys.next); onChange([...items, { itemId: crypto.randomUUID(), label: "", amount: 0, phase: "Fase 1", discountPercent: 0 }]); }}><Plus className="mr-1 size-4"/>Agregar</Button>
    </div>
    <BudgetProtocols personalOnly={personalOnly} items={items} lookup={lookupProtocolPrice} renderPrestacion={(row,patch)=><PrestacionField personalOnly={personalOnly} value={row.label} onChange={label=>patch({label,code:undefined,customTariffId:undefined})} onPick={(label,code)=>patch({label,code,customTariffId:undefined,billingUnit:effectiveTariffUnit(label,preferences[catalogTariffKey(code)])})} hidden={hidden} names={names} customs={customs} preferences={preferences} prices={prices} onPickCustom={own=>patch({label:own.name,code:undefined,customTariffId:own.id,billingUnit:effectiveTariffUnit(own.name,preferences[customTariffKey(own.id)])})}/>} onApply={next => { setFilter("Todas"); setPhaseFilter(null); setExpanded(null); onChange(next); }}/>
    <div className="flex flex-wrap gap-1" role="group" aria-label="Filtrar prestaciones por zona">{FILTERS.map(f => <button type="button" key={f} aria-pressed={filter === f} onClick={() => { setFilter(f); setExpanded(null); }} className={"rounded-md border px-2.5 py-2 text-xs font-semibold " + (filter === f ? "bg-[#594775] text-white border-[#594775]" : "bg-white text-[#534f61] border-[#e9e0d8]")}>{f} <span className="opacity-80">{f === "Todas" ? items.length : items.filter(item => budgetFilter(item) === f).length}</span></button>)}</div>
    {budgetPhases(items).length > 1 && <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filtrar por etapa clínica"><span className="mr-1 text-xs font-semibold">Etapa</span><button type="button" aria-pressed={phaseFilter===null} onClick={()=>{setPhaseFilter(null);setExpanded(null);}} className="rounded border px-2 py-1 text-xs aria-pressed:bg-[#594775] aria-pressed:text-white">Todas</button>{budgetPhases(items).map(phase=><button type="button" key={phase.name} aria-pressed={phaseFilter===phase.name} onClick={()=>{setPhaseFilter(phase.name);setExpanded(null);}} className="rounded border px-2 py-1 text-xs aria-pressed:bg-[#594775] aria-pressed:text-white">{phase.name}</button>)}</div>}
    {items.map((item, index) => { const flagged = invalidIndex === index; const open = expanded === keyOf(index) || flagged; const visible = ((filter === "Todas" || filter === budgetFilter(item)) && (phaseFilter === null || budgetPhases([item])[0]?.name === phaseFilter)) || open; const problem = flagged ? budgetItemsProblem([item], true)?.field ?? (item.amount < 1 ? "amount" : null) : null; return <section key={keyOf(index)} ref={element => { sectionRefs.current[index] = element; }} data-invalid={flagged || undefined} hidden={!visible} className={`rounded-xl border p-3 ${flagged ? "border-[#d88d96] bg-[#fff5f5] ring-2 ring-[#e4a0a7]" : "border-[#efe9e3] bg-[#fcfaf8]"}`} aria-label={`Prestación ${index + 1}`}>
      <div className={`flex items-center justify-between gap-3 ${open ? "mb-3" : ""}`}><button type="button" aria-expanded={open} aria-label={`Editar prestación ${index + 1}`} onClick={() => setExpanded(open ? null : keyOf(index))} className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"><span className="min-w-0"><span className="block break-words font-semibold text-[#37353e]">{item.label || `Prestación ${index + 1}`}</span><span className="block break-words text-xs text-[#6e6b7b]">{itemWhereText(item) || "Sin zona"} · {item.phase || "Fase 1"}{item.quantity !== undefined ? ` · ${item.quantity.toLocaleString("es-CL")} ${item.billingUnit ?? priceUnitFromName(item.label) ?? "prestación"}` : ""}</span></span><span className="shrink-0 text-sm font-semibold">{money(budgetItemTotal(item))} {open ? "−" : "+"}</span></button>{items.length > 1 && <button type="button" aria-label={`Quitar prestación ${index + 1}`} className="rounded p-1 text-[#8c4a51] hover:bg-rose-50" onClick={() => removeItem(index)}><Trash2 className="size-4"/></button>}</div>
      {open && <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-medium sm:col-span-2">Prestación<PrestacionField personalOnly={personalOnly} value={item.label} onChange={label => update(index, { label, code: undefined, customTariffId: undefined })} onPick={(label, code) => update(index, { label, code, customTariffId: undefined, billingUnit: effectiveTariffUnit(label, preferences[catalogTariffKey(code)]), ...(prices[code] && !item.amount && item.unitPrice === undefined ? { amount: prices[code] } : {}) })} hidden={hidden} names={names} customs={customs} preferences={preferences} prices={prices} onPickCustom={own => update(index, { label: own.name, code: undefined, customTariffId: own.id, billingUnit: effectiveTariffUnit(own.name, preferences[customTariffKey(own.id)]), ...(own.price && !item.amount && item.unitPrice === undefined ? { amount: own.price } : {}) })}/></label>
        <WherePicker item={item} onChange={patch => update(index, patch)}/>
        <label className="space-y-1 text-sm font-medium">Fase<Input maxLength={80} value={item.phase ?? ""} onChange={event => update(index, { phase: event.target.value })} placeholder="Fase 1 · Resolución"/></label>
        <BudgetDecimalField label="Cantidad" value={item.quantity ?? 1} scale={3} onChange={value => updatePricing(index, value ?? NaN, item.unitPrice ?? item.amount)} invalid={problem === "amount"}/>
        <label className="min-w-0 space-y-1 text-sm font-medium">Unidad de cobro<select value={item.billingUnit ?? priceUnitFromName(item.label) ?? "prestación"} onChange={event => update(index, { billingUnit: event.target.value as BillingUnit })} className="block min-h-10 w-full rounded-md border border-[#e9e0d8] bg-white px-2">{BILLING_UNITS.map(unit => <option key={unit}>{unit}</option>)}</select></label>
        <BudgetDecimalField label="Precio unitario CLP" value={item.unitPrice ?? item.amount} scale={2} grouped onChange={value => updatePricing(index, item.quantity ?? 1, value ?? NaN)} invalid={problem === "amount"}/>
        {arancelFor(item, prices, customs) ? <button type="button" className="self-end rounded border border-[#e9e0d8] px-2 py-2 text-xs text-[#594775]" onClick={() => updatePricing(index, item.quantity ?? 1, arancelFor(item, prices, customs)!)}>Usar mi arancel: {money(arancelFor(item, prices, customs)!)}</button> : null}
        <div className="space-y-2"><div className="flex flex-wrap gap-1" role="group" aria-label="Tipo de descuento">{(["%", "$"] as const).map(mode => <button type="button" key={mode} aria-pressed={mode === "$" ? item.discountAmount !== undefined : item.discountAmount === undefined} className="rounded-md border border-[#e9e0d8] px-3 py-1.5 text-xs aria-pressed:bg-[#594775] aria-pressed:text-white" onClick={() => { if (mode === "$" && item.discountAmount === undefined) update(index, { discountAmount: 0, discountPercent: undefined }); if (mode === "%" && item.discountAmount !== undefined) update(index, { discountAmount: undefined, discountPercent: 0 }); }}>{mode === "$" ? "Monto fijo" : "Porcentaje"}</button>)}</div>{item.discountAmount !== undefined ? <BudgetDecimalField key="fixed" label="Descuento CLP" value={item.discountAmount} scale={0} grouped onChange={value => update(index, { discountAmount: value ?? NaN, discountPercent: undefined })} invalid={problem === "discount"}/> : <BudgetDecimalField key="percent" label="Descuento (%)" value={item.discountPercent ?? 0} scale={2} onChange={value => update(index, { discountPercent: value ?? NaN, discountAmount: undefined })} invalid={problem === "discount"}/>}</div>
        <div className="flex items-end justify-between gap-3 pb-2 text-sm"><span className="text-[#6e6b7b]">Total de la prestación</span><strong>{money(budgetItemTotal(item))}</strong></div>
      </div>}
    </section>; })}
    </div>
    <aside className="min-w-0 rounded-xl bg-[#f7f1eb] p-4 text-sm lg:sticky lg:top-0" aria-label="Resumen del presupuesto">
      <h4 className="mb-3 font-semibold text-[#534f61]">Resumen del plan</h4>
      {(() => { const totals = budgetTotals(items); return <>
        <div className="flex justify-between"><span>Subtotal</span><span>{money(totals.subtotal)}</span></div>
        <div className="mt-1 flex justify-between text-[#646072]"><span>Descuentos</span><span>−{money(totals.discount)}</span></div>
        <div className="mt-3 flex justify-between border-t border-[#d2e7e2] pt-3 text-base font-semibold"><span>Total del plan</span><span className="text-[#594775]">{money(totals.total)}</span></div>
        <div className="mt-3 space-y-1 border-t border-[#e9e0d8] pt-2"><h5 className="font-semibold">Por etapa clínica</h5>{budgetPhases(items).map(phase => <div key={phase.name} className="flex justify-between gap-2 text-xs"><span className="min-w-0 break-words">{phase.name} · {phase.items.length}</span><span className="shrink-0">{money(budgetTotals(phase.items).total)}</span></div>)}</div>
        <p className="mt-3 text-xs text-[#6e6b7b]">El total incluye todas las zonas, aunque estés filtrando una.</p>
      </>; })()}
    </aside>
  </div>;
}

/** Datos que aporta la lista de planes (N°, estado calculado, alta) para que la tarjeta sea una sola, sin resumen aparte. */
export type BudgetBoardInfo = {
  status: { label: string; className: string };
  alternatives: number;
  alta?: { label: string; disabled: boolean; onClick: () => void };
};

const STATE_BUTTONS: Array<{ status: ItemStatus; active: string }> = [
  { status: "pendiente", active: "bg-slate-600 text-white" },
  { status: "iniciada", active: "bg-sky-700 text-white" },
  { status: "terminada", active: "bg-emerald-700 text-white" },
];

export function BudgetCard({
  budget, patientName, parentTitle, paid = 0, payments = [], board, onEdit, onPrint, onCreateAlternative, onSelectPrimary, onRegisterPayment, onSetItemDone, onSetItemStatus, onDelete,
}: {
  budget: BudgetPlan;
  patientName?: string;
  parentTitle?: string;
  paid?: number;
  payments?: BudgetPaymentEntry[];
  onEdit?: () => void;
  onPrint?: () => void;
  onCreateAlternative?: () => void;
  onSelectPrimary?: () => void;
  /** Envía el plan a la papelera (con confirmación en la ficha). */
  onDelete?: () => void;
  onRegisterPayment?: () => void;
  board?: BudgetBoardInfo;
  /** Corrige la fecha (AAAA-MM-DD) de una prestación terminada. Solo planes principales. */
  onSetItemDone?: (index: number, doneOn: string | null) => Promise<void>;
  /** Pendiente / Iniciada / Terminada. Solo planes principales. */
  onSetItemStatus?: (index: number, status: ItemStatus) => Promise<void>;
}) {
  const totals = budgetTotals(budget.items);
  const progress = budgetProgress(budget.items, paid);
  // Pagado y saldo por ítem (abonos marcados + abono libre a lo realizado más antiguo) y cartola del presupuesto.
  const money2 = cartola(budget.items, payments.map(payment => ({ id: payment.id, amount: payment.amount, paidOn: payment.paidOn, allocations: payment.allocations })));
  const [savingIndex, setSavingIndex] = useState<number | null>(null);
  const [itemError, setItemError] = useState("");
  const canTrack = !budget.isAlternative && !!onSetItemStatus;
  const save = async (index: number, action: () => Promise<void>) => {
    setSavingIndex(index); setItemError("");
    try { await action(); } catch (error) { setItemError(error instanceof Error ? error.message : "No se pudo guardar el avance."); } finally { setSavingIndex(null); }
  };
  const setDone = (index: number, doneOn: string) => onSetItemDone && save(index, () => onSetItemDone(index, doneOn));
  const setState = (index: number, status: ItemStatus) => onSetItemStatus && save(index, () => onSetItemStatus(index, status));
  const startedCount = budget.items.filter(item => itemStatus(item) === "iniciada").length;
  const indexed = budget.items.map((item, index) => ({ item, index }));
  const balance = Math.max(0, totals.total - paid);
  return <article className="rounded-xl border border-[#efe9e3] bg-white p-4 transition hover:border-[#bcb7d0] sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-[#6e6b7b]">{board ? `N° ${budget.id} · ` : ""}{budget.date}{budget.status !== "Borrador" && budget.status !== "Alta" ? ` · ${budget.status}` : ""}{budget.mine === false && budget.authorName ? ` · Presupuesto de ${budget.authorName}` : board && budget.authorName ? ` · ${budget.authorName}` : ""}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <strong className="min-w-0 break-words text-[#342e44]">{budget.title}</strong>
          {board && <span className={"rounded-full border px-2.5 py-0.5 text-xs font-semibold " + board.status.className} data-testid={`budget-status-${budget.id}`}>{board.status.label}</span>}
          <span className={"rounded-full px-2.5 py-0.5 text-xs font-semibold " + (budget.isAlternative ? "bg-amber-50 text-amber-800" : "bg-[#f7f1eb] text-[#4b3b62]")}>
            {budget.isAlternative ? "Alternativa" : "Plan principal"}
          </span>
          {board && board.alternatives > 0 && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-800">{board.alternatives} alternativa{board.alternatives === 1 ? "" : "s"}</span>}
        </div>
        {parentTitle && <p className="mt-1 text-sm text-[#6e6b7b]">Alternativa de «{parentTitle}»</p>}
        {patientName && <p className="mt-1 text-sm text-[#6e6b7b]">{patientName}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {onPrint && <Button type="button" variant="outline" size="sm" onClick={onPrint}><FileText className="mr-1 size-4"/>Ver PDF / Imprimir</Button>}
        {onCreateAlternative && <Button type="button" variant="outline" size="sm" onClick={onCreateAlternative}>Crear alternativa</Button>}
        {onSelectPrimary && budget.editable !== false && <Button type="button" variant="outline" size="sm" onClick={onSelectPrimary}>Establecer como principal</Button>}
        {onEdit && budget.editable !== false && <Button type="button" variant="outline" size="sm" onClick={onEdit}>Editar</Button>}
        {board?.alta && <Button type="button" variant="outline" size="sm" disabled={board.alta.disabled} onClick={board.alta.onClick} data-testid={`budget-alta-${budget.id}`}>{board.alta.label}</Button>}
        {onDelete && budget.editable !== false && <Button type="button" variant="outline" size="sm" className="text-[#a43542]" onClick={onDelete} data-testid={`budget-delete-${budget.id}`}><Trash2 className="mr-1 size-4"/>Eliminar</Button>}
      </div>
    </div>
    {budget.isAlternative
      ? <dl className="mt-4 grid grid-cols-1 gap-2 rounded-lg bg-[#fdfaf8] p-3 text-sm" data-testid={`budget-money-${budget.id}`}>
        <div><dt className="text-xs text-[#6e6b7b]">Total</dt><dd className="font-semibold text-[#342e44]">{money(totals.total)}</dd></div>
      </dl>
      : <div className="mt-4"><FinanceTriad summary={financeSummary(budget.items, paid, { closed: isClosedPlan(budget.status) })} testId={`budget-money-${budget.id}`}/></div>}
    {!budget.isAlternative && <div className="mt-4 border-t border-[#f7f1eb] pt-3" data-testid={"budget-progress-" + budget.id}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><strong>Avance del tratamiento</strong><span className="text-[#646072]">{progress.doneCount} de {progress.totalCount} prestaciones realizadas{startedCount > 0 ? ` · ${startedCount} iniciada${startedCount === 1 ? "" : "s"}` : ""} · {progress.percent}%</span></div>
      <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-[#efe9e3]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent} aria-label={`Avance del plan N° ${budget.id}`}><div className="h-full rounded-full bg-[linear-gradient(90deg,#594775,#a29cbb)] transition-all" style={{ width: `${progress.percent}%` }}/></div>
    </div>}
    <div className="mt-4 space-y-4 border-t border-[#f7f1eb] pt-3">
      {canTrack && <p className="text-xs text-[#646072]">Marca cada prestación como Pendiente, Iniciada o Terminada. El estado del plan cambia solo.</p>}
      {budgetPhases(budget.items).map(phase => <section key={phase.name}>
        <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#534f61]">{phase.name}</h4>
        <ul className="space-y-2">{indexed.filter(({ item }) => (item.phase?.trim() || "Etapa 1") === phase.name).map(({ item, index }) => {
          const done = Boolean(item.doneOn);
          const state = itemStatus(item);
          return <li key={`${item.label}-${index}`} className={"flex flex-wrap items-start justify-between gap-x-4 gap-y-1 rounded-lg px-2 py-1.5 text-sm " + (done ? "bg-[#f7f1eb] text-[#4b3f5e]" : "text-[#646072]")} data-testid={`budget-item-${budget.id}-${index}`}>
            <span className="min-w-0 flex-1 basis-56">
              <span className={done ? "font-medium" : ""}>{item.label}</span>
              {item.code ? <span className="ml-2 text-xs text-[#6e6b7b]">Cód. {item.code}</span> : null}
              {item.discountAmount ? <span className="ml-2 text-xs text-[#4b3b62]">−{money(item.discountAmount)}</span> : item.discountPercent ? <span className="ml-2 text-xs text-[#4b3b62]">−{item.discountPercent}%</span> : null}
              {itemWhereText(item) && <span className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-[#4b3b62]" data-testid={`budget-where-${budget.id}-${index}`}><MapPin className="size-3.5 shrink-0 text-[#c95f35]" aria-hidden="true"/>{itemWhereText(item)}</span>}
              {payments.length > 0 && (money2.items[index]?.paid ?? 0) > 0 && <span className="mt-0.5 block text-xs text-[#646072]" data-testid={`budget-item-paid-${budget.id}-${index}`}>Pagado {money(money2.items[index].paid)}{money2.items[index].saldo > 0 ? ` · saldo ${money(money2.items[index].saldo)}` : " · pagado completo"}</span>}
              {state === "iniciada" && <span className="mt-0.5 block text-xs font-medium text-sky-800" data-testid={`budget-started-${budget.id}-${index}`}>Iniciada{item.startedOn ? ` el ${displayIso(item.startedOn)}` : ""}</span>}
              {state === "desevolucion" && <span className="mt-0.5 block text-xs font-medium text-rose-800">Desevolución</span>}
              {done && <span className="mt-0.5 block text-xs text-[#4b3b62]">Realizada el {canTrack && onSetItemDone
                ? <input type="date" aria-label={`Fecha en que se realizó «${item.label}»`} className="rounded border border-[#e9e0d8] bg-white px-1 text-xs" value={item.doneOn} max={chileToday()} disabled={savingIndex !== null} onChange={event => { if (event.target.value) void setDone(index, event.target.value); }}/>
                : displayIso(item.doneOn!)}</span>}
            </span>
            <span className="shrink-0 font-medium">{item.amount > 0 ? money(budgetItemTotal(item)) : <em className="text-xs text-[#6e6b7b]">Por definir</em>}</span>
            {canTrack && <span role="group" aria-label={`Estado de «${item.label}»`} className="inline-flex w-full overflow-hidden rounded-lg border border-[#ddd5ce] bg-white sm:w-auto">
              {STATE_BUTTONS.map(button => <button key={button.status} type="button" aria-pressed={state === button.status} disabled={savingIndex !== null} onClick={() => { if (state !== button.status) void setState(index, button.status); }}
                className={"min-h-10 flex-1 border-l border-[#efe9e3] px-3 text-xs font-semibold transition first:border-l-0 disabled:opacity-60 sm:min-h-9 " + (state === button.status ? button.active : "text-[#534f61] hover:bg-[#fbf7f4]")} data-testid={`budget-state-${budget.id}-${index}-${button.status}`}>{ITEM_STATUS_LABEL[button.status]}</button>)}
            </span>}
          </li>;
        })}</ul>
      </section>)}
      {itemError && <p role="alert" className="text-sm text-[#a43542]">{itemError}</p>}
    </div>
    {budget.isAlternative
      ? <p className="mt-4 border-t border-[#f7f1eb] pt-3 text-xs text-[#6e6b7b]">Esta opción es solo una cotización. Para asociarle pagos, primero establécela como plan principal.</p>
      : <>
        <div className="mt-4 border-t border-[#f7f1eb] pt-4" data-testid={"budget-payment-panel-" + budget.id}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h4 className="font-semibold">Pagos y abonos de este tratamiento</h4>
            {balance > 0 && onRegisterPayment && <Button type="button" size="sm" className="bg-[#594775] hover:bg-[#4b3b62]" onClick={onRegisterPayment}><Wallet className="mr-2 size-4"/>Registrar pago o abono</Button>}
            {balance === 0 && (budget.items.some(item => item.amount === 0)
              ? <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">Hay prestaciones por definir</span>
              : <span className="rounded-full bg-[#f7f1eb] px-3 py-1 text-xs font-semibold text-[#4b3b62]">Plan pagado</span>)}
          </div>
          {payments.length
            ? <ul className="mt-3 space-y-2">{payments.map(payment => <li key={payment.id} className="flex flex-wrap justify-between gap-2 rounded-lg bg-[#fbf8f5] px-3 py-2 text-sm"><span><strong>{money(payment.amount)}</strong> · {paymentMethodLabel[payment.method] ?? payment.method}{payment.concept ? " · " + payment.concept : ""}</span><span className="text-[#6e6b7b]">{payment.date}</span></li>)}</ul>
            : <p className="mt-2 text-xs leading-5 text-[#6e6b7b]">Sin abonos asociados. El dictado no modifica este saldo por sí solo; confirma cada pago o regístralo manualmente aquí.</p>}
        </div>
      </>}
  </article>;
}
