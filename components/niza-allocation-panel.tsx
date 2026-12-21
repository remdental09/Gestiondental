"use client";
import { useEffect, useState } from "react";
import { formatLiveMinutes } from "@/lib/live-credit";

type Person = { id: string; name: string; email: string; registered: boolean; availableSeconds: number; spentSeconds: number; revision: number; inUse: boolean };
type Data = { pool: { enabled: number; funded_seconds: number; frozen: number; revision: number }; totals: { granted: number; spent: number; overrun: number }; users: Person[]; pending: number; openVoice?: { open: number }; holds: { token: string; owner: string; startedMs: number; canReconcile: boolean }[] };
const endpoint = "/api/desarrollador/niza-asignaciones";
const money = (seconds: number) => "US$ " + (seconds / 60 * 0.05).toLocaleString("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function UserAllocation({ person, max, busy, save }: { person: Person; max: number; busy: boolean; save: (minutes: number) => Promise<void> }) {
  const initial = Math.floor(person.availableSeconds / 60);
  const [value, setValue] = useState(String(initial));
  useEffect(() => setValue(String(initial)), [initial, person.revision]);
  const n = Number(value);
  const valid = value !== "" && Number.isSafeInteger(n) && n >= 0 && n <= max;
  return <article className="rounded-lg border border-[#dbd2ca] bg-white p-4 space-y-2">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0"><h4 className="break-words font-semibold">{person.name}</h4><p className="break-all text-xs text-[#6b6a7c]">{person.email}</p></div>
      <span className="text-xs text-[#6b6a7c]">{person.registered ? "Registrado" : "Registro pendiente"}{person.inUse ? " · Niza en uso o por conciliar" : ""}</span>
    </div>
    <p className="text-sm">Disponible {formatLiveMinutes(person.availableSeconds)} · Usado {formatLiveMinutes(person.spentSeconds)}</p>
    <label className="block text-sm" htmlFor={"minutes-" + person.id}>Minutos disponibles después de guardar</label>
    <input id={"minutes-" + person.id} type="range" min={0} max={Math.max(max, initial)} step={1} value={Math.min(valid ? n : initial, Math.max(max, initial))}
      disabled={busy || person.inUse} onChange={e => setValue(e.target.value)} className="w-full accent-[#594775]"/>
    <div className="flex flex-wrap items-center gap-2">
      <input aria-label={"Minutos para " + person.name} type="number" min={0} max={max} step={1} value={value} disabled={busy || person.inUse}
        onChange={e => setValue(e.target.value)} className="h-10 w-28 rounded-lg border px-2"/>
      <span className="text-sm">min</span>
      <button type="button" disabled={busy || person.inUse || !valid || (n * 60 === person.availableSeconds)} onClick={() => void save(n)}
        className="min-h-10 rounded-lg bg-[#473a6d] px-3 text-sm font-semibold text-white disabled:opacity-50">Guardar</button>
    </div>
  </article>;
}

export function NizaAllocationPanel() {
  const [data, setData] = useState<Data | null>(null);
  const [fund, setFund] = useState("");
  const [fundDirty, setFundDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [pendingUsers, setPendingUsers] = useState(false);
  async function load() {
    const r = await fetch(endpoint, { cache: "no-store", credentials: "same-origin" });
    const v = await r.json() as Data & { error?: string };
    if (!r.ok) throw Error(v.error || "No se pudo cargar el fondo.");
    setData(v);
    setFund(String(Math.max(0, Math.floor((v.pool.funded_seconds - v.totals.spent - v.totals.overrun) / 60))));
    setFundDirty(false);
  }
  useEffect(() => { void load().catch(e => setMessage(e.message)); }, []);
  async function save(payload: Record<string, unknown>) {
    setBusy(true); setMessage("");
    try {
      const r = await fetch(endpoint, { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const v = await r.json() as { error?: string };
      if (!r.ok) throw Error(v.error || "No se pudo guardar.");
      await load(); setMessage("Guardado.");
    } catch (e) { setMessage(e instanceof Error ? e.message : "No se pudo guardar."); }
    finally { setBusy(false); }
  }
  const fundMinutes = Number(fund);
  const fundValid = fund !== "" && Number.isSafeInteger(fundMinutes) && fundMinutes >= 0 && fundMinutes <= 1000000;
  const unassigned = data ? Math.max(0, data.pool.funded_seconds - data.totals.granted - data.totals.overrun) : 0;
  return <section className="space-y-4 rounded-lg border border-[#dbd2ca] bg-white p-4" data-testid="niza-allocation-panel">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h3 className="font-semibold text-[#2b2540]">Distribución de minutos por cuenta</h3>
      <p className="text-xs text-[#6b6a7c]">Fondo manual para Niza. Cada cuenta recibe su propia asignación.</p></div>
      <button type="button" disabled={busy} className="rounded-lg border px-3 py-2 text-sm" onClick={() => {setBusy(true); void load().catch(e => setMessage(e.message)).finally(() => setBusy(false));}}>Actualizar</button>
    </div>
    {message && <p role="status" className="text-sm">{message}</p>}
    {data && <>
      <p className="text-sm font-semibold">{data.pool.enabled ? "Asignaciones personales activas" : "Preparación · sigue vigente el límite anterior"}</p>
      {!data.pool.enabled && <p className="text-sm text-amber-800" data-testid="niza-allocation-inactive">Los minutos que guardes por cuenta no se aplican hasta pulsar «Activar distribución personal». Mientras tanto cada cuenta usa el tope general anterior.</p>}
      {!data.pool.enabled && (data.openVoice?.open ?? 0) > 0 && <p className="text-sm text-amber-800" data-testid="niza-allocation-open-voice">Hay {data.openVoice!.open} sesión(es) de voz abiertas o cerrándose. La activación espera a que terminen; las que quedaron colgadas se liberan solas en máximo una hora.</p>}
      {Boolean(data.pool.frozen) && <p role="alert" className="text-sm text-red-800">Fondo bloqueado por exceso de consumo. Requiere revisión técnica.</p>}
      {Boolean(data.pool.frozen) && <button type="button" disabled={busy || data.pending > 0} className="rounded-lg border px-3 py-2 text-sm"
        onClick={() => { if (window.confirm("¿Ya revisaste el consumo de OpenAI y corregiste el fondo? Se reactivará el uso de Niza.")) void save({ action: "unfreeze", revision: data.pool.revision }); }}>Reactivar tras revisar el consumo</button>}
      <div className="grid gap-2 sm:grid-cols-3 text-sm">
        <div className="rounded-lg bg-[#f4f1f8] p-3">Fondo restante<br/><strong>{formatLiveMinutes(Math.max(0, data.pool.funded_seconds - data.totals.spent - data.totals.overrun))}</strong></div>
        <div className="rounded-lg bg-[#f4f1f8] p-3">Sin asignar<br/><strong>{formatLiveMinutes(unassigned)}</strong></div>
        <div className="rounded-lg bg-[#f4f1f8] p-3">Consumo registrado<br/><strong>{formatLiveMinutes(data.totals.spent + data.totals.overrun)}</strong></div>
      </div>
      {data.totals.overrun > 0 && <p className="text-sm text-amber-800">Exceso registrado {formatLiveMinutes(data.totals.overrun)}. Revisa el fondo y las asignaciones antes de reactivar.</p>}
      <form className="space-y-2" onSubmit={e => {e.preventDefault(); if (fundValid && fundDirty) void save({ action: "pool", minutes: fundMinutes, revision: data.pool.revision });}}>
        <label className="block text-sm font-medium" htmlFor="niza-fund-minutes">Fondo restante para Niza, en minutos</label>
        <div className="flex flex-wrap items-center gap-2"><input id="niza-fund-minutes" type="number" min={0} max={1000000} step={1} value={fund} onChange={e => {setFund(e.target.value); setFundDirty(true);}} className="h-10 w-32 rounded-lg border px-2"/>
        <button disabled={busy || !fundValid || !fundDirty} className="min-h-10 rounded-lg border px-3 text-sm">Guardar fondo</button></div>
        <p className="text-xs text-[#6b6a7c]">{fundValid ? "Equivalente estimado de voz activa " + money(fundMinutes * 60) + ". " : ""}Consulta el saldo en <a className="underline" href="https://platform.openai.com/settings/organization/billing/overview" target="_blank" rel="noreferrer">OpenAI Billing</a> y reserva margen para otros modelos y servicios. La cifra se ingresa manualmente.</p>
      </form>
      {!data.pool.enabled && <button type="button" disabled={busy || data.pool.funded_seconds <= 0 || data.totals.granted <= 0}
        onClick={() => { if (window.confirm("¿Activar las asignaciones personales? Las cuentas sin minutos asignados no podrán iniciar Niza. Cierra las sesiones activas antes de continuar.")) void save({ action: "enable", revision: data.pool.revision }); }}
        className="min-h-10 rounded-lg bg-[#473a6d] px-4 text-sm font-semibold text-white disabled:opacity-50">Activar distribución personal</button>}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={pendingUsers} onChange={e => setPendingUsers(e.target.checked)}/> Mostrar también registros pendientes</label>
      {data.pending > 0 && <p className="text-xs text-amber-800">{data.pending} sesión(es) en uso o pendientes de conciliación. Sus asignaciones se bloquean hasta el cierre.</p>}
      {data.holds.filter(h => h.canReconcile).map(h => <div key={h.token} className="rounded-lg border border-amber-300 p-3 text-sm">
        <p>Sesión pendiente de {h.owner} · {new Date(h.startedMs).toLocaleString("es-CL", { timeZone: "America/Santiago" })}</p>
        <button type="button" disabled={busy} className="mt-2 rounded-lg border px-3 py-2" onClick={() => {
          if (window.confirm("¿Verificaste que la sesión terminó en OpenAI? Se descontará toda la reserva de esta cuenta porque falta la duración confirmada.")) void save({ action: "reconcile", token: h.token, confirmed: true });
        }}>Conciliar manualmente</button>
      </div>)}
      <div className="grid min-w-0 gap-3 lg:grid-cols-2">
        {data.users.filter(p => p.registered || pendingUsers).map(p => <UserAllocation key={p.id} person={p} busy={busy}
          max={Math.min(1000000, Math.floor((unassigned + p.availableSeconds) / 60))}
          save={minutes => save({ action: "assign", owner: p.id, minutes, revision: p.revision })}/>)}
      </div>
      {!data.users.filter(p => p.registered || pendingUsers).length && <p className="text-sm">No hay cuentas para mostrar.</p>}
    </>}
  </section>;
}
