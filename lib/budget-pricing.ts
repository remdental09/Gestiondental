/** Smart Budget: decimal inputs, integer CLP ledger. No floating point multiplication of money. */
export const MAX_BUDGET_ITEMS = 100;
export const BILLING_UNITS = ["prestación", "pieza", "cara", "grupo", "sextante", "cuadrante", "arcada", "boca", "sesión", "unidad"] as const;
export type BillingUnit = typeof BILLING_UNITS[number];

/** Chilean comma or plain dot; grouped monetary values use dots before a comma or groups of 3 digits. */
export function parseBudgetDecimal(raw: unknown, scale: number, grouped = false): number | null {
  if (typeof raw !== "number" && typeof raw !== "string") return null;
  let s = String(raw).trim();
  if (grouped) s = s.replace(/^\$\s*/, "").replace(/\s+/g, "");
  if (s.includes(",")) {
    if (grouped && /^\d{1,3}(?:\.\d{3})+,\d+$/.test(s)) s = s.replace(/\./g, "");
    s = s.replace(",", ".");
  } else if (grouped && typeof raw === "string" && /^\d{1,3}(?:\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, "");
  }
  if (!/^\d+(?:\.\d+)?$/.test(s)) return null;
  const [whole, fraction = ""] = s.split(".");
  if (fraction.length > scale || whole.length > 10) return null;
  const value = Number(s);
  return Number.isFinite(value) ? value : null;
}

export function budgetLineAmount(quantity: unknown, unitPrice: unknown): number | null {
  const q = parseBudgetDecimal(quantity, 3), p = parseBudgetDecimal(unitPrice, 2, true);
  if (q === null || p === null || q <= 0 || q > 10000 || p > 1000000000) return null;
  const product = BigInt(Math.round(q * 1000)) * BigInt(Math.round(p * 100));
  const amount = Number((product + BigInt(50000)) / BigInt(100000));
  return amount <= 1000000000 ? amount : null;
}
