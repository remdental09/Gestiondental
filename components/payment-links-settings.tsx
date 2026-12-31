"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Copy, Link2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { normalizePaymentProviderUrl, paymentProviderLabel, type PaymentProvider } from "@/lib/payment-link";

/** Links de cobro del profesional (Mercado Pago y Transbank): se leen y guardan en su cuenta. Lo usan «Pagos» y «Mi perfil». */
export function usePaymentLinks() {
  const [paymentUrls, setPaymentUrls] = useState<Record<PaymentProvider, string>>({ mercadopago: "", transbank: "" });
  const [savedUrls, setSavedUrls] = useState<Record<PaymentProvider, string>>({ mercadopago: "", transbank: "" });
  const [selectedProvider, setSelectedProvider] = useState<PaymentProvider>("mercadopago");
  const [loadingLink, setLoadingLink] = useState(true);
  const [savingProvider, setSavingProvider] = useState<PaymentProvider | null>(null);
  const [linkError, setLinkError] = useState("");
  const [linkStatus, setLinkStatus] = useState("");
  const [copiedProvider, setCopiedProvider] = useState<PaymentProvider | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/payment-link", { cache: "no-store" })
      .then(async response => {
        const data = await response.json().catch(() => ({})) as { paymentUrl?: string; mercadoPagoUrl?: string; transbankUrl?: string; error?: string };
        if (!response.ok) throw new Error(data.error || "No se pudieron leer tus links de pago.");
        if (!cancelled) {
          const urls = {
            mercadopago: data.mercadoPagoUrl ?? data.paymentUrl ?? "",
            transbank: data.transbankUrl ?? "",
          };
          setPaymentUrls(urls);
          setSavedUrls(urls);
          if (!urls.mercadopago && urls.transbank) setSelectedProvider("transbank");
        }
      })
      .catch(error => { if (!cancelled) setLinkError(error instanceof Error ? error.message : "No se pudo leer tu link de pago."); })
      .finally(() => { if (!cancelled) setLoadingLink(false); });
    return () => { cancelled = true; };
  }, []);

  const saveLink = async (provider: PaymentProvider) => {
    setLinkError("");
    setLinkStatus("");
    const name = paymentProviderLabel(provider);
    const input = paymentUrls[provider].trim();
    const normalized = input ? normalizePaymentProviderUrl(input, provider) : "";
    if (input && !normalized) {
      setLinkError("Pega un enlace HTTPS oficial de " + name + ".");
      return;
    }
    setSavingProvider(provider);
    try {
      const response = await fetch("/api/payment-link", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, paymentUrl: normalized || "" }),
      });
      const data = await response.json().catch(() => ({})) as { paymentUrl?: string; mercadoPagoUrl?: string; transbankUrl?: string; error?: string };
      if (!response.ok) throw new Error(data.error || "No se pudo guardar el link de " + name + ".");
      const savedUrlForProvider = provider === "transbank"
        ? data.transbankUrl ?? data.paymentUrl ?? ""
        : data.mercadoPagoUrl ?? data.paymentUrl ?? "";
      setPaymentUrls(previous => ({ ...previous, [provider]: savedUrlForProvider }));
      setSavedUrls(previous => ({ ...previous, [provider]: savedUrlForProvider }));
      setLinkStatus(savedUrlForProvider ? "Link de " + name + " guardado en tu cuenta." : "Link de " + name + " quitado de tu cuenta.");
    } catch (error) {
      setLinkError(error instanceof Error ? error.message : "No se pudo guardar el link de " + name + ".");
    } finally {
      setSavingProvider(null);
    }
  };

  const copyLink = async (provider: PaymentProvider) => {
    const url = savedUrls[provider];
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedProvider(provider);
      window.setTimeout(() => setCopiedProvider(current => current === provider ? null : current), 1800);
    } catch {
      setLinkError("No pude copiar el link. Selecciónalo y cópialo manualmente.");
    }
  };

  return { paymentUrls, setPaymentUrls, savedUrls, selectedProvider, setSelectedProvider, loadingLink, savingProvider, linkError, setLinkError, linkStatus, setLinkStatus, copiedProvider, saveLink, copyLink };
}

export type PaymentLinks = ReturnType<typeof usePaymentLinks>;

