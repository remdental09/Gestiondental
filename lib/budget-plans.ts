import { parseZone, zoneFixesTeeth, zoneLabel, zoneTeeth } from "./treatment-zones.ts";
import { formatFdiTooth, fdiToChile } from "./tooth-numbering.ts";
import { BILLING_UNITS, MAX_BUDGET_ITEMS, budgetLineAmount, parseBudgetDecimal, type BillingUnit } from "./budget-pricing.ts";

export type BudgetItem = {
  label: string;
  amount: number;
  /** Stable within a plan; old records may not have an identifier yet. */
  itemId?: string;
  quantity?: number;
  unitPrice?: number;
  billingUnit?: BillingUnit;
  phase?: string;
  discountPercent?: number;
  /** Descuento fijo en pesos enteros. Excluyente con el descuento porcentual. */
  discountAmount?: number;
  /** Código del catálogo de prestaciones (7 dígitos), si la prestación se eligió o reconoció allí. */
  code?: string;
  /** ID de prestación propia, para distinguir nombres iguales en especialidades distintas. */
  customTariffId?: number;
  /** Piezas FDI a las que corresponde la prestación (11–48 permanentes, 51–85 temporales). */
  teeth?: number[];
  /** Zona de aplicación cuando no es una pieza suelta: «perm:cuad-1», «temp:boca», «perm:sext-3» (ver treatment-zones). Las piezas que cubre van en `teeth`. */
  zone?: string;
  /** Detalle libre de dónde se trabaja («sitios con sacos > 4 mm», «zona edéntula 3.5–3.7»). */
  area?: string;
  /** Fecha (AAAA-MM-DD) en que se realizó; ausente mientras está pendiente. Con doneOn el ítem está «Terminado». */
  doneOn?: string;
  /** Caras de la pieza (M, O, D, V, P), como en Dentalsoft «2.7 m,o». */
  surfaces?: string[];
  /** «iniciada» (en curso desde startedOn) o «desevolucion» (se revirtió); sin estado y sin doneOn = «pendiente». */
  status?: "iniciada" | "desevolucion";
  /** Fecha (AAAA-MM-DD) en que se inició el tratamiento del ítem. */
  startedOn?: string;
  /** Profesional que lo realiza (nombre). */
  professional?: string;
};

/** Estado del ítem (la unidad del presupuesto, como en Dentalsoft). */
export const ITEM_STATUSES = ["pendiente", "iniciada", "terminada", "desevolucion"] as const;
export type ItemStatus = typeof ITEM_STATUSES[number];
export const ITEM_STATUS_LABEL: Record<ItemStatus, string> = { pendiente: "Pendiente", iniciada: "Iniciada", terminada: "Terminada", desevolucion: "Desevolución" };
export function itemStatus(item: Pick<BudgetItem, "doneOn" | "status">): ItemStatus {
  if (item.doneOn) return "terminada";
  if (item.status === "iniciada") return "iniciada";
  if (item.status === "desevolucion") return "desevolucion";
  return "pendiente";
}
/** Cambia el estado de un ítem con su fecha (terminada → doneOn; iniciada → startedOn; pendiente limpia). */
export function withItemStatus(item: BudgetItem, status: ItemStatus, date: string): BudgetItem {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { doneOn: _d, status: _s, ...rest } = item;
  if (status === "terminada") return { ...rest, ...(item.startedOn ? {} : { startedOn: date }), doneOn: date };
  if (status === "iniciada") return { ...rest, status: "iniciada", startedOn: item.startedOn || date };
  if (status === "desevolucion") return { ...rest, status: "desevolucion" };
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { startedOn: _st, ...clean } = rest;
  return clean;
}
const SURFACE_ORDER = ["M", "O", "D", "V", "P"];
export const normalizeSurfaces = (value: unknown): string[] => Array.isArray(value)
  ? SURFACE_ORDER.filter(s => value.some(v => typeof v === "string" && (v.toUpperCase() === s || (s === "P" && v.toUpperCase() === "L") || (s === "O" && v.toUpperCase() === "I"))))
  : [];

export type BudgetTotals = { subtotal: number; discount: number; total: number };

export type BudgetRelationship = {
  isAlternative: boolean;
  parentBudgetId: number | null;
};

export type BudgetRecordData = BudgetRelationship & { items: BudgetItem[] };

