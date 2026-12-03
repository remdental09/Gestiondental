"use client";
import { useEffect, useState } from "react";
import { Check, Copy, Inbox, Reply, RotateCcw } from "lucide-react";
import { CONTACT_REPLY_MAX, CONTACT_TOPICS, type ContactMessage } from "@/lib/contact";
import { PUBLIC_CONTACT_EMAIL } from "@/lib/company";

const dateTime = new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

/** Mensajes de «Contáctanos», en el panel del desarrollador. */
export function ContactInbox({ refresh = 0 }: { refresh?: number }) {
  const [messages, setMessages] = useState<ContactMessage[] | null>(null);
  const [error, setError] = useState(""), [busy, setBusy] = useState(0), [copied, setCopied] = useState(0), [showDone, setShowDone] = useState(false);

  async function load() {
    try {
      const response = await fetch("/api/desarrollador/mensajes", { cache: "no-store" });
      const data = await response.json().catch(() => ({})) as { messages?: ContactMessage[]; error?: string };
      if (!response.ok || !data.messages) throw new Error(data.error || "No se pudo leer los mensajes.");
      setMessages(data.messages); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo leer los mensajes."); }
  }
  // «refresh» cambia al pulsar «Actualizar» en el panel: también trae los mensajes nuevos.
  useEffect(() => { void load(); }, [refresh]);

  async function mark(id: number, resolved: boolean) {
    setBusy(id); setError("");
    try {
      const response = await fetch("/api/desarrollador/mensajes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, resolved }) });
      if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error || "No se pudo guardar.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo guardar."); }
    finally { setBusy(0); }
  }

  const [replying, setReplying] = useState(0), [draft, setDraft] = useState(""), [sent, setSent] = useState("");

  async function send(id: number, email: string) {
    setBusy(id); setError(""); setSent("");
    try {
      const response = await fetch("/api/desarrollador/mensajes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, reply: draft }) });
      if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error || "No se pudo enviar.");
      setReplying(0); setDraft(""); setSent(`Respuesta enviada a ${email} desde ${PUBLIC_CONTACT_EMAIL}.`);
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo enviar."); }
    finally { setBusy(0); }
  }

  const pending = messages?.filter(m => !m.resolvedAt) ?? [], done = messages?.filter(m => m.resolvedAt) ?? [];
  const shown = showDone ? [...pending, ...done] : pending;
  return <section aria-labelledby="mensajes-titulo" className="rounded-xl border border-[#dddbe6] bg-white" data-testid="bandeja-contacto">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#dddbe6] p-4">
      <h2 id="mensajes-titulo" className="flex flex-wrap items-center gap-2 text-lg font-semibold"><Inbox className="size-5 text-[#473a6d]" />Mensajes de «Contáctanos»{pending.length > 0 && <span className="whitespace-nowrap rounded-full bg-[#c95f35] px-2 py-0.5 text-xs font-bold text-white">{pending.length} sin responder</span>}</h2>
      {done.length > 0 && <button type="button" onClick={() => setShowDone(v => !v)} className="min-h-9 rounded-lg border border-[#dddbe6] px-3 text-sm font-medium text-[#473a6d] hover:bg-[#f7f6fa]">{showDone ? "Ocultar respondidos" : `Ver respondidos (${done.length})`}</button>}
    </div>
    {error && <p role="alert" className="m-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {sent && <p role="status" className="m-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{sent}</p>}
    {!messages && !error && <p role="status" className="p-4 text-sm text-[#6f6d80]">Cargando mensajes…</p>}
    {messages && shown.length === 0 && <p className="p-4 text-sm text-[#6f6d80]">No hay mensajes sin responder.</p>}
    <ul className="divide-y divide-[#eceaf2]">
      {shown.map(m => <li key={m.id} className={`space-y-2 p-4 ${m.resolvedAt ? "opacity-70" : ""}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="font-semibold">{m.name} <span className="ml-1 rounded-full bg-[#efedf7] px-2 py-0.5 text-xs font-medium text-[#473a6d]">{CONTACT_TOPICS[m.topic] ?? m.topic}</span></p>
          <p className="text-xs text-[#6f6d80]">{dateTime.format(new Date(m.createdAt))} · {m.source === "app" ? "desde la aplicación" : "desde la web, sin sesión"}</p>
        </div>
        <p className="whitespace-pre-wrap break-words text-sm">{m.message}</p>
        {replying === m.id && <form className="space-y-2" onSubmit={event => { event.preventDefault(); void send(m.id, m.email); }}>
          <label htmlFor={`respuesta-${m.id}`} className="block text-xs font-semibold text-[#473a6d]">Respuesta para {m.email}, desde {PUBLIC_CONTACT_EMAIL}</label>
          <textarea id={`respuesta-${m.id}`} value={draft} onChange={event => setDraft(event.target.value)} maxLength={CONTACT_REPLY_MAX} rows={5} autoFocus className="w-full rounded-lg border border-[#d2d4df] p-3 text-base"/>
          <div className="flex gap-2">
            <button type="submit" disabled={busy === m.id || !draft.trim()} className="min-h-11 rounded-lg bg-[#473a6d] px-4 text-sm font-semibold text-white disabled:opacity-60">{busy === m.id ? "Enviando…" : "Enviar respuesta"}</button>
            <button type="button" disabled={busy === m.id} onClick={() => setReplying(0)} className="min-h-11 rounded-lg border border-[#dddbe6] px-4 text-sm font-medium text-[#57566a]">Cancelar</button>
          </div>
        </form>}
        <div className="flex flex-wrap items-center gap-2">
          {replying !== m.id && <button type="button" disabled={busy !== 0} onClick={() => { setReplying(m.id); setDraft(""); setError(""); setSent(""); }} className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-[#473a6d] px-3 text-xs font-semibold text-white disabled:opacity-60"><Reply className="size-3.5" />Responder</button>}
          <span className="select-all break-all text-sm text-[#473a6d]">{m.email}</span>
          <button type="button" onClick={() => void navigator.clipboard.writeText(m.email).then(() => setCopied(m.id)).catch(() => undefined)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#dddbe6] px-2 text-xs font-medium text-[#473a6d] hover:bg-[#f7f6fa]"><Copy className="size-3.5" />{copied === m.id ? "Copiado" : "Copiar correo"}</button>
          <button type="button" disabled={busy === m.id} onClick={() => void mark(m.id, !m.resolvedAt)} className="ml-auto inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#dddbe6] px-3 text-xs font-semibold text-[#473a6d] hover:bg-[#f7f6fa] disabled:opacity-60">{m.resolvedAt ? <><RotateCcw className="size-3.5" />Volver a pendiente</> : <><Check className="size-3.5" />Marcar respondido</>}</button>
        </div>
      </li>)}
    </ul>
  </section>;
}