export function PaymentLinksSettings({ links, className = "surface space-y-4" }: { links: PaymentLinks; className?: string }) {
  const { paymentUrls, setPaymentUrls, savedUrls, loadingLink, savingProvider, linkError, setLinkError, linkStatus, setLinkStatus, copiedProvider, saveLink, copyLink } = links;
  const paymentProviders: { id: PaymentProvider; name: string; placeholder: string; description: string }[] = [
    { id: "mercadopago", name: "Mercado Pago", placeholder: "https://link.mercadopago.cl/tu-negocio", description: "Pega el enlace que creaste en Mercado Pago. Cada profesional guarda el suyo en su cuenta." },
    { id: "transbank", name: "Transbank · Webpay.cl", placeholder: "https://www.webpay.cl/tu-link", description: "Pega la URL que copiaste del Portal de Clientes de Transbank. El monto se configura allá como fijo o variable." },
  ];

  return <section className={className} data-live-record="enlaces_pago" data-testid="payment-links-settings">
      <div className="flex items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#efe9e3] text-[#594775]"><Link2 className="size-5"/></span>
        <div><h3 className="text-lg font-semibold">Links de pago del profesional</h3><p className="mt-1 text-sm leading-6 text-[#646072]">Guarda tus enlaces de Mercado Pago y Transbank. Al compartir un cobro eliges cuál usar; cada profesional conserva sus propios links.</p></div>
      </div>
      <div className="space-y-3">
        {paymentProviders.map(provider => {
          const value = paymentUrls[provider.id];
          const saved = savedUrls[provider.id];
          const changed = value.trim() !== saved;
          const normalized = normalizePaymentProviderUrl(value, provider.id);
          const busy = savingProvider === provider.id;
          return <div key={provider.id} className="rounded-xl border border-[#e9e0d8] bg-[#fbf8f6] p-4">
            <h4 className="font-semibold">{provider.name}</h4>
            <p className="mt-1 text-sm leading-6 text-[#646072]">{provider.description}</p>
            {provider.id === "transbank" && <p className="mt-1 text-xs leading-5 text-[#646072]">SpeakDent no cambia el monto configurado en Webpay.cl. Si el enlace tiene monto fijo, usa el enlace correspondiente al cobro.</p>}
            <label className="mt-3 block space-y-1.5 text-sm font-medium" htmlFor={provider.id === "transbank" ? "professional-transbank-link" : "professional-payment-link"}>Link de pago
              <Input id={provider.id === "transbank" ? "professional-transbank-link" : "professional-payment-link"} type="url" inputMode="url" autoComplete="url" maxLength={2048} value={value} onChange={event => { setPaymentUrls(previous => ({ ...previous, [provider.id]: event.target.value })); setLinkError(""); setLinkStatus(""); }} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void saveLink(provider.id); } }} placeholder={provider.placeholder} data-testid={provider.id === "transbank" ? "transbank-payment-link-input" : "payment-link-input"}/>
            </label>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button type="button" className="bg-[#594775] hover:bg-[#4b3b62]" onClick={() => void saveLink(provider.id)} disabled={loadingLink || busy || Boolean(value.trim() && !normalized)} data-testid={provider.id === "transbank" ? "payment-link-save-transbank" : "payment-link-save"}><Save className="mr-2 size-4"/>{busy ? "Guardando…" : saved && !value.trim() ? "Quitar link" : "Guardar link"}</Button>
              {saved && <>
                <Button type="button" variant="outline" onClick={() => void copyLink(provider.id)}><Copy className="mr-2 size-4"/>{copiedProvider === provider.id ? "Copiado" : "Copiar link"}</Button>
                <a href={saved} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-md px-3 text-sm font-medium text-[#594775] underline underline-offset-4"><ExternalLink className="size-4"/>Abrir {provider.name}</a>
              </>}
            </div>
            {changed && <p className="mt-2 text-sm text-amber-900">Guarda los cambios de {provider.name} antes de compartir.</p>}
          </div>;
        })}
      </div>
      {loadingLink && <p role="status" className="text-sm text-[#646072]">Cargando tus links…</p>}
      {linkStatus && <p role="status" className="text-sm font-medium text-emerald-800">{linkStatus}</p>}
      {linkError && <p role="alert" className="text-sm font-medium text-rose-800">{linkError}</p>}
    </section>
}
