import { MAX_PRICE, type PriceMap } from "./aranceles.ts";
import { catalogTariffKey, customTariffKey } from "./arancel-smart.ts";

/** Reajuste del arancel completo por porcentaje (IPC u otro). El porcentaje se maneja en centésimas: 4,5 % = 450. */
export const ROUNDINGS = [1, 10, 100, 500, 1000] as const;
export type Rounding = typeof ROUNDINGS[number];
export const DEFAULT_ROUNDING: Rounding = 100;
export const MAX_RAISE = 100_00;
export const MAX_CUT = 90_00;

/** Un precio que cambia: [clave del arancel, precio anterior, precio nuevo]. */
export type AdjustedPrice = [key: string, before: number, after: number];
export type TariffAdjustment = { id: string; percent: number; rounding: number; changed: number; createdAt: string };

/** «4,5», «4.5 %» → 450. Hasta dos decimales, sin signo (subir o bajar se elige aparte). null si no sirve. */
export function parsePercent(text: string): number | null {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(text.replace(/[\s%]/g, ""));
  if (!match) return null;
  const value = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return value > 0 ? value : null;
}
export const validPercent = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value !== 0 && value >= -MAX_CUT && value <= MAX_RAISE;
export const validRounding = (value: unknown): value is Rounding => ROUNDINGS.includes(value as Rounding);
export const percentLabel = (value: number) => `${value > 0 ? "+" : "−"}${(Math.abs(value) / 100).toLocaleString("es-CL", { maximumFractionDigits: 2 })} %`;

/** Precio reajustado. El redondeo nunca invierte el sentido: al subir ningún precio baja, y al bajar ninguno sube ni llega a cero. */
export function adjustPrice(price: number, percent: number, rounding: Rounding): number {
  const exact = Math.round(price * (10_000 + percent) / 10_000);
  const rounded = Math.round(price * (10_000 + percent) / 10_000 / rounding) * rounding;
  if (percent > 0) return Math.max(price, rounded);
  return Math.min(price, rounded > 0 ? rounded : Math.max(1, exact));
}

type OwnPrice = { id: number; price: number | null };
/** Precios vigentes (catálogo y prestaciones propias). `seen` (clave → precio) es el arancel que el profesional vio al confirmar. */
export function pricedTariffs(prices: PriceMap, customs: OwnPrice[]) {
  const rows: Array<[key: string, price: number]> = [
    ...Object.entries(prices).map(([code, price]): [string, number] => [catalogTariffKey(code), price]),
    ...customs.flatMap((item): Array<[string, number]> => item.price === null ? [] : [[customTariffKey(item.id), item.price]]),
  ];
  return { rows, count: rows.length, seen: Object.fromEntries(rows) as PriceMap };
}
/** ¿Lo que vio el profesional es, precio por precio, el arancel vigente? */
export function sameTariffs(seen: unknown, current: PriceMap): boolean {
  if (!seen || typeof seen !== "object") return false;
  const entries = Object.entries(seen);
  return entries.length === Object.keys(current).length && entries.every(([key, price]) => current[key] === price);
}

export function planAdjustment(rows: Array<[key: string, price: number]>, percent: number, rounding: Rounding) {
  const changes = rows.map(([key, price]): AdjustedPrice => [key, price, adjustPrice(price, percent, rounding)]);
  return { changes: changes.filter(([, before, after]) => before !== after), tooHigh: changes.some(([, , after]) => after > MAX_PRICE) };
}
