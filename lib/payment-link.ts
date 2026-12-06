/** Proveedor de pago externo elegido para compartir un cobro. */
export type PaymentProvider = "mercadopago" | "transbank";

export function paymentProviderLabel(provider: PaymentProvider): string {
  return provider === "transbank" ? "Transbank (Webpay.cl)" : "Mercado Pago";
}

/** Acepta solo HTTPS y dominios oficiales del proveedor seleccionado. */
export function normalizePaymentProviderUrl(value: unknown, provider: PaymentProvider): string | null {
  if (typeof value !== "string") return null;
  const input = value.trim();
  if (!input || input.length > 2048) return null;

  try {
    const url = new URL(input);
    const host = url.hostname.toLowerCase();
    const officialHost = provider === "transbank"
      ? /(^|\\.)transbank\\.cl$/.test(host) || /(^|\\.)webpay\\.cl$/.test(host)
      : /(^|\\.)mercadopago\\.(cl|com)$/.test(host) || host === "mpago.la";
    if (url.protocol !== "https:" || !officialHost || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Se conserva este nombre para consumidores anteriores del helper. */
export function normalizeMercadoPagoUrl(value: unknown): string | null {
  return normalizePaymentProviderUrl(value, "mercadopago");
}

export function normalizeTransbankUrl(value: unknown): string | null {
  return normalizePaymentProviderUrl(value, "transbank");
}

export function formatPaymentAmount(amount: number): string {
  return new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 }).format(amount);
}

export function paymentLinkMessage(
  patientName: string,
  clinicName: string,
  url: string,
  amount: number | null,
  budget: { id: number; title: string } | null = null,
  provider: PaymentProvider = "mercadopago",
): string {
  const firstName = patientName.trim().split(/\\s+/)[0] || "";
  const greeting = firstName ? `Hola ${firstName}.` : "Hola.";
  const amountText = amount ? ` por ${formatPaymentAmount(amount)}` : "";
  const budgetText = budget ? `\\nPresupuesto asociado: N° ${budget.id} · ${budget.title}.` : "";
  const providerName = paymentProviderLabel(provider);
  return `${greeting} Te compartimos el enlace de pago${amountText} de ${clinicName || "la clínica"} mediante ${providerName}.${budgetText}\\n\\n${url}\\n\\nEl pago se completa en ${providerName}. Si ya pagaste, puedes enviarnos el comprobante o avisarnos por este medio.`;
}
