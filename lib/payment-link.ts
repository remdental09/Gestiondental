/** Acepta solo destinos HTTPS oficiales de Mercado Pago para compartir cobros. */
export function normalizeMercadoPagoUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const input = value.trim();
  if (!input || input.length > 2048) return null;

  try {
    const url = new URL(input);
    const host = url.hostname.toLowerCase();
    const officialHost = /(^|\.)mercadopago\.(cl|com)$/.test(host) || host === "mpago.la";
    if (url.protocol !== "https:" || !officialHost || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function formatPaymentAmount(amount: number): string {
  return new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 }).format(amount);
}

export function paymentLinkMessage(patientName: string, clinicName: string, url: string, amount: number | null, budget: { id: number; title: string } | null = null): string {
  const firstName = patientName.trim().split(/\s+/)[0] || "";
  const greeting = firstName ? `Hola ${firstName}.` : "Hola.";
  const amountText = amount ? ` por ${formatPaymentAmount(amount)}` : "";
  const budgetText = budget ? `\nPresupuesto asociado: N° ${budget.id} · ${budget.title}.` : "";
  return `${greeting} Te compartimos el enlace de pago${amountText} de ${clinicName || "la clínica"}.${budgetText}\n\n${url}\n\nEl pago se completa en Mercado Pago. Si ya pagaste, puedes enviarnos el comprobante o avisarnos por este medio.`;
}
