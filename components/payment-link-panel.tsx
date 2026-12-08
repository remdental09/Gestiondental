"use client";

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Check, FileText, Mail, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatPaymentAmount, normalizePaymentProviderUrl, paymentLinkMessage, paymentProviderLabel, type PaymentProvider } from "@/lib/payment-link";
import { PaymentLinksSettings, usePaymentLinks } from "@/components/payment-links-settings";
import type { BudgetPlan } from "@/components/budget-plan";

const BudgetPrintDialog = lazy(() => import("@/components/budget-print-dialog").then(module => ({ default: module.BudgetPrintDialog })));

type PaymentPatient = { id: number; name: string; phone: string; email: string };
type PaymentBudget = Pick<BudgetPlan, "id" | "patientId" | "title" | "items" | "status" | "date" | "isAlternative" | "parentBudgetId"> & { paid: number };
type Props = { patient: PaymentPatient | null; budgets?: PaymentBudget[]; initialBudgetId?: number | null; clinicName: string };

function whatsappNumber(phone: string): string {
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("56") && digits.length === 11) return digits;
  if (digits.length === 9 && digits.startsWith("9")) return `56${digits}`;
  if (digits.length === 8) return `569${digits}`;
  return digits.length >= 8 && digits.length <= 15 ? digits : "";
}