/**
 * Supports both the original JSON array and the versioned envelope used for
 * alternatives. The database column remains unchanged, so existing plans and
 * both deployment targets keep the same D1 schema.
 */
export function decodeBudgetData(value: string): BudgetRecordData {
  const parsed: unknown = JSON.parse(value);
  if (Array.isArray(parsed)) {
    const items = normalizeBudgetItems(parsed, true);
    if (!items) throw new Error("Presupuesto almacenado con prestaciones inválidas.");
    return { items, isAlternative: false, parentBudgetId: null };
  }
  if (!parsed || typeof parsed !== "object") throw new Error("Presupuesto almacenado con formato inválido.");
  const record = parsed as Record<string, unknown>;
  const items = normalizeBudgetItems(record.items, true);
  if (!items) throw new Error("Presupuesto almacenado con prestaciones inválidas.");
  const parentId = Number(record.parentBudgetId);
  const isAlternative = record.version === 1 && record.isAlternative === true
    && Number.isSafeInteger(parentId) && parentId > 0;
  return { items, isAlternative, parentBudgetId: isAlternative ? parentId : null };
}

export function encodeBudgetData(items: BudgetItem[], relationship: BudgetRelationship): string {
  const isAlternative = relationship.isAlternative
    && Number.isSafeInteger(relationship.parentBudgetId)
    && Number(relationship.parentBudgetId) > 0;
  return JSON.stringify({
    version: 1,
    items,
    isAlternative,
    parentBudgetId: isAlternative ? relationship.parentBudgetId : null,
  });
}

/** `allowZero`: valor «por definir» (presupuesto rápido). Lo ya guardado siempre se lee con 0 permitido. */
/** Qué falla en las prestaciones de un plan, para decirlo con nombre y número en vez de un aviso genérico. */
export type BudgetItemProblem = { index: number | null; field: "items" | "label" | "amount" | "discount" | "total"; message: string };

function readDiscount(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === "") return 0;
  const value = typeof raw === "string" && raw.includes(",") ? Number(raw.replace(",", ".")) : Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 100) return null;
  // Se aceptan decimales (6,72 %): se guarda con dos decimales como máximo.
  return Math.round(value * 100) / 100;
}

/** Primer problema de la lista de prestaciones, o null si se puede guardar. Usa las mismas reglas que normalizeBudgetItems. */
export function budgetItemsProblem(value: unknown, allowZero = false): BudgetItemProblem | null {
  if (!Array.isArray(value) || value.length < 1) return { index: null, field: "items", message: "Agrega al menos una prestación." };
  if (value.length > MAX_BUDGET_ITEMS) return { index: null, field: "items", message: `Un plan admite hasta ${MAX_BUDGET_ITEMS} prestaciones; este tiene ${value.length}.` };
  let subtotal = 0;
  const ids = new Set<string>();
  for (const [index, raw] of value.entries()) {
    const n = index + 1;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { index, field: "items", message: `La prestación ${n} no es válida.` };
    const item = raw as Record<string, unknown>;
    const label = typeof item.label === "string" ? item.label.trim() : "";
    const name = label ? `«${label.slice(0, 60)}»` : "";
    if (!label) return { index, field: "label", message: `Prestación ${n}: falta el nombre de la prestación.` };
    const structured = item.quantity !== undefined || item.unitPrice !== undefined;
    const calculated = structured ? budgetLineAmount(item.quantity, item.unitPrice) : null;
    if (structured && (calculated === null || calculated !== Number(item.amount))) return { index, field: "amount", message: `Prestación ${n} ${name}: revisa cantidad y precio unitario; el importe debe coincidir.` };
    if (item.itemId !== undefined) {
      if (typeof item.itemId !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(item.itemId) || ids.has(item.itemId)) return { index, field: "items", message: "Identificador de prestación inválido o duplicado." };
      ids.add(item.itemId);
    }
    if (item.billingUnit !== undefined && !BILLING_UNITS.includes(item.billingUnit as BillingUnit)) return { index, field: "amount", message: `Prestación ${n}: unidad de cobro inválida.` };
    const amount = Number(item.amount);
    if (!Number.isFinite(amount) || amount < (allowZero ? 0 : 1)) return { index, field: "amount", message: `Prestación ${n} ${name}: falta el valor en pesos.` };
    if (!Number.isSafeInteger(amount)) return { index, field: "amount", message: `Prestación ${n} ${name}: el valor debe ser en pesos enteros, sin decimales.` };
    if (amount > 1_000_000_000) return { index, field: "amount", message: `Prestación ${n} ${name}: el valor supera $1.000.000.000.` };
    const percent = readDiscount(item.discountPercent);
    if (percent === null) return { index, field: "discount", message: `Prestación ${n} ${name}: el descuento debe ser un porcentaje entre 0 y 100.` };
    if (item.discountAmount !== undefined && (typeof item.discountAmount !== "number" || !Number.isSafeInteger(item.discountAmount) || item.discountAmount < 0 || item.discountAmount > amount || percent > 0)) return { index, field: "discount", message: `Prestación ${n} ${name}: el descuento fijo no puede superar el importe ni combinarse con un porcentaje.` };
    subtotal += amount;
    if (subtotal > 1_000_000_000) return { index: null, field: "total", message: "El total del plan supera $1.000.000.000." };
  }
  return null;
}

