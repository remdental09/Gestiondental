"use client";

import { useEffect, useState } from "react";
import type { LiveModelConfig, LiveVoiceModelId } from "@/lib/live-models";

type Health = { model: LiveVoiceModelId; lastOkAt: number | null; lastErrorAt: number | null; lastError: string | null; medianLatencyMs: number | null; starts24h: number; errors24h: number; fallbacks24h: number; month: { sessions: number; seconds: number; activeSeconds: number; standbySeconds: number; amountUsd: number } };
type Recent = { atMs: number; model: string; kind: string; ok: boolean; status: number | null; code: string | null; latencyMs: number | null; detail: string | null };
type State = { config: LiveModelConfig; blockedUntil: number; blockedReason: string | null; updatedAt: string | null; updatedBy: string | null; source: "d1" | "env"; models: Array<{ id: LiveVoiceModelId; label: string }>; health: Health[]; recent: Recent[]; now: number };
type Probe = { model: LiveVoiceModelId; ok: boolean; status: number | null; code: string | null; startedMs: number | null; closed: boolean; billedSeconds: number | null };

const when = (ms: number | null) => ms ? new Date(ms).toLocaleString("es-CL", { timeZone: "America/Santiago", dateStyle: "short", timeStyle: "short" }) : "—";
const minutes = (seconds: number) => (Math.round(seconds / 6) / 10).toLocaleString("es-CL");
const KIND: Record<string, string> = { start: "Inicio", fallback: "Respaldo", rejected: "Rechazo", probe: "Prueba" };
const ROLLOUT: Record<LiveModelConfig["rollout"], string> = { off: "Nadie (todos con el respaldo)", pilot: "Solo pilotos y desarrolladores", percent: "Pilotos + porcentaje de cuentas", all: "Todas las cuentas" };

