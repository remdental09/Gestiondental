"use client";
import { useCallback, useEffect, useState } from "react";
import { MailCheck, Trash2 } from "lucide-react";

type Sender = { id: number; email: string; verified: boolean };
const input = "min-h-10 w-full rounded-lg border border-[#d8cec6] bg-white px-3 text-sm focus:border-[#594775] focus:outline-none";
const button = "inline-flex min-h-10 items-center justify-center gap-1 rounded-lg px-3 text-sm font-semibold disabled:opacity-50";

/** Correos desde los que el profesional reenvía a informes@speakdent.cl: el de ingreso siempre, más los que confirme con un código. */
export function InboxSenders() {
  const [primary, setPrimary] = useState("");
  const [senders, setSenders] = useState<Sender[]>([]);
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState<number | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/inbox/remitentes", { cache: "no-store" });
      const data = await response.json() as { primary?: string; senders?: Sender[] };
      if (response.ok) { setPrimary(data.primary ?? ""); setSenders(data.senders ?? []); }
    } catch { /* la lista se vuelve a pedir al reintentar */ }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const post = async (body: object) => {
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/inbox/remitentes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({})) as { ok?: boolean; id?: number; error?: string };
      if (!response.ok) { setError(data.error || "No se pudo completar."); return null; }
      return data;
    } catch { setError("Sin conexión. Intenta otra vez."); return null; }
    finally { setBusy(false); }
  };
  const add = async () => {
    const data = await post({ action: "add", email });
    if (data?.id) { setPending(data.id); setCode(""); setMessage(`Te enviamos un código de 6 dígitos a ${email.trim()}. Vale 15 minutos.`); void load(); }
  };
  const confirm = async () => {
    if (pending === null) return;
    const data = await post({ action: "confirm", id: pending, code });
    if (data?.ok) { setPending(null); setCode(""); setEmail(""); setMessage("Correo confirmado: ya puedes reenviar desde ahí."); void load(); }
  };
  const remove = async (id: number) => {
    setError(""); setMessage("");
    const response = await fetch(`/api/inbox/remitentes?id=${id}`, { method: "DELETE" });
    if (!response.ok) { setError("No se pudo quitar el correo."); return; }
    if (pending === id) { setPending(null); setCode(""); }
    void load();
  };

  return <div className="rounded-xl border border-[#e9e0d8] bg-[#fdfaf8] p-4" data-testid="inbox-senders">
    <h3 className="flex items-center gap-2 text-sm font-semibold text-[#594775]"><MailCheck className="size-4" aria-hidden="true"/>Correos desde los que reenvías</h3>
    <p className="mt-1 text-sm text-[#646072]">Lo que llegue a <strong>informes@speakdent.cl</strong> desde cualquiera de estos correos queda en tu cuenta. Si usas otro correo para recibir los informes, agrégalo y confírmalo con un código.</p>
    <ul className="mt-3 space-y-2">
      {primary && <li className="flex flex-wrap items-center gap-2 text-sm"><span className="font-medium">{primary}</span><span className="rounded-full bg-[#e6f4ea] px-2 py-0.5 text-xs font-semibold text-[#1e6b3a]">Correo de ingreso</span></li>}
      {senders.map(sender => <li key={sender.id} className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{sender.email}</span>
        {sender.verified ? <span className="rounded-full bg-[#e6f4ea] px-2 py-0.5 text-xs font-semibold text-[#1e6b3a]">Confirmado</span>
          : <><span className="rounded-full bg-[#fdf1d8] px-2 py-0.5 text-xs font-semibold text-[#8a5a00]">Sin confirmar</span>{pending !== sender.id && <button type="button" className="text-xs font-semibold text-[#594775] underline" onClick={() => { setPending(sender.id); setCode(""); setError(""); setMessage(""); }}>Ingresar código</button>}</>}
        <button type="button" aria-label={`Quitar ${sender.email}`} className="ml-auto rounded-md p-2 text-[#a43542] hover:bg-[#fbeaec]" onClick={() => void remove(sender.id)}><Trash2 className="size-4" aria-hidden="true"/></button>
      </li>)}
    </ul>
    {pending !== null ? <div className="mt-3 flex flex-wrap items-end gap-2">
      <label className="grow text-sm font-medium">Código recibido<input className={input} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, ""))} placeholder="6 dígitos"/></label>
      <button type="button" className={`${button} bg-[#594775] text-white`} disabled={busy || code.length !== 6} onClick={() => void confirm()}>Confirmar</button>
    </div> : senders.length < 5 && <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); void add(); }}>
      <label className="grow text-sm font-medium">Agregar otro correo<input className={input} type="email" inputMode="email" autoComplete="off" value={email} onChange={event => setEmail(event.target.value)} placeholder="otro@correo.cl"/></label>
      <button type="submit" className={`${button} bg-[#594775] text-white`} disabled={busy || !email.includes("@")}>Enviar código</button>
    </form>}
    {message && <p role="status" className="mt-2 text-sm font-medium text-[#1e6b3a]">{message}</p>}
    {error && <p role="alert" className="mt-2 text-sm font-medium text-[#a43542]">{error}</p>}
  </div>;
}
