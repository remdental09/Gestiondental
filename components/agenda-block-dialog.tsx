"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AgendaBlockEditor } from "@/components/agenda-block-editor";
import { AgendaUnlockReason } from "@/components/agenda-unlock-reason";
import { AgendaBlockPeriod } from "@/components/agenda-block-period";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AGENDA_CHANGED } from "@/components/next-controls";
import { agendaBlockLabel, useAgendaBlocks } from "@/components/use-agenda-blocks";
import { blocksOn, checkBlock, toClock, toMinutes, type AgendaBlock } from "@/lib/agenda-box";

export type AgendaBlockSeed = { day: string; time?: string; minutes?: number; box?: string };
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const inputClass = "h-10 w-full rounded-xl border border-[#e8ded5] bg-white px-2";
const googleSyncLabels: Record<string, string> = {
  sincronizado: "Google Calendar sincronizado.",
  sin_conexion: "Google Calendar sin conexión.",
  solo_lectura: "Google Calendar requiere permiso de escritura.",
  conflicto: "Hay un conflicto con Google Calendar. Revisa el bloqueo.",
  error: "Google Calendar no respondió. Se reintentará.",
};
const googleSyncLabel = (status?: string) => googleSyncLabels[status ?? ""] ?? "Google Calendar se actualiza en segundo plano.";
export function AgendaBlockDialog({ seed, onClose }: { seed: AgendaBlockSeed; onClose: () => void }) {
  const [day, setDay] = useState(seed.day);
  const [allDay, setAllDay] = useState(!seed.time);
  const [start, setStart] = useState(seed.time || "09:00");
  const [end, setEnd] = useState(seed.time ? toClock(Math.min(1440, toMinutes(seed.time) + (seed.minutes || 60))) : "18:00");
  const [scope, setScope] = useState(seed.box ? "name:" + seed.box : "");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [repeat, setRepeat] = useState<AgendaBlock["repeat"]>("none");
  const [until, setUntil] = useState(seed.day);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const lock = useRef(false);
  const schedule = JSON.stringify([day, allDay, start, end, scope, repeat, until]);
  const [savedSchedule, setSavedSchedule] = useState(schedule);
  const dirty = busy || schedule !== savedSchedule || Boolean(reason.trim() || note.trim());
  const data = useAgendaBlocks(day, day);
  const professionalId = scope.startsWith("pro:") ? data.professionals.find(p=>p.active&&scope==="pro:"+p.id)?.id : null;
  const boxId = scope === "all" || professionalId != null ? null : data.boxes.find(b => b.enabled && (scope === "id:" + b.id || scope === "name:" + b.name))?.id;
  const checked = checkBlock({ day, start: allDay ? "00:00" : start, end: allDay ? "24:00" : end, repeat, until });
  const active = blocksOn(data.blocks, day);
  const canSave = data.loaded && boxId !== undefined && checked.ok && day >= today();

  const write = async (body: Record<string, unknown>, success: string) => {
    if (lock.current) return false;
    lock.current = true; setBusy(true); setError(""); setMessage("");
    try {
      const res = await fetch("/api/agenda-box", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const value = await res.json().catch(() => null) as { block?: AgendaBlock; ok?: boolean; error?: string; googleSync?: string } | null;
      if (!res.ok || !value || (!value.block && value.ok !== true)) throw new Error(value?.error || "No se pudo verificar la operación.");
      window.dispatchEvent(new Event(AGENDA_CHANGED));
      setMessage(success + " " + googleSyncLabel(value.googleSync));
      return true;
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo realizar la operación. Revisa los bloqueos antes de repetir."); return false; }
    finally { lock.current = false; setBusy(false); }
  };
  const save = async () => {
    if (!canSave || !checked.ok) return;
    const ok = await write({ action: "bloquear", ...checked, boxId, professionalId, reason: reason.trim(), note: note.trim() }, "Bloqueo guardado. Las citas existentes se mantienen.");
    if (ok) {
      setSavedSchedule(schedule);
      setReason(current => current === reason ? "" : current);
      setNote(current => current === note ? "" : current);
    }
  };
  const remove = async (block: AgendaBlock, occurrence: boolean, unlockReason: string) => {
    const question = occurrence ? "¿Liberar solo " + day + " y conservar las demás fechas?" : block.repeat === "none" ? "¿Quitar este bloqueo?" : "¿Quitar toda la serie de bloqueos?";
    if (!occurrence && block.repeat!=="none" && !window.confirm(question)) return;
    await write({ action: "quitarBloqueo", id: block.id, unlockReason, ...(occurrence ? { occurrenceDay: day } : {}) }, occurrence ? "Fecha liberada; se conserva la serie." : "Bloqueo quitado.");
  };
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}><DialogContent data-testid="agenda-block-dialog" data-live-dirty={dirty} className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
    <DialogHeader><DialogTitle>Bloquear o desbloquear agenda</DialogTitle><DialogDescription>Organiza tus horas de trabajo sin cancelar ni mover las citas que ya existen.</DialogDescription></DialogHeader>
    <div className="space-y-3">
      <AgendaBlockPeriod day={day} until={until} repeat={repeat} onChange={(d,u,r)=>{setDay(d);setUntil(u);setRepeat(r);setMessage("");}}/>
      <div className="grid gap-3">
        <label className="space-y-1 text-sm font-medium">Dónde bloquear<select aria-label="Dónde bloquear" value={scope} onChange={e => setScope(e.target.value)} className={inputClass}><option value="">Seleccionar alcance</option><option value="all">Toda la agenda</option><optgroup label="Profesionales">{data.professionals.filter(p=>p.active).map(p=><option key={p.id} value={"pro:"+p.id}>{p.name} (todos sus boxes)</option>)}</optgroup><optgroup label="Boxes">{data.boxes.filter(b => b.enabled).map(b => <option key={b.id} value={scope === "name:" + b.name ? scope : "id:" + b.id}>{b.name}</option>)}</optgroup></select></label>
      </div>
      <label className="flex min-h-10 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={allDay} onChange={e => setAllDay(e.target.checked)} /> Día completo</label>
      {!allDay && <div className="flex flex-wrap gap-2">{[["09:00","13:00","Mañana"],["13:00","18:00","Tarde"]].map(([a,b,label])=><Button key={label} type="button" size="sm" variant="outline" onClick={()=>{setStart(a!);setEnd(b!);}}>{label}</Button>)}</div>}
      {!allDay && <div className="grid grid-cols-2 gap-3"><label className="space-y-1 text-sm font-medium">Desde<Input type="time" value={start} onChange={e => setStart(e.target.value)} /></label><label className="space-y-1 text-sm font-medium">Hasta{end === "24:00" ? <Input type="text" value="24:00" onChange={e => setEnd(e.target.value)} /> : <Input type="time" value={end} onChange={e => setEnd(e.target.value)} />}</label></div>}
      <label className="block space-y-1 text-sm font-medium">Motivo del bloqueo (opcional)<Input value={reason} maxLength={120} placeholder="Ej. Vacaciones, almuerzo, trámite" onChange={e => setReason(e.target.value)} /></label>
      <label className="block space-y-1 text-sm font-medium">Observación (opcional)<Input value={note} maxLength={500} onChange={e => setNote(e.target.value)} /></label>

      {data.error && <div className="space-y-2"><p role="alert" className="text-sm text-red-800">{data.error}</p><Button type="button" variant="outline" size="sm" disabled={busy} onClick={data.retry}>Reintentar lectura</Button></div>}
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      {message && <p role="status" className="text-sm font-medium text-emerald-800">{message}</p>}
      <section className="space-y-2 border-t pt-3" aria-label="Bloqueos del día inicial">
        <h3 className="font-semibold">Bloqueos del día inicial</h3>
        {data.loaded ? active.length ? active.map(b => <article key={b.id} className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900"><p className="font-semibold">{b.start}–{b.end} · {b.reason}</p><p>{agendaBlockLabel(b, data.boxes, data.professionals)}{b.repeat !== "none" ? " · Recurrente" : ""}</p><p className="text-xs">{googleSyncLabel(b.googleSync)}</p>
          {b.day>=today() && <AgendaBlockEditor block={b} disabled={busy} save={data=>write(data,"Bloqueo actualizado.")}/>}
          <AgendaUnlockReason key={day + ":" + b.id} disabled={busy}>{unlockReason =>
            <div className="mt-2 flex flex-wrap gap-2">{b.repeat !== "none" && <Button size="sm" variant="outline" disabled={busy || day < today()} onClick={() => void remove(b, true, unlockReason)}>Liberar solo este día</Button>}<Button size="sm" variant="outline" disabled={busy} onClick={() => void remove(b, false, unlockReason)}>{b.repeat === "none" ? "Desbloquear" : "Quitar toda la serie"}</Button></div>
          }</AgendaUnlockReason></article>) : <p className="text-sm text-muted-foreground">No hay bloqueos para esta fecha.</p> : <p className="text-sm text-muted-foreground">{data.error ? "Lectura no disponible" : "Cargando bloqueos…"}</p>}
      </section>
    </div>
    <DialogFooter><Button variant="outline" disabled={busy} onClick={onClose}>Volver a la agenda</Button><Button type="button" className="bg-[#a43542] hover:bg-[#8c2c38]" disabled={busy || !canSave} onClick={() => void save()}>{busy ? "Guardando…" : "Guardar bloqueo"}</Button></DialogFooter>
  </DialogContent></Dialog>;
}