/** Modelos de voz de Niza: principal, respaldo, despliegue gradual, prueba real y estado. Vale para la próxima sesión, sin publicar. */
export function NizaVoiceModelsPanel() {
  const [state, setState] = useState<State | null>(null);
  const [draft, setDraft] = useState<LiveModelConfig | null>(null);
  const [pilots, setPilots] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [probe, setProbe] = useState<Probe | null>(null);

  async function load() {
    setMessage("");
    try {
      const res = await fetch("/api/desarrollador/niza-voz", { cache: "no-store", credentials: "same-origin" });
      const data = await res.json() as State & { error?: string };
      if (!res.ok) throw Error(data.error || "No se pudo leer el estado.");
      setState(data); setDraft(data.config); setPilots(data.config.pilots.join(", "));
    } catch (e) { setMessage(e instanceof Error ? e.message : "No se pudo leer el estado."); }
  }
  useEffect(() => { void load(); }, []);

  async function save(next: Partial<LiveModelConfig>) {
    if (!draft) return;
    setBusy(true); setMessage("");
    try {
      const res = await fetch("/api/desarrollador/niza-voz", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...draft, pilots, ...next }) });
      const data = await res.json() as { error?: string };
      if (!res.ok) throw Error(data.error || "No se pudo guardar.");
      setMessage("Guardado. Vale desde la próxima conversación con Niza.");
      await load();
    } catch (e) { setMessage(e instanceof Error ? e.message : "No se pudo guardar."); }
    finally { setBusy(false); }
  }

  async function runProbe(model: LiveVoiceModelId) {
    setBusy(true); setProbe(null); setMessage("");
    try {
      const res = await fetch("/api/desarrollador/niza-voz", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model }) });
      const data = await res.json() as Probe & { error?: string };
      if (!res.ok) throw Error(data.error || "No se pudo probar.");
      setProbe(data); await load();
    } catch (e) { setMessage(e instanceof Error ? e.message : "No se pudo probar."); }
    finally { setBusy(false); }
  }

  if (!state || !draft) return <section className="rounded-lg border border-[#dbd2ca] bg-white p-4 text-sm" data-testid="niza-voice-models">
    <h3 className="font-semibold">Modelos de voz de Niza</h3>
    <p className="mt-1 text-[#6b6a7c]">{message || "Cargando…"}</p>
  </section>;

  const label = (id: LiveVoiceModelId) => state.models.find(m => m.id === id)?.label ?? id;
  const blocked = state.blockedUntil > state.now;
  const field = "rounded-md border border-[#dbd2ca] bg-white px-2 py-1.5 text-sm";
  return <section className="space-y-3 rounded-lg border border-[#dbd2ca] bg-white p-4 text-sm" data-testid="niza-voice-models">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h3 className="font-semibold">Modelos de voz de Niza</h3>
        <p className="text-xs text-[#6b6a7c]">Principal {label(draft.primary)} · respaldo {label(draft.fallback)} · {ROLLOUT[draft.rollout]}{draft.rollout === "percent" ? ` (${draft.percent} %)` : ""}. {state.source === "d1" ? `Cambiado ${state.updatedAt ? new Date(state.updatedAt).toLocaleString("es-CL", { timeZone: "America/Santiago" }) : ""} por ${state.updatedBy ?? "—"}.` : "Valores por defecto del Worker."}</p>
      </div>
      <button type="button" disabled={busy} onClick={() => void save({ primaryEnabled: !draft.primaryEnabled })} className={`rounded-lg px-3 py-2 text-sm font-medium ${draft.primaryEnabled ? "border border-red-200 bg-red-50 text-red-900" : "bg-[#2b2540] text-white"}`} data-testid="niza-voice-kill-switch">
        {draft.primaryEnabled ? `Volver a ${label(draft.fallback)} para todos` : `Reactivar ${label(draft.primary)}`}
      </button>
    </div>
    {blocked && <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">{label(draft.primary)} en pausa automática hasta {when(state.blockedUntil)} por {state.blockedReason || "un rechazo"}: las sesiones abren {label(draft.fallback)}. Guardar la configuración la levanta.</p>}

    <div className="grid gap-2 sm:grid-cols-2">
      <label className="flex flex-col gap-1">Modelo principal<select className={field} value={draft.primary} onChange={e => setDraft({ ...draft, primary: e.target.value as LiveVoiceModelId })}>{state.models.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
      <label className="flex flex-col gap-1">Modelo de respaldo<select className={field} value={draft.fallback} onChange={e => setDraft({ ...draft, fallback: e.target.value as LiveVoiceModelId })}>{state.models.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
      <label className="flex flex-col gap-1">Quién usa el principal<select className={field} value={draft.rollout} onChange={e => setDraft({ ...draft, rollout: e.target.value as LiveModelConfig["rollout"] })}>{(Object.keys(ROLLOUT) as LiveModelConfig["rollout"][]).map(r => <option key={r} value={r}>{ROLLOUT[r]}</option>)}</select></label>
      <label className="flex flex-col gap-1">Porcentaje de cuentas ({draft.percent} %)<input type="range" min={0} max={100} step={5} value={draft.percent} disabled={draft.rollout !== "percent"} onChange={e => setDraft({ ...draft, percent: Number(e.target.value) })}/></label>
      <label className="flex flex-col gap-1 sm:col-span-2">Usuarios piloto (correos, separados por coma)<textarea className={field} rows={2} value={pilots} onChange={e => setPilots(e.target.value)} placeholder="colega@ejemplo.cl"/></label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={draft.autoFallback} onChange={e => setDraft({ ...draft, autoFallback: e.target.checked })}/>Respaldo automático si el principal falla</label>
      <label className="flex flex-col gap-1">Rapidez para responder (solo 1.2)<select className={field} value={draft.speechEagerness ?? ""} onChange={e => setDraft({ ...draft, speechEagerness: (e.target.value || null) as LiveModelConfig["speechEagerness"] })}><option value="">Normal (OpenAI)</option><option value="low">Espera más (dictado largo)</option><option value="medium">Media</option><option value="high">Responde antes</option></select></label>
      <label className="flex flex-col gap-1">Pausa tras un rechazo (min)<input type="number" min={1} max={1440} className={field} value={draft.cooldownMinutes} onChange={e => setDraft({ ...draft, cooldownMinutes: Number(e.target.value) })}/></label>
    </div>
    <p className="text-xs text-[#6b6a7c]">En PC con Live 1.2, cada profesional puede autorizar su pestaña para el rescate visual durante una llamada. Solo se envía video si falla un control.</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={busy} onClick={() => void save({})} className="rounded-lg bg-[#2b2540] px-3 py-2 text-sm font-medium text-white">Guardar</button>
      {state.models.map(m => <button key={m.id} type="button" disabled={busy} onClick={() => void runProbe(m.id)} className="rounded-lg border border-[#dbd2ca] px-3 py-2 text-sm" data-testid={`niza-voice-probe-${m.id}`}>Probar conexión {m.label}</button>)}
    </div>
    {message && <p role="status" className="text-xs text-[#473a6d]">{message}</p>}
    {probe && <p role="status" className={`rounded-md px-3 py-2 text-xs ${probe.ok ? "border border-emerald-200 bg-emerald-50 text-emerald-950" : "border border-red-200 bg-red-50 text-red-900"}`} data-testid="niza-voice-probe-result">
      {label(probe.model)}: {probe.ok ? `conectó en ${probe.startedMs} ms${probe.closed ? `, cerrada (${probe.billedSeconds ?? "?"} s facturados)` : ", cierre sin confirmar"}.` : `no conectó (${[probe.status ? `HTTP ${probe.status}` : "", probe.code].filter(Boolean).join(" · ") || "sin respuesta"}).`}
    </p>}

    <div className="grid gap-2 sm:grid-cols-2">
      {state.health.map(h => <div key={h.model} className="rounded-md border border-[#ece6df] p-3 text-xs" data-testid={`niza-voice-health-${h.model}`}>
        <p className="font-semibold text-sm">{label(h.model)}</p>
        <p>Última conexión correcta: {when(h.lastOkAt)}</p>
        <p>Inicio (mediana, últimas 20): {h.medianLatencyMs === null ? "—" : `${h.medianLatencyMs} ms`}</p>
        <p>24 h: {h.starts24h} inicios · {h.errors24h} errores · {h.fallbacks24h} pasos al respaldo</p>
        <p>Último error: {h.lastError ? `${h.lastError} (${when(h.lastErrorAt)})` : "—"}</p>
        <p>Este mes: {h.month.sessions} sesiones · {minutes(h.month.seconds)} min ({minutes(h.month.activeSeconds)} activos, {minutes(h.month.standbySeconds)} en espera) · US${h.month.amountUsd.toFixed(2)} estimado</p>
      </div>)}
    </div>
    <details>
      <summary className="cursor-pointer text-xs font-semibold">Registro técnico ({state.recent.length})</summary>
      <ol className="mt-2 space-y-1 text-xs">{state.recent.map((r, i) => <li key={r.atMs + r.kind + i}>{when(r.atMs)} · {KIND[r.kind] ?? r.kind} · {r.model} · {r.ok ? "bien" : "error"}{r.status ? ` · HTTP ${r.status}` : ""}{r.code ? ` · ${r.code}` : ""}{r.latencyMs !== null ? ` · ${r.latencyMs} ms` : ""}{r.detail ? ` · ${r.detail}` : ""}</li>)}</ol>
    </details>
  </section>;
}
