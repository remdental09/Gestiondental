import { GPT_LIVE_ACTIVE_USD_PER_MINUTE } from "./live-usage.ts";

/** Tope mensual de créditos para Niza (GPT-Live), en dólares. 0 significa «sin tope definido». */
export const LIVE_CREDIT_PREF_KEY = "liveMonthlyCreditUsd";
export const MAX_LIVE_CREDIT_USD = 10_000;

export function normalizeLiveCredit(value: unknown): number {
  const text = typeof value === "string" ? value.trim().replace(/\s|US\$|\$/gi, "").replace(",", ".") : value;
  const number = Number(text);
  if (!Number.isFinite(number) || number <= 0) return 0;
  return Math.min(MAX_LIVE_CREDIT_USD, Math.round(number * 100) / 100);
}

export type LiveCreditLevel = "sin-tope" | "ok" | "atencion" | "agotado";
export type LiveCreditStatus = {
  limitUsd: number;
  usedUsd: number;
  remainingUsd: number;
  /** 0–100, para el ancho de la barra. */
  percent: number;
  level: LiveCreditLevel;
  /** Minutos de conversación activa que quedan con la tarifa publicada. */
  minutesLeft: number;
};

/** Calcula la barra de créditos: lo usado en el mes contra el tope que fijó el profesional. */
export function liveCreditStatus(limitUsd: number, usedUsd: number): LiveCreditStatus {
  const limit = normalizeLiveCredit(limitUsd);
  const used = Math.max(0, Number.isFinite(usedUsd) ? usedUsd : 0);
  if (!limit) return { limitUsd: 0, usedUsd: used, remainingUsd: 0, percent: 0, level: "sin-tope", minutesLeft: 0 };
  const remaining = Math.max(0, limit - used);
  const ratio = used / limit;
  return {
    limitUsd: limit,
    usedUsd: used,
    remainingUsd: remaining,
    percent: Math.min(100, Math.round(ratio * 1000) / 10),
    level: ratio >= 1 ? "agotado" : ratio >= 0.8 ? "atencion" : "ok",
    minutesLeft: Math.floor(remaining / GPT_LIVE_ACTIVE_USD_PER_MINUTE),
  };
}

/** Montos legibles: dos decimales; solo los montos menores a un centavo muestran más precisión. */
export function formatLiveUsd(amount: number, currency = "USD"): string {
  const value = Number.isFinite(amount) ? amount : 0;
  const small = value > 0 && value < 0.01;
  return new Intl.NumberFormat("es-CL", {
    style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: small ? 4 : 2,
  }).format(value);
}
