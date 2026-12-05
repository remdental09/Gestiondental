"use client";

import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Link2, Mail, MessageCircle, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { budgetItemTotal, budgetTotals, type BudgetItem } from "@/lib/budget-plans";
import { formatPaymentAmount, normalizeMercadoPagoUrl, paymentLinkMessage } from "@/lib/payment-link";

type PaymentPatient = { id: number; name: string; phone: string; email: string };
type PaymentBudget = { id: number; title: string; date: string; status: string; items: BudgetItem[]; paid: number };
type Props = { patient: PaymentPatient | null; budgets?: PaymentBudget[]; clinicName: string };

function whatsappNumber(phone: string): string {
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("56") && digits.length === 11) return digits;
  if (digits.length === 9 && digits.startsWith("9")) return `56${digits}`;
  if (digits.length === 8) return `569${digits}`;
  return digits.length >= 8 && digits.length <= 15 ? digits : "";
}

export function PaymentLinkPanel({ patient, budgets = [], clinicName }: Props) {
  const [paymentUrl, setPaymentUrl] = useState("");
  const [savedUrl, setSavedUrl] = useState("");
  const [loadingLink, setLoadingLink] = useState(true);
  const [savingLink, setSavingLink] = useState(false);
  const [linkError, setLinkError] = useState("");
  const [linkStatus, setLinkStatus] = useState("");
  const [copied, setCopied] = useState(false);
  const [amount, setAmount] = useState("");
  const [selectedBudgetId, setSelectedBudgetId] = useState("");
  const [mailOpen, setMailOpen] = useState(false);
  const [mailBusy, setMailBusy] = useState(false);
  const [mailError, setMailError] = useState("");
  const [mailSentTo, setMailSentTo] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/payment-link", { cache: "no-store" })
      .then(async response => {
        const data = await response.json().catch(() => ({})) as { paymentUrl?: string; error?: string };
        if (!response.ok) throw new Error(data.error || "No se pudo leer tu link de pago.");
        if (!cancelled) {
          setPaymentUrl(data.paymentUrl || "");
          setSavedUrl(data.paymentUrl || "");
        }
      })
      .catch(error => { if (!cancelled) setLinkError(error instanceof Error ? error.message : "No se pudo leer tu link de pago."); })
      .finally(() => { if (!cancelled) setLoadingLink(false); });
    return () => { cancelled = true; };
  }, []);

  const normalizedUrl = normalizeMercadoPagoUrl(paymentUrl);
  const linkChanged = paymentUrl.trim() !== savedUrl;
  const amountNumber = amount.trim() ? Number(amount) : null;
  const validAmount = amountNumber === null || (Number.isSafeInteger(amountNumber) && amountNumber > 0 && amountNumber <= 1_000_000_000);
  const validEmail = patient ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patient.email.trim()) : false;
  const readyToShare = Boolean(patient && savedUrl) && !linkChanged && validAmount;
  const phoneNumber = whatsappNumber(patient?.phone ?? "");
  const selectedBudget = budgets.find(budget => String(budget.id) === selectedBudgetId) ?? null;
  const message = savedUrl && patient ? paymentLinkMessage(patient.name, clinicName || "la clínica", savedUrl, amountNumber, selectedBudget) : "";

  const saveLink = async () => {
    setLinkError("");
    setLinkStatus("");
    const trimmed = paymentUrl.trim();
    if (trimmed && !normalizedUrl) {
      setLinkError("Pega un enlace HTTPS oficial de Mercado Pago, por ejemplo link.mercadopago.cl.");
      return;
    }
    setSavingLink(true);
    try {
      const response = await fetch("/api/payment-link", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentUrl: trimmed ? normalizedUrl : "" }),
      });
      const data = await response.json().catch(() => ({})) as { paymentUrl?: string; error?: string };
      if (!response.ok) throw new Error(data.error || "No se pudo guardar el link.");
      setPaymentUrl(data.paymentUrl || "");
      setSavedUrl(data.paymentUrl || "");
      setLinkStatus(data.paymentUrl ? "Link guardado en tu cuenta." : "Link quitado de tu cuenta.");
    } catch (error) {
      setLinkError(error instanceof Error ? error.message : "No se pudo guardar el link.");
    } finally {
      setSavingLink(false);
    }
  };

  const copyLink = async () => {
    if (!savedUrl) return;
    try {
      await navigator.clipboard.writeText(savedUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setLinkError("No pude copiar el link. Selecciónalo y cópialo manualmente.");
    }
  };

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
        body: JSON.stringify({ patientId: patient.id, amount: amountNumber, ...(selectedBudget ? { budgetId: selectedBudget.id } : {}) }),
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
    <section className="surface space-y-4">
      <div className="flex items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#e6e4ee] text-[#473a6d]"><Link2 className="size-5"/></span>
        <div><h3 className="text-lg font-semibold">Tu link de Mercado Pago</h3><p className="mt-1 text-sm leading-6 text-[#615f73]">Pega el enlace que creaste en Mercado Pago. Cada usuario guarda el suyo en su cuenta.</p></div>
      </div>
      <label className="block space-y-1.5 text-sm font-medium" htmlFor="professional-payment-link">Link de pago
        <Input id="professional-payment-link" type="url" inputMode="url" autoComplete="url" maxLength={2048} value={paymentUrl} onChange={event => { setPaymentUrl(event.target.value); setLinkError(""); setLinkStatus(""); }} placeholder="https://link.mercadopago.cl/tu-negocio" data-testid="payment-link-input"/>
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" className="bg-[#473a6d] hover:bg-[#3a2f5a]" onClick={() => void saveLink()} disabled={loadingLink || savingLink || Boolean(paymentUrl.trim() && !normalizedUrl)} data-testid="payment-link-save"><Save className="mr-2 size-4"/>{savingLink ? "Guardando…" : savedUrl && !paymentUrl.trim() ? "Quitar link" : "Guardar link"}</Button>
        {savedUrl && <>
          <Button type="button" variant="outline" onClick={() => void copyLink()}><Copy className="mr-2 size-4"/>{copied ? "Copiado" : "Copiar link"}</Button>
          <a href={savedUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-md px-3 text-sm font-medium text-[#473a6d] underline underline-offset-4"><ExternalLink className="size-4"/>Abrir Mercado Pago</a>
        </>}
      </div>
      {loadingLink && <p role="status" className="text-sm text-[#615f73]">Cargando tu link…</p>}
      {linkChanged && <p className="text-sm text-amber-900">Guarda los cambios antes de compartir.</p>}
      {linkStatus && <p role="status" className="text-sm font-medium text-emerald-800">{linkStatus}</p>}
      {linkError && <p role="alert" className="text-sm font-medium text-rose-800">{linkError}</p>}
    </section>

    {patient ? <>
    <section className="surface space-y-4">
      <div><h3 className="text-lg font-semibold">Compartir un cobro</h3><p className="mt-1 text-sm leading-6 text-[#615f73]">Este link se preparará para la ficha abierta. El pago se completa en Mercado Pago.</p></div>
      <div className="rounded-lg border border-[#dddbe6] bg-[#f8f7fa] p-3" data-testid="payment-link-active-patient">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#615f73]">Paciente de esta ficha</p>
        <p className="mt-1 font-semibold">{patient.name}</p>
        <p className="mt-0.5 text-sm text-[#615f73]">{patient.email || "Sin correo"} · {patient.phone || "Sin teléfono"}</p>
      </div>
      <label className="block max-w-xs space-y-1.5 text-sm font-medium" htmlFor="payment-link-amount">Monto en CLP (opcional)
        <Input id="payment-link-amount" type="number" inputMode="numeric" min="1" max="1000000000" step="1" value={amount} onChange={event => setAmount(event.target.value)} placeholder="Ej.: 90000" aria-invalid={!validAmount} data-testid="payment-link-amount"/>
      </label>
      <label className="block space-y-1.5 text-sm font-medium" htmlFor="payment-link-budget">Presupuesto asociado (opcional)
        <select id="payment-link-budget" className="h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm" value={selectedBudgetId} onChange={event => setSelectedBudgetId(event.target.value)} disabled={budgets.length===0} data-testid="payment-link-budget">
          <option value="">{budgets.length ? "Sin asociar presupuesto" : "Esta ficha no tiene presupuestos disponibles"}</option>
          {budgets.map(budget=><option key={budget.id} value={budget.id}>N° {budget.id} · {budget.title} · {budget.date} · {budget.status}</option>)}
        </select>
      </label>
      {selectedBudget && (() => {
        const totals = budgetTotals(selectedBudget.items);
        const balance = Math.max(0, totals.total - selectedBudget.paid);
        return <section className="space-y-3 rounded-lg border border-[#dddbe6] bg-[#f8f7fa] p-3" data-testid="payment-link-budget-preview">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#615f73]">Detalle del presupuesto</p>
            <p className="mt-1 font-semibold">N° {selectedBudget.id} · {selectedBudget.title}</p>
            <p className="mt-0.5 text-sm text-[#615f73]">{selectedBudget.date} · {selectedBudget.status}</p>
          </div>
          {selectedBudget.items.length ? <ul className="divide-y divide-[#e6e4ee] rounded-md border border-[#e6e4ee] bg-white px-3">
            {selectedBudget.items.map((item, index) => <li key={${item.label}-${index}} className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-1 py-2" data-testid="payment-link-budget-item">
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-medium">{item.label}</p>
                {item.phase && <p className="mt-0.5 text-xs text-[#615f73]">{item.phase}</p>}
              </div>
              <span className="shrink-0 text-sm font-semibold">{formatPaymentAmount(budgetItemTotal(item))}</span>
            </li>)}
          </ul> : <p className="rounded-md border border-[#e6e4ee] bg-white p-3 text-sm text-[#615f73]">Este presupuesto no tiene prestaciones guardadas.</p>}
          {totals.discount > 0 && <p className="text-sm text-[#615f73]">Descuento incluido: {formatPaymentAmount(totals.discount)}</p>}
          <dl className="grid gap-2 border-t border-[#dddbe6] pt-3 sm:grid-cols-3">
            <div><dt className="text-xs text-[#615f73]">Total del presupuesto</dt><dd className="font-semibold">{formatPaymentAmount(totals.total)}</dd></div>
            <div><dt className="text-xs text-[#615f73]">Abonado</dt><dd className="font-semibold">{formatPaymentAmount(selectedBudget.paid)}</dd></div>
            <div><dt className="text-xs text-[#615f73]">Saldo pendiente</dt><dd className="font-semibold">{formatPaymentAmount(balance)}</dd></div>
          </dl>
        </section>;
      })()}
      <p className="text-xs leading-5 text-[#615f73]">{selectedBudget?`El folio N° ${selectedBudget.id} se incluirá en el mensaje. El pago no se registra automáticamente en SpeakDent.`:budgets.length?"Elige un presupuesto para incluir su folio en el mensaje.":"Esta ficha no tiene presupuestos disponibles para asociar."} El monto es informativo; el pago se completa en Mercado Pago.</p>
      {!validAmount && <p role="alert" className="text-sm text-rose-800">Ingresa un monto entero entre $1 y $1.000.000.000.</p>}
      {!savedUrl && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">Primero guarda tu link de Mercado Pago.</p>}
      {savedUrl && <div className="rounded-lg border border-[#e6e4ee] bg-[#f8f7fa] p-3 text-sm leading-6 text-[#3b3355]" data-testid="payment-link-message-preview"><p className="mb-1 font-semibold">Vista previa del mensaje</p><p className="whitespace-pre-line">{message}</p></div>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="bg-[#147d58] hover:bg-[#106746]" onClick={shareOnWhatsApp} disabled={!readyToShare || !phoneNumber} data-testid="payment-link-whatsapp"><MessageCircle className="mr-2 size-4"/>WhatsApp</Button>
        <Button type="button" variant="outline" className="border-[#473a6d] text-[#473a6d]" onClick={() => { setMailError(""); setMailSentTo(""); setMailOpen(true); }} disabled={!readyToShare || !validEmail} data-testid="payment-link-email"><Mail className="mr-2 size-4"/>Enviar por correo</Button>
      </div>
      {!phoneNumber && patient.phone && <p className="text-sm text-[#615f73]">El teléfono de esta ficha no tiene un formato válido para WhatsApp.</p>}
      {!patient.phone && <p className="text-sm text-[#615f73]">Esta ficha no tiene un teléfono registrado.</p>}
      {!patient.email && <p className="text-sm text-[#615f73]">Esta ficha no tiene un correo registrado.</p>}
      {patient.email && !validEmail && <p className="text-sm text-[#615f73]">El correo de esta ficha no tiene un formato válido.</p>}
    </section>

    <Dialog open={mailOpen} onOpenChange={open => { if (!open && !mailBusy) setMailOpen(false); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Enviar link de pago</DialogTitle><DialogDescription>Revisa la ficha, el presupuesto, el correo y el enlace antes de enviarlo.</DialogDescription></DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="rounded-lg border border-[#e6e4ee] bg-[#f8f7fa] p-3"><p className="font-semibold">{patient.name}</p><p className="mt-1 text-[#473a6d]">{patient.email}</p>{selectedBudget&&<p className="mt-2 text-sm text-[#473a6d]">Presupuesto: N° {selectedBudget.id} · {selectedBudget.title}</p>}{amountNumber && <p className="mt-2">Monto informado: <strong>{formatPaymentAmount(amountNumber)}</strong></p>}<a href={savedUrl} target="_blank" rel="noopener noreferrer" className="mt-2 block break-all text-[#473a6d] underline">{savedUrl}</a></div>
          <p className="text-xs leading-5 text-[#615f73]">El correo saldrá desde la cuenta de envío conectada a la clínica. El pago no se registra automáticamente.</p>
        </div>
        {mailSentTo && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"><Check className="mr-1 inline size-4"/>Correo enviado a {mailSentTo}.</p>}
        {mailError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">{mailError}</p>}
        <DialogFooter><Button type="button" variant="outline" onClick={() => setMailOpen(false)} disabled={mailBusy}>{mailSentTo ? "Cerrar" : "Cancelar"}</Button>{!mailSentTo && <Button type="button" className="bg-[#473a6d] hover:bg-[#3a2f5a]" onClick={() => void sendEmail()} disabled={mailBusy || !readyToShare}>{mailBusy ? "Enviando…" : "Confirmar y enviar"}</Button>}</DialogFooter>
      </DialogContent>
    </Dialog>
    </> : <section className="surface" data-testid="payment-link-no-patient"><p className="font-semibold">Para enviar el enlace, abre primero una ficha de paciente.</p><p className="mt-1 text-sm leading-6 text-[#615f73]">El envío se habilitará automáticamente para la ficha activa. Aquí puedes configurar la cuenta y guardar el link del profesional.</p></section>}
  </div>;
}
