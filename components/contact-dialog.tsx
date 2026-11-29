"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Copy, X } from "lucide-react";
import { PUBLIC_CONTACT_EMAIL } from "@/lib/company";
import { CONTACT_MESSAGE_MAX, CONTACT_MESSAGE_MIN, CONTACT_TOPICS, type ContactTopic } from "@/lib/contact";

/** «Contáctanos»: formulario pequeño. El mensaje queda en la plataforma; no abre ningún programa de correo. */
export function ContactDialog({ email, onClose }: { email: string; onClose: () => void }) {
  const [topic, setTopic] = useState<ContactTopic>("consulta"), [message, setMessage] = useState("");
  const [sending, setSending] = useState(false), [sent, setSent] = useState(false), [error, setError] = useState(""), [copied, setCopied] = useState(false);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const attemptClose = () => { if (!sent && message.trim() && !window.confirm("El mensaje no se ha enviado. ¿Cerrar y descartarlo?")) return; onClose(); };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") attemptClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  useEffect(() => { box.current?.focus(); }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (message.trim().length < CONTACT_MESSAGE_MIN) { setError("Escribe tu mensaje."); return; }
    setSending(true); setError("");
    try {
      const response = await fetch("/api/contacto", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ topic, message }) });
      const data = await response.json().catch(() => ({})) as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) { setError(data.error || "No se pudo enviar. Inténtalo de nuevo."); return; }
      setSent(true);
    } catch { setError("No se pudo conectar. Revisa tu conexión e inténtalo de nuevo."); }
    finally { setSending(false); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(PUBLIC_CONTACT_EMAIL); setCopied(true); } catch { setCopied(false); }
  }

  return <div role="dialog" aria-modal="true" aria-labelledby="contacto-titulo" className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#2a2540]/70 p-4 sm:items-center" data-testid="contact-dialog">
    <form onSubmit={submit} noValidate className="my-6 w-full max-w-md rounded-xl bg-white p-5 text-[#35343f] shadow-xl sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <h2 id="contacto-titulo" className="text-2xl font-semibold">Contáctanos</h2>
        <button type="button" onClick={attemptClose} aria-label="Cerrar" className="rounded-lg p-2 text-[#57566a] hover:bg-[#f1f0f5]"><X className="size-5" /></button>
      </div>
      {sent ? <>
        <p role="status" className="mt-4 flex gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"><Check className="size-5 shrink-0" /><span className="min-w-0">Mensaje enviado. Te responderemos a <strong className="break-words">{email}</strong>.</span></p>
        <button type="button" onClick={onClose} className="mt-4 min-h-11 w-full rounded-lg bg-[#473a6d] px-4 text-sm font-semibold text-white hover:bg-[#3a2f5a]">Listo</button>
      </> : <>
        <p className="mt-1 text-sm text-[#615f73]">Cuéntanos qué necesitas. Te responderemos a <span className="break-words">{email}</span>.</p>
        <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Motivo">
          {(Object.keys(CONTACT_TOPICS) as ContactTopic[]).map(key => <button key={key} type="button" aria-pressed={topic === key} onClick={() => setTopic(key)} className={`min-h-9 rounded-full border px-3 text-sm font-medium ${topic === key ? "border-[#473a6d] bg-[#473a6d] text-white" : "border-[#d2d4df] bg-white text-[#473a6d] hover:bg-[#f1f0f5]"}`}>{CONTACT_TOPICS[key]}</button>)}
        </div>
        <label className="mt-4 block text-sm font-medium">Tu mensaje
          <textarea ref={box} value={message} onChange={e => { setMessage(e.target.value); setError(""); }} rows={5} maxLength={CONTACT_MESSAGE_MAX} className="mt-1 block w-full rounded-lg border border-[#d2d4df] bg-white p-3 text-base font-normal focus-visible:outline-2 focus-visible:outline-[#473a6d]" />
        </label>
        <p className="mt-1 text-xs text-[#615f73]">No incluyas datos de pacientes.</p>
        {error && <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        <button type="submit" disabled={sending} className="mt-4 min-h-11 w-full rounded-lg bg-[#473a6d] px-4 text-sm font-semibold text-white hover:bg-[#3a2f5a] disabled:opacity-60">{sending ? "Enviando…" : "Enviar mensaje"}</button>
      </>}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#eceaf2] pt-3 text-xs text-[#615f73]">
        <p>Para otros asuntos: <span className="select-all break-all font-medium text-[#35343f]">{PUBLIC_CONTACT_EMAIL}</span></p>
        <button type="button" onClick={() => void copy()} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#d2d4df] px-2 font-medium text-[#473a6d] hover:bg-[#f1f0f5]"><Copy className="size-3.5" />{copied ? "Copiado" : "Copiar correo"}</button>
      </div>
    </form>
  </div>;
}