/** Quita las filas que quedaron en blanco (sin nombre ni valor), p. ej. la que se agregó al final y no se usó. */
export function withoutBlankBudgetRows<T extends { label?: unknown; amount?: unknown }>(items: T[]): T[] {
  const kept = items.filter(item => (typeof item.label === "string" && item.label.trim()) || Number(item.amount) > 0);
  return kept.length ? kept : items;
}

export function normalizeBudgetItems(value: unknown, allowZero = false): BudgetItem[] | null {
  if (budgetItemsProblem(value, allowZero)) return null;
  const items: BudgetItem[] = [];
  for (const raw of value as Array<Record<string, unknown>>) {
    const item = raw;
    const label = (item.label as string).trim().slice(0, 180);
    const amount = Number(item.amount);
    const phase = typeof item.phase === "string" ? item.phase.trim().slice(0, 80) : "";
    const discountPercent = readDiscount(item.discountPercent) ?? 0;
    const code = typeof item.code === "string" && /^\d{7}$/.test(item.code.trim()) ? item.code.trim() : "";
    const zone = typeof item.zone === "string" && parseZone(item.zone) ? item.zone : "";
    const teeth = normalizeTeeth(zoneFixesTeeth(zone) ? zoneTeeth(zone) : item.teeth);
    const area = typeof item.area === "string" ? item.area.replace(/\s+/g, " ").trim().slice(0, 160) : "";
    const doneOn = typeof item.doneOn === "string" && validIsoDate(item.doneOn) ? item.doneOn : "";
    const startedOn = typeof item.startedOn === "string" && validIsoDate(item.startedOn) ? item.startedOn : "";
    const status = !doneOn && (item.status === "iniciada" || item.status === "desevolucion") ? item.status : "";
    const surfaces = normalizeSurfaces(item.surfaces);
    const professional = typeof item.professional === "string" ? item.professional.replace(/\s+/g, " ").trim().slice(0, 80) : "";
    // Ítems antiguos sin pieza ni zona: la pieza escrita en el nombre («Corona 3.6») pasa a ser su zona (pieza).
    const derivedTeeth = !teeth.length && !zone ? labelTeeth(label) : [];
    const pricing = item.quantity !== undefined && item.unitPrice !== undefined
      ? { quantity: parseBudgetDecimal(item.quantity, 3)!, unitPrice: parseBudgetDecimal(item.unitPrice, 2, true)! } : {};
    items.push({ label, amount, ...pricing, ...(typeof item.itemId === "string" ? { itemId: item.itemId } : {}), ...(item.billingUnit ? { billingUnit: item.billingUnit as BillingUnit } : {}), ...(phase ? { phase } : {}), ...(discountPercent ? { discountPercent } : {}), ...(typeof item.discountAmount === "number" ? { discountAmount: item.discountAmount } : {}), ...(code ? { code } : {}), ...(typeof item.customTariffId === "number" && Number.isSafeInteger(item.customTariffId) && item.customTariffId > 0 && !code ? { customTariffId: item.customTariffId } : {}), ...(teeth.length ? { teeth } : derivedTeeth.length ? { teeth: derivedTeeth } : {}), ...(zone ? { zone } : {}), ...(area ? { area } : {}), ...(doneOn ? { doneOn } : {}), ...(surfaces.length ? { surfaces } : {}), ...(status ? { status } : {}), ...(startedOn ? { startedOn } : {}), ...(professional ? { professional } : {}) });
  }
  return items;
}

