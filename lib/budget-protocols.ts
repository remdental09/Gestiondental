import { budgetLineAmount, BILLING_UNITS, parseBudgetDecimal, type BillingUnit } from "./budget-pricing.ts";
import { type BudgetItem, budgetItemsProblem } from "./budget-plans.ts";

export const MAX_PROTOCOL_ROWS = 30;
export const MAX_PERSONAL_PROTOCOLS = 100;
export type ProtocolRow = { label: string; phase: string; quantity: number; billingUnit: BillingUnit; code?: string; customTariffId?: number };
export type ProtocolDraft = { name: string; rows: ProtocolRow[] };
export type SavedProtocol = ProtocolDraft & { id: string };
const clean = (value: unknown, max: number) => typeof value === "string" ? value.trim().replace(/\s+/g," ").slice(0,max) : "";
/** Only reusable planning fields. Never copy patient identity, teeth, dates, status, discounts, area or price history. */
export function normalizeProtocol(value: unknown): ProtocolDraft | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const name = clean(record.name, 100);
  if (!name || !Array.isArray(record.rows) || record.rows.length < 1 || record.rows.length > MAX_PROTOCOL_ROWS) return null;
  const rows: ProtocolRow[] = [];
  for (const raw of record.rows) {
    if (!raw || typeof raw !== "object") return null;
    const row = raw as Record<string, unknown>;
    const label = clean(row.label, 180), phase = clean(row.phase, 80);
    const quantity = parseBudgetDecimal(row.quantity, 3);
    if (!label || !phase || quantity === null || quantity <= 0 || quantity > 10000 || !BILLING_UNITS.includes(row.billingUnit as BillingUnit)) return null;
    const code = typeof row.code === "string" && /^\d{7}$/.test(row.code) ? row.code : undefined;
    const customTariffId = !code && typeof row.customTariffId === "number" && Number.isSafeInteger(row.customTariffId) && row.customTariffId > 0 ? row.customTariffId : undefined;
    rows.push({ label, phase, quantity, billingUnit: row.billingUnit as BillingUnit, ...(code ? {code} : {}), ...(customTariffId ? {customTariffId} : {}) });
  }
  return {name, rows};
}
export type ProtocolTariff = { label: string; price: number | null };
export type ProtocolPriceLookup = (row: ProtocolRow) => ProtocolTariff | null;
/** No clinical indication is implied by a template. Current tariff, not a previous patient's price. */
export function instantiateProtocol(protocol: ProtocolDraft, lookup: ProtocolPriceLookup): BudgetItem[] {
  return protocol.rows.map(row => {
    const current = lookup(row);
    const price = current?.price ?? 0;
    const amount = budgetLineAmount(row.quantity, price);
    const usable = amount !== null ? price : 0;
    return {label: current?.label || row.label, phase: row.phase, quantity: row.quantity, unitPrice: usable, amount: amount ?? 0, billingUnit: row.billingUnit, ...(row.code ? {code:row.code} : {}), ...(row.customTariffId ? {customTariffId:row.customTariffId} : {}), itemId: crypto.randomUUID()};
  });
}
export function appendProtocolRows(existing: BudgetItem[], added: BudgetItem[]): BudgetItem[] | null {
  // Keep original row positions. Only replace the sole, untouched blank initial row.
  const blank = existing.length === 1 && !existing[0].label.trim() && existing[0].amount === 0 && !existing[0].teeth?.length && !existing[0].zone && !existing[0].area && !existing[0].doneOn && !existing[0].status;
  const merged = [...(blank ? [] : existing), ...added];
  return budgetItemsProblem(merged,true) ? null : merged;
}
const row = (label:string,phase:string,billingUnit:BillingUnit="prestación"):ProtocolRow => ({label,phase,billingUnit,quantity:1});
/** Examples for manual editing; no clinical prescription, quantities or prices inferred from diagnosis. */
export const EXAMPLE_PROTOCOLS: ProtocolDraft[] = [
  {name:"Implantología unitaria", rows:[row("Evaluación y planificación","1 · Planificación"),row("Instalación de implante","2 · Cirugía","pieza"),row("Rehabilitación sobre implante","3 · Rehabilitación","pieza"),row("Control","4 · Seguimiento")]},
  {name:"Rehabilitación por arcada", rows:[row("Evaluación y planificación","1 · Planificación"),row("Rehabilitación provisoria","2 · Provisoria","arcada"),row("Rehabilitación definitiva","3 · Definitiva","arcada"),row("Control","4 · Seguimiento")]},
  {name:"Periodoncia", rows:[row("Evaluación periodontal","1 · Evaluación"),row("Tratamiento periodontal","2 · Tratamiento"),row("Reevaluación periodontal","3 · Reevaluación"),row("Mantención periodontal","4 · Mantención")]},
  {name:"Endodoncia y restauración", rows:[row("Evaluación","1 · Evaluación"),row("Tratamiento endodóntico","2 · Tratamiento","pieza"),row("Restauración","3 · Restauración","pieza"),row("Control","4 · Seguimiento")]}
];
