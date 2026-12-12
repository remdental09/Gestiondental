import { BILLING_UNITS, type BillingUnit } from "./budget-pricing.ts";
import { priceUnitFromName } from "./treatment-zones.ts";

export type TariffPreference = { favorite: boolean; unit: BillingUnit | null };
export type TariffPreferences = Record<string, TariffPreference>;
export const catalogTariffKey = (code: string) => "catalog:" + code;
export const customTariffKey = (id: number) => "custom:" + id;
export function validTariffKey(key: unknown): key is string {
  return typeof key === "string" && /^(?:catalog:\d{7}|custom:[1-9]\d{0,14})$/.test(key);
}
export function validTariffUnit(unit: unknown): unit is BillingUnit {
  return typeof unit === "string" && BILLING_UNITS.includes(unit as BillingUnit);
}
export function effectiveTariffUnit(label: string, preference?: TariffPreference): BillingUnit {
  return preference?.unit ?? priceUnitFromName(label) ?? "prestación";
}
export function tariffMatches(query: string, ...fields: string[]): boolean {
  const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const text = fields.map(fold).join(" ");
  return fold(query).trim().split(/\s+/).filter(Boolean).every(word => text.includes(word));
}
export function rankTariffs<T>(items: T[], key: (item: T) => string, prefs: TariffPreferences, price: (item: T) => number | null | undefined): T[] {
  return [...items].sort((a,b) => Number(!!prefs[key(b)]?.favorite) - Number(!!prefs[key(a)]?.favorite) || Number((price(b) ?? 0) > 0) - Number((price(a) ?? 0) > 0));
}