/** Assign IDs only on writes, never change the identity of an existing item. */
export function withBudgetItemIds(items: BudgetItem[]): BudgetItem[] {
  return items.map(item => item.itemId ? item : { ...item, itemId: crypto.randomUUID() });
}

/** Old explicit payment assignments use index + label. Until migrated, never move/rename
 * an existing paid plan's rows. Pricing and phases remain editable and appending is safe. */
export function preservesPaidBudgetRows(previous: BudgetItem[], next: BudgetItem[]): boolean {
  return previous.every((item, index) => {
    const candidate = next[index];
    return !!candidate && (!item.itemId || candidate.itemId === item.itemId)
      && item.label === candidate.label && (item.zone ?? "") === (candidate.zone ?? "")
      && JSON.stringify(item.teeth ?? []) === JSON.stringify(candidate.teeth ?? [])
      && JSON.stringify(item.surfaces ?? []) === JSON.stringify(candidate.surfaces ?? []);
  });
}

/** A budget edit must never silently turn clinical history into a different treatment. */
export const hasBudgetClinicalHistory = (item:BudgetItem):boolean => !!(item.doneOn || item.startedOn || item.status || item.professional);
export function preservesBudgetClinicalHistory(previous:BudgetItem[],next:BudgetItem[]):boolean {
  const signature=(item:BudgetItem)=>JSON.stringify([item.label,item.code??null,item.customTariffId??null,item.zone??"",item.area??"",[...(item.teeth??[])].sort((a,b)=>a-b),[...(item.surfaces??[])].sort(),item.doneOn??"",item.startedOn??"",item.status??"",item.professional??""]);
  return previous.every((item,index)=>{
    if(!hasBudgetClinicalHistory(item))return true;
    const candidate=item.itemId?next.find(row=>row.itemId===item.itemId):next[index];
    return !!candidate&&signature(item)===signature(candidate);
  });
}

/** Preserve the exact rounding of historical rows; new structured prices use integer basis points. */
export function budgetItemDiscount(item: BudgetItem): number {
  if (item.discountAmount !== undefined) return item.discountAmount;
  const percent = item.discountPercent ?? 0;
  return item.quantity === undefined ? Math.round(item.amount * percent / 100) : Math.round(item.amount * Math.round(percent * 100) / 10000);
}

export function budgetTotals(items: BudgetItem[]): BudgetTotals {
  const subtotal = items.reduce((sum, item) => sum + item.amount, 0);
  const discount = items.reduce((sum, item) => sum + budgetItemDiscount(item), 0);
  return { subtotal, discount, total: Math.max(0, subtotal - discount) };
}

export function budgetItemTotal(item: BudgetItem): number {
  return Math.max(0, item.amount - budgetItemDiscount(item));
}

export function budgetPhases(items: BudgetItem[]): Array<{ name: string; items: BudgetItem[] }> {
  const phases = new Map<string, BudgetItem[]>();
  for (const item of items) {
    const name = item.phase?.trim() || "Etapa 1";
    phases.set(name, [...(phases.get(name) ?? []), item]);
  }
  return [...phases].map(([name, grouped]) => ({ name, items: grouped }));
}

/** Pieza FDI válida: permanentes 11–48 y temporales 51–85. */
export function validFdi(tooth: number): boolean {
  if (!Number.isInteger(tooth)) return false;
  const quadrant = Math.floor(tooth / 10), position = tooth % 10;
  if (quadrant >= 1 && quadrant <= 4) return position >= 1 && position <= 8;
  if (quadrant >= 5 && quadrant <= 8) return position >= 1 && position <= 5;
  return false;
}

export function validIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function normalizeTeeth(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  const teeth = value.map(Number).filter(validFdi);
  return [...new Set(teeth)].sort((a, b) => a - b).slice(0, 32);
}

/** Lee piezas escritas como «3.6, 4.6», «36 46» o «pieza 1.1». Ignora números que no son piezas FDI. */
export function parseTeethText(text: string): number[] {
  const found: number[] = [];
  for (const match of text.matchAll(/(?<![\d.,$])([1-8])[.,]?([1-8])(?![\d.,]?\d)/g)) {
    const tooth = Number(match[1]) * 10 + Number(match[2]);
    if (validFdi(tooth)) found.push(tooth);
  }
  return [...new Set(found)].sort((a, b) => a - b);
}

