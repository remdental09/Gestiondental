"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarCheck, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

type Choice = { account: string; id: string; summary: string; isPrimary: boolean; enabled: boolean };
type Account = { id: string; email: string; connectedAt: string; lastSyncAt: string | null; lastResult: string | null; ok: boolean; canWrite?: boolean };
const when = (iso: string | null) => iso ? new Intl.DateTimeFormat("es-CL", { dateStyle: "short", timeStyle: "short", timeZone: "America/Santiago" }).format(new Date(iso)) : "aún no";

/** Google Calendar de cualquier cuenta de Gmail: un botón, se elige la cuenta y se acepta. Lee tus citas y escribe en él las que agendas en la app. */
export function CalendarSources({ onChanged }: { onChanged: () => void }) {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [busy, setBusy] = useState(""), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const changed = useRef(onChanged);
  changed.current = onChanged;

  useEffect(() => {
    let savedOutcome: string | null = null;
    try {
      savedOutcome = window.sessionStorage.getItem("speakdent-calendar-notifications-result");
      window.sessionStorage.removeItem("speakdent-calendar-notifications-result");
    } catch { /* almacenamiento no disponible */ }
    const outcome = savedOutcome ?? new URLSearchParams(window.location.search).get("drive");
    if (outcome === "calendar-connected") { setNotice("Calendario conectado. La agenda muestra las citas que tenga esta semana y la próxima."); changed.current(); }
    if (outcome === "calendar-write-missing") { setError("El calendario quedó conectado, pero solo para ver: Google no dio permiso para editar. Toca «reconecta» y deja marcada la casilla de crear y editar eventos."); changed.current(); }
    if (outcome === "calendar-scope-missing") setError("Google no dio permiso para ver el calendario. Vuelve a conectar y deja marcada la casilla del calendario.");
    if (outcome === "denied") setError("No se autorizó el calendario.");
    if (outcome === "calendar-notifications-disabled") setNotice("Google dejó de enviar avisos por eventos nuevos en el calendario seleccionado.");
    if (outcome === "calendar-notifications-already-off") setNotice("El calendario seleccionado ya tenía desactivados los avisos de eventos nuevos.");
    if (outcome === "calendar-notifications-denied") setError("Se canceló la autorización. No se cambió ningún ajuste.");
    if (outcome === "calendar-notifications-scope-missing") setError("Google no autorizó el cambio de ajustes del calendario.");
    if (outcome === "calendar-notifications-account-mismatch") setError("La cuenta autorizada no coincide con el calendario elegido. No se cambió ningún ajuste.");
    if (outcome === "calendar-notifications-error") setError("Google no confirmó el cambio de avisos. Revisa los ajustes del calendario antes de reintentar.");
    fetch("/api/calendar", { cache: "no-store" }).then(r => r.ok ? r.json() as Promise<{ accounts: Account[]; calendars?: Choice[]; agendaSynced?: number }> : null).then(r => { setAccounts(r?.accounts ?? []); setChoices(r?.calendars ?? []); if (r?.agendaSynced) changed.current(); }).catch(() => setAccounts([]));
  }, []);

  const call = async (body: Record<string, unknown>, kind: string) => {
    setBusy(kind); setError(""); setNotice("");
    try {
      const response = await fetch("/api/calendar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({})) as { accounts?: Account[]; calendars?: Choice[]; error?: string };
      if (!response.ok) throw new Error(data.error || "No se pudo completar la acción.");
      if (data.accounts) setAccounts(data.accounts);
      if (data.calendars) setChoices(data.calendars);
      changed.current();
      return true;
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo completar la acción."); return false; }
    finally { setBusy(""); }
  };

  return <section className="mt-6 rounded-xl border border-[#efe9e3] bg-white p-4" aria-label="Google Calendar conectado" data-testid="calendar-sources">
    <p className="-mx-4 -mt-4 mb-4 bg-[#0f766e] px-4 py-2 text-sm font-bold uppercase tracking-wide text-white" data-testid="audience-agenda">Agenda de la clínica · calendario que lee la app</p>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h4 className="font-semibold">Google Calendar</h4>
        <p className="text-xs text-[#6e6b7b]">Conecta el calendario donde agendas a tus pacientes; puede ser una cuenta de Gmail distinta a la que usas para entrar a la app. Esta cuenta es la única fuente de la agenda: el calendario de la técnico no se agrega aquí. La app lee tus citas (se actualiza cada hora) y escribe allí los controles que agendas en la ficha.</p></div>
      <div className="flex gap-2">
        {!!accounts?.length && <Button type="button" variant="outline" size="sm" disabled={!!busy} onClick={async () => { if (await call({ action: "sync" }, "sync")) setNotice("Agenda actualizada."); }}>
          {busy === "sync" ? <Loader2 className="mr-1 size-4 animate-spin" /> : <RefreshCw className="mr-1 size-4" />}Actualizar</Button>}
        <a href="/api/drive/connect?calendar=1" className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#594775] px-4 text-sm font-semibold text-white hover:bg-[#6f558b]" data-testid="calendar-connect">
          <CalendarCheck className="size-4" />{accounts?.length ? "Conectar otra cuenta" : "Conectar con Google"}</a>
      </div>
    </div>
    {accounts && accounts.length > 0 && <ul className="mt-3 space-y-2">{accounts.map(account => <li key={account.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#f5ede6] px-3 py-2 text-sm">
      <div><p className="font-medium">{account.email}</p>
        <p className={`text-xs ${account.ok || !account.lastSyncAt ? "text-emerald-800" : "text-rose-800"}`}>Actualizado: {when(account.lastSyncAt)}{account.lastResult ? ` · ${account.lastResult}` : ""}</p>
        {account.canWrite === false && <p className="text-xs text-amber-800">Solo lectura: <a className="underline" href="/api/drive/connect?calendar=1">reconecta</a> para que las citas de la app se escriban en Google Calendar.</p>}</div>
      {account.canWrite && <form method="post" action="/api/calendar-notifications/connect" className="w-full border-t border-[#f5ede6] pt-2" onSubmit={event => {
        if (!window.confirm("Se quitarán los avisos por correo de eventos nuevos de todo el calendario principal de " + account.email + ". ¿Continuar?")) event.preventDefault();
      }}>
        <input type="hidden" name="account" value={account.id} />
        <p className="mb-2 text-xs text-[#6e6b7b]">Google envía avisos cuando se agregan eventos al calendario principal. Desactivarlos se aplica a todos los eventos de ese calendario. Las confirmaciones de pacientes siguen por el correo comercial.</p>
        <Button type="submit" variant="outline" size="sm" disabled={!!busy}>Quitar avisos de eventos nuevos</Button>
      </form>}
      {choices.some(choice => choice.account === account.id) && <div className="w-full border-t border-[#f5ede6] pt-2" data-testid="calendar-choices"><p className="text-xs font-semibold text-[#4b3f5e]">Calendarios que entran a la agenda de la clínica</p><p className="mb-1 text-xs text-[#6e6b7b]">Marca solo los de la clínica. Los demás (familia, el calendario de la técnico u otros compartidos) no se muestran aquí.</p>{choices.filter(choice => choice.account === account.id).map(choice => <label key={choice.id} className="flex items-center gap-2 py-0.5 text-sm"><input type="checkbox" className="size-4" checked={choice.enabled} disabled={!!busy} onChange={event => void call({ action: "setCalendar", id: account.id, calendarId: choice.id, enabled: event.target.checked }, "choice")}/><span>{choice.summary || choice.id}{choice.isPrimary ? " (principal)" : ""}</span></label>)}</div>}
      <Button type="button" variant="ghost" size="sm" disabled={!!busy} aria-label={`Desconectar ${account.email}`} onClick={async () => { if (window.confirm(`¿Desconectar el calendario de ${account.email}? Sus citas dejarán de verse en la agenda.`) && await call({ action: "remove", id: account.id }, "remove")) setNotice("Calendario desconectado."); }}><Trash2 className="size-4 text-rose-700" /></Button>
    </li>)}</ul>}
    {error && <p role="alert" className="mt-2 rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-900">{error}</p>}
    {notice && <p role="status" className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-xs text-emerald-900">{notice}</p>}
  </section>;
}
