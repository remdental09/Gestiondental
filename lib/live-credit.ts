/**
 * Crédito de minutos de Niza (GPT-Live). Por defecto 60 minutos al mes por usuario, contados desde que se activó el crédito: al agotarse,
 * Niza se corta sola y no vuelve a activarse hasta que se renueve el periodo (pedido del usuario, 9-dic-2026).
 */
export const LIVE_MINUTES_PREF_KEY = "liveCreditMinutes";
export const LIVE_PERIOD_PREF_KEY = "liveCreditPeriod";
export const DEFAULT_LIVE_CREDIT_MINUTES = 60;
/** Desde cuándo se cuentan los minutos (ISO); se fija la primera vez que se consulta el crédito, para no cobrar el uso anterior. */
export const LIVE_SINCE_PREF_KEY = "liveCreditSince";
export const MAX_LIVE_CREDIT_MINUTES = 6000;
/** Avisos antes del corte, en segundos restantes. */
export const LIVE_CREDIT_WARNINGS = [5 * 60, 60] as const;

export type LiveCreditPeriod = "mes" | "dia" | "conversacion" | "saldo";
export const DEFAULT_LIVE_CREDIT_PERIOD: LiveCreditPeriod = "mes";
export const LIVE_PERIOD_LABEL: Record<LiveCreditPeriod, string> = { mes: "al mes", dia: "al día", conversacion: "por conversación", saldo: "de saldo personal" };

export function normalizeLiveMinutes(value: unknown): number {
  if (value === undefined || value === null || value === "") return DEFAULT_LIVE_CREDIT_MINUTES;
  const number = Number(typeof value === "string" ? value.trim().replace(",", ".") : value);
  if (!Number.isFinite(number) || number < 1) return DEFAULT_LIVE_CREDIT_MINUTES;
  return Math.min(MAX_LIVE_CREDIT_MINUTES, Math.floor(number));
}

export function normalizeLivePeriod(value: unknown): LiveCreditPeriod {
  return value === "dia" || value === "conversacion" || value === "mes" ? value : DEFAULT_LIVE_CREDIT_PERIOD;
}

/** Desde qué día (YYYY-MM-DD, hora de Chile) cuenta el periodo; null si el crédito es por conversación. */
export function livePeriodStart(period: LiveCreditPeriod, today: string): string | null {
  if (period === "conversacion" || period === "saldo") return null;
  return period === "dia" ? today : today.slice(0, 7) + "-01";
}

export type LiveCreditLevel = "ok" | "atencion" | "agotado";
export type LiveCreditStatus = {
  limitMinutes: number;
  usedSeconds: number;
  remainingSeconds: number;
  /** 0–100, para el ancho de la barra. */
  percent: number;
  level: LiveCreditLevel;
};

export function liveCreditStatus(limitMinutes: number, usedSeconds: number): LiveCreditStatus {
  return liveCreditStatusSeconds(normalizeLiveMinutes(limitMinutes) * 60, usedSeconds);
}

export function liveCreditStatusSeconds(total: number, usedSeconds: number): LiveCreditStatus {
  total = Math.max(0, Math.floor(Number.isFinite(total) ? total : 0));
  const limit = Math.ceil(total / 60);
  const used = Math.max(0, Math.floor(Number.isFinite(usedSeconds) ? usedSeconds : 0));
  const remaining = Math.max(0, total - used);
  const ratio = total ? used / total : 1;
  return {
    limitMinutes: limit,
    usedSeconds: used,
    remainingSeconds: remaining,
    percent: Math.min(100, Math.round(ratio * 1000) / 10),
    level: remaining <= 0 ? "agotado" : ratio >= 0.8 ? "atencion" : "ok",
  };
}

/** «12 min», «45 s» o «1 min 30 s». */
export function formatLiveMinutes(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60), rest = total % 60;
  if (!minutes) return rest + " s";
  return rest && minutes < 5 ? minutes + " min " + rest + " s" : minutes + " min";
}

/**
 * Minutos que quedan, redondeados hacia arriba: así «usados» (hacia abajo) + «quedan» suman el tope
 * (90 min 30 s usados de 200 → «90 min» y «quedan 110 min», no 109). Bajo 5 minutos se muestran también los segundos.
 */
export function formatLiveRemaining(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  if (total < 5 * 60) return formatLiveMinutes(total);
  return Math.ceil(total / 60) + " min";
}

export function liveCreditExhaustedMessage(limitMinutes: number, period: LiveCreditPeriod): string {
  if (period === "saldo") return "Niza no tiene saldo de minutos disponible. Solicita una nueva asignación al administrador.";
  const when = period === "mes" ? " Se renueva el próximo mes." : period === "dia" ? " Se renueva mañana." : " Puedes iniciar otra conversación.";
  return "Niza se desactivó: se usaron los " + limitMinutes + " minutos de conversación " + LIVE_PERIOD_LABEL[period] + "." + when;
}

/** Montos legibles: dos decimales; solo los montos menores a un centavo muestran más precisión. */
export function formatLiveUsd(amount: number, currency = "USD"): string {
  const value = Number.isFinite(amount) ? amount : 0;
  const small = value > 0 && value < 0.01;
  return new Intl.NumberFormat("es-CL", {
    style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: small ? 4 : 2,
  }).format(value);
}