/** Piezas de la prestación: las asignadas o, si no hay, las escritas con punto en el nombre («Corona 3.6»). */
export function itemTeeth(item: BudgetItem): number[] {
  if (item.teeth?.length) return item.teeth;
  return labelTeeth(item.label);
}
function labelTeeth(label: string): number[] {
  const found: number[] = [];
  for (const match of label.matchAll(/(?<![\d.])([1-8])\.([1-8])(?![\d])/g)) {
    const tooth = Number(match[1]) * 10 + Number(match[2]);
    if (validFdi(tooth)) found.push(tooth);
  }
  return [...new Set(found)].sort((a, b) => a - b);
}

export type BudgetProgress = {
  totalCount: number;
  doneCount: number;
  doneValue: number;
  pendingValue: number;
  paid: number;
  /** Lo realizado que aún no se ha pagado. */
  owedForDone: number;
  /** Abonos que exceden lo realizado (anticipo para lo pendiente). */
  advance: number;
  percent: number;
};

export function budgetProgress(items: BudgetItem[], paid: number): BudgetProgress {
  const done = items.filter(item => item.doneOn);
  const doneValue = done.reduce((sum, item) => sum + budgetItemTotal(item), 0);
  const total = budgetTotals(items).total;
  const pendingValue = Math.max(0, total - doneValue);
  return {
    totalCount: items.length,
    doneCount: done.length,
    doneValue,
    pendingValue,
    paid,
    owedForDone: Math.max(0, doneValue - paid),
    advance: Math.max(0, paid - doneValue),
    percent: items.length ? Math.round(done.length / items.length * 100) : 0,
  };
}

export type PlannedToothItem = { budgetId: number; budgetTitle: string; index: number; label: string; doneOn?: string };

/** Prestaciones de los planes principales agrupadas por pieza FDI (las alternativas no se muestran en el odontograma). */
export function plannedByTooth(plans: Array<{ id: number; title: string; isAlternative: boolean; items: BudgetItem[] }>): Record<number, PlannedToothItem[]> {
  const byTooth: Record<number, PlannedToothItem[]> = {};
  for (const plan of plans) {
    if (plan.isAlternative) continue;
    plan.items.forEach((item, index) => {
      for (const tooth of itemTeeth(item)) {
        (byTooth[tooth] ??= []).push({ budgetId: plan.id, budgetTitle: plan.title, index, label: item.label, ...(item.doneOn ? { doneOn: item.doneOn } : {}) });
      }
    });
  }
  return byTooth;
}

/**
 * Dónde se trabaja, en una línea para el plan, la ficha y el PDF:
 * «Boca completa», «Sextante 2 · 1.3–2.3», «Piezas 1.2, 1.4 · Chile 7, 5», más el detalle libre si lo hay.
 */
export function itemWhereText(item: BudgetItem, options: { chile?: boolean } = {}): string {
  const parts: string[] = [];
  const zone = parseZone(item.zone);
  const teeth = itemTeeth(item);
  if (zone) {
    const label = zoneLabel(item.zone);
    const range = zone.option.key === "boca" || zone.option.usesTeeth ? "" : ` · ${zone.option.range}`;
    parts.push(label + range);
  }
  if (teeth.length && (!zone || zone.option.usesTeeth)) {
    parts.push(`${teeth.length === 1 ? "Pieza" : "Piezas"} ${teeth.map(formatFdiTooth).join(", ")}${options.chile === false ? "" : ` · Chile ${teeth.map(fdiToChile).join(", ")}`}`);
  }
  if (item.area?.trim()) parts.push(item.area.trim());
  return parts.join(" — ");
}

/** Exact stored-plan version for optimistic concurrency. Excludes display metadata and payments. */
export function budgetVersionData(budget:{title:string;status:string;items:BudgetItem[];isAlternative?:boolean;parentBudgetId?:number|null}):string {
  return JSON.stringify([budget.title,budget.status,normalizeBudgetItems(budget.items,true)??budget.items,!!budget.isAlternative,budget.parentBudgetId??null]);
}
export function sameBudgetContents(a:BudgetItem[],b:BudgetItem[]):boolean {
  const canonical=(items:BudgetItem[])=>JSON.stringify((normalizeBudgetItems(items,true)??items).map(({itemId:_id,...item})=>item));
  return canonical(a)===canonical(b);
}