export function PaymentLinkPanel({ patient, budgets = [], initialBudgetId = null, clinicName }: Props) {
  const links = usePaymentLinks();
  const { paymentUrls, savedUrls, selectedProvider, setSelectedProvider, linkError } = links;
  const [amount, setAmount] = useState("");
  const [selectedBudgetId, setSelectedBudgetId] = useState(initialBudgetId !== null ? String(initialBudgetId) : "");
  const [budgetPreviewOpen, setBudgetPreviewOpen] = useState(false);
  const [mailOpen, setMailOpen] = useState(false);
  const [mailBusy, setMailBusy] = useState(false);
  const [mailError, setMailError] = useState("");
  const [mailSentTo, setMailSentTo] = useState("");

  const paymentUrl = paymentUrls[selectedProvider];
  const savedUrl = savedUrls[selectedProvider];
  const providerName = paymentProviderLabel(selectedProvider);
  const normalizedUrl = normalizePaymentProviderUrl(paymentUrl, selectedProvider);
  const linkChanged = paymentUrl.trim() !== savedUrl;
  const amountNumber = amount.trim() ? Number(amount) : null;
  const validAmount = amountNumber === null || (Number.isSafeInteger(amountNumber) && amountNumber > 0 && amountNumber <= 1_000_000_000);
  const validEmail = patient ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patient.email.trim()) : false;
  const readyToShare = Boolean(patient && savedUrl) && !linkChanged && validAmount;
  const phoneNumber = whatsappNumber(patient?.phone ?? "");
  const selectedBudget = budgets.find(budget => String(budget.id) === selectedBudgetId) ?? null;
  const autoOpenedBudgetId = useRef<number | null>(null);

  useEffect(() => {
    if (initialBudgetId !== null && selectedBudget?.id === initialBudgetId && autoOpenedBudgetId.current !== initialBudgetId) {
      autoOpenedBudgetId.current = initialBudgetId;
      setBudgetPreviewOpen(true);
    }
  }, [initialBudgetId, selectedBudget?.id]);
  const message = savedUrl && patient ? paymentLinkMessage(patient.name, clinicName || "la clínica", savedUrl, amountNumber, selectedBudget, selectedProvider) : "";

  const shareOnWhatsApp = () => {
    if (!patient || !readyToShare || !phoneNumber) return;
    window.open(`https://wa.me/${phoneNumber}?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
  };

  const sendEmail = async () => {
    if (!patient || !readyToShare || !patient.email) return;
    setMailBusy(true);
    setMailError("");
    try {
      const response = await fetch("/api/payment-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId: patient.id, amount: amountNumber, provider: selectedProvider, ...(selectedBudget ? { budgetId: selectedBudget.id } : {}) }),
      });
      const data = await response.json().catch(() => ({})) as { ok?: boolean; to?: string; error?: string };
      if (!response.ok || !data.ok) throw new Error(data.error || "No se pudo enviar el correo.");
      setMailSentTo(data.to || patient.email);
    } catch (error) {
      setMailError(error instanceof Error ? error.message : "No se pudo enviar el correo.");
    } finally {
      setMailBusy(false);
    }
  };

  return <div className="mx-auto max-w-3xl space-y-6" data-testid="payment-link-panel">
    <PaymentLinksSettings links={links}/>

    {patient ? <>
    <section className="surface space-y-4">
      <div><h3 className="text-lg font-semibold">Compartir un cobro</h3><p className="mt-1 text-sm leading-6 text-[#646072]">El link de {providerName} se preparará para la ficha abierta. El pago se completa en {providerName}.</p></div>
      <div className="rounded-lg border border-[#e9e0d8] bg-[#fbf8f6] p-3" data-testid="payment-link-active-patient">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#646072]">Paciente de esta ficha</p>
        <p className="mt-1 font-semibold">{patient.name}</p>
        <p className="mt-0.5 text-sm text-[#646072]">{patient.email || "Sin correo"} · {patient.phone || "Sin teléfono"}</p>
      </div>
      <label className="block space-y-1.5 text-sm font-medium" htmlFor="payment-link-provider">Medio de pago
        <select id="payment-link-provider" className="h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm" value={selectedProvider} onChange={event => setSelectedProvider(event.target.value as PaymentProvider)} data-testid="payment-link-provider">
          <option value="mercadopago">Mercado Pago</option>
          <option value="transbank">Transbank · Webpay.cl</option>
        </select>
      </label>
      <label className="block max-w-xs space-y-1.5 text-sm font-medium" htmlFor="payment-link-amount">Monto en CLP para el mensaje (opcional)
        <Input id="payment-link-amount" type="number" inputMode="numeric" min="1" max="1000000000" step="1" value={amount} onChange={event => setAmount(event.target.value)} placeholder="Ej.: 90000" aria-invalid={!validAmount} data-testid="payment-link-amount"/>
      </label>
      <label className="block space-y-1.5 text-sm font-medium" htmlFor="payment-link-budget">Presupuesto asociado (opcional)
        <select id="payment-link-budget" className="h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm" value={selectedBudgetId} onChange={event => { const value = event.target.value; setSelectedBudgetId(value); setBudgetPreviewOpen(Boolean(value)); }} disabled={budgets.length===0} data-testid="payment-link-budget">
          <option value="">{budgets.length ? "Sin asociar presupuesto" : "Esta ficha no tiene presupuestos disponibles"}</option>
          {budgets.map(budget=><option key={budget.id} value={budget.id}>N° {budget.id} · {budget.title} · {budget.date} · {budget.status}</option>)}
        </select>
      </label>
      {selectedBudget && <section className="flex flex-col gap-3 rounded-lg border border-[#e9e0d8] bg-[#fbf8f6] p-3 sm:flex-row sm:items-center sm:justify-between" data-testid="payment-link-budget-preview">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#646072]">Presupuesto N° {selectedBudget.id}</p>
          <p className="mt-1 text-sm text-[#646072]">Abre la vista de emisión: el mismo PDF que se entrega al paciente.</p>
        </div>
        <Button type="button" variant="outline" className="w-full shrink-0 border-[#594775] text-[#594775] sm:w-auto" onClick={() => setBudgetPreviewOpen(true)} data-testid="payment-link-budget-open">
          <FileText className="mr-2 size-4"/>Ver presupuesto completo
        </Button>
      </section>}
      <Suspense fallback={null}>
        <BudgetPrintDialog open={budgetPreviewOpen && Boolean(selectedBudget)} onOpenChange={setBudgetPreviewOpen} budget={selectedBudget} patientName={patient.name}/>
      </Suspense>
      <p className="text-xs leading-5 text-[#646072]">{selectedBudget?`El folio N° ${selectedBudget.id} se incluirá en el mensaje. El pago no se registra automáticamente en SpeakDent.`:budgets.length?"Elige un presupuesto para incluir su folio en el mensaje.":"Esta ficha no tiene presupuestos disponibles para asociar."} El monto es informativo; el pago se completa en {providerName}.</p>
      {!validAmount && <p role="alert" className="text-sm text-rose-800">Ingresa un monto entero entre $1 y $1.000.000.000.</p>}
      {!savedUrl && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">Primero guarda tu link de {providerName}.</p>}
      {savedUrl && <div className="rounded-lg border border-[#efe9e3] bg-[#fbf8f6] p-3 text-sm leading-6 text-[#4b3f5e]" data-testid="payment-link-message-preview"><p className="mb-1 font-semibold">Vista previa del mensaje</p><p className="whitespace-pre-line">{message}</p></div>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="bg-[#147d58] hover:bg-[#106746]" onClick={shareOnWhatsApp} disabled={!readyToShare || !phoneNumber} data-testid="payment-link-whatsapp"><MessageCircle className="mr-2 size-4"/>WhatsApp</Button>
        <Button type="button" variant="outline" className="border-[#594775] text-[#594775]" onClick={() => { setMailError(""); setMailSentTo(""); setMailOpen(true); }} disabled={!readyToShare || !validEmail} data-testid="payment-link-email"><Mail className="mr-2 size-4"/>Enviar por correo</Button>
      </div>
      {!phoneNumber && patient.phone && <p className="text-sm text-[#646072]">El teléfono de esta ficha no tiene un formato válido para WhatsApp.</p>}
      {!patient.phone && <p className="text-sm text-[#646072]">Esta ficha no tiene un teléfono registrado.</p>}
      {!patient.email && <p className="text-sm text-[#646072]">Esta ficha no tiene un correo registrado.</p>}
      {patient.email && !validEmail && <p className="text-sm text-[#646072]">El correo de esta ficha no tiene un formato válido.</p>}
    </section>

    <Dialog open={mailOpen} onOpenChange={open => { if (!open && !mailBusy) setMailOpen(false); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Enviar link de pago de {providerName}</DialogTitle><DialogDescription>Revisa la ficha, el presupuesto, el correo y el enlace antes de enviarlo.</DialogDescription></DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="rounded-lg border border-[#efe9e3] bg-[#fbf8f6] p-3"><p className="font-semibold">{patient.name}</p><p className="mt-1 text-[#594775]">{patient.email}</p>{selectedBudget&&<p className="mt-2 text-sm text-[#594775]">Presupuesto: N° {selectedBudget.id} · {selectedBudget.title}</p>}{amountNumber && <p className="mt-2">Monto informado: <strong>{formatPaymentAmount(amountNumber)}</strong></p>}<a href={savedUrl} target="_blank" rel="noopener noreferrer" className="mt-2 block break-all text-[#594775] underline">{savedUrl}</a></div>
          <p className="text-xs leading-5 text-[#646072]">El correo saldrá desde la cuenta de envío conectada a la clínica. El pago no se registra automáticamente.</p>
        </div>
        {mailSentTo && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"><Check className="mr-1 inline size-4"/>Correo enviado a {mailSentTo}.</p>}
        {mailError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">{mailError}</p>}
        <DialogFooter><Button type="button" variant="outline" onClick={() => setMailOpen(false)} disabled={mailBusy}>{mailSentTo ? "Cerrar" : "Cancelar"}</Button>{!mailSentTo && <Button type="button" className="bg-[#594775] hover:bg-[#4b3b62]" onClick={() => void sendEmail()} disabled={mailBusy || !readyToShare}>{mailBusy ? "Enviando…" : "Confirmar y enviar"}</Button>}</DialogFooter>
      </DialogContent>
    </Dialog>
    </> : <section className="surface" data-testid="payment-link-no-patient"><p className="font-semibold">Para enviar el enlace, abre primero una ficha de paciente.</p><p className="mt-1 text-sm leading-6 text-[#646072]">El envío se habilitará automáticamente para la ficha activa. Aquí puedes configurar y guardar los links de pago de cada proveedor.</p></section>}
  </div>;
}
