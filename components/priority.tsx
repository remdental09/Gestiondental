"use client";
import { useCallback, useEffect, useState } from "react";
import { Check, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useAgendaRefresh } from "@/components/use-agenda-refresh";
import { santiagoDateISO } from "@/app/agenda-week";
import { countdownLabel, dayLabel, daysUntil, DEFAULT_REMIND_DAYS, MAX_REMIND_DAYS, priorityState, priorityText, REMIND_CHOICES, type PriorityDraft, type PriorityItem } from "@/lib/priority";

export async function sendPriority(method: "PUT" | "PATCH" | "DELETE", body: { eventId: number; note?: string; remindDays?: number; ready?: boolean }) {
  const response = await fetch("/api/prioridades", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error || "No se pudo guardar la cita prioritaria.");
  window.dispatchEvent(new Event("gd-priorities-changed"));
}

/** Lista de citas prioritarias; se vuelve a leer cuando cambia la agenda (`stamp`) o se marca una. */
export function usePriorities(enabled: boolean, stamp: string) {
  const [items, setItems] = useState<PriorityItem[]>([]);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const tick = useAgendaRefresh();
  const [own, setOwn] = useState(0);
  useEffect(() => {
    const changed = () => setOwn(value => value + 1);
    window.addEventListener("gd-priorities-changed", changed);
    return () => window.removeEventListener("gd-priorities-changed", changed);
  }, []);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void fetch("/api/prioridades", { cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw new Error();
        const data = await response.json() as { items?: PriorityItem[] };
        if (alive) { setItems(data.items ?? []); setLoaded(true); setError(""); }
      })
      .catch(() => { if (alive) setError("No se pudieron leer las citas prioritarias."); });
    return () => { alive = false; };
  }, [enabled, stamp, tick, own]);
  return { items, error, loaded };
}

function RemindDays({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return <div className="space-y-1.5">
    <p className="text-sm font-medium">Avisarme antes de la cita</p>
    <div className="flex flex-wrap items-center gap-2">
      {REMIND_CHOICES.map(days => <button key={days} type="button" aria-pressed={value === days} onClick={() => onChange(days)} className={"min-h-11 rounded-lg border px-3 text-sm font-semibold " + (value === days ? "border-[#594775] bg-[#594775] text-white" : "border-[#e6dcd3] bg-white text-[#594775]")}>{days === 1 ? "1 día" : `${days} días`}</button>)}
      <label className="flex items-center gap-1 text-sm">Otro
        <Input type="number" inputMode="numeric" min={0} max={MAX_REMIND_DAYS} value={value} aria-label="Días antes" className="w-20 bg-white" onChange={event => onChange(Math.max(0, Math.min(MAX_REMIND_DAYS, Math.trunc(Number(event.target.value) || 0))))} />
      </label>
    </div>
  </div>;
}

export type PriorityChoice = { on: boolean; remindDays: number };
export const NO_PRIORITY: PriorityChoice = { on: false, remindDays: DEFAULT_REMIND_DAYS };

/** Opción «Prioritaria» al agendar. Lo que se recordará es el motivo ya escrito. */
export function PriorityField({ value, onChange }: { value: PriorityChoice; onChange: (value: PriorityChoice) => void }) {
  return <div className={"space-y-3 rounded-xl border p-3 " + (value.on ? "border-amber-300 bg-amber-50" : "border-[#e9e0d8]")} data-testid="appt-priority">
    <button type="button" aria-pressed={value.on} onClick={() => onChange({ ...value, on: !value.on })} className="flex min-h-11 w-full items-center gap-2 text-left text-sm font-semibold">
      <Star className={"size-5 shrink-0 " + (value.on ? "fill-amber-400 text-amber-500" : "text-[#8f8da1]")} />
      {value.on ? "Cita prioritaria (VIP)" : "Marcar como prioritaria (VIP)"}
    </button>
    {value.on && <>
      <p className="text-xs text-[#6e6b7b]">Te recordará el motivo de la cita (p. ej. «Corona pieza 1.6»).</p>
      <RemindDays value={value.remindDays} onChange={remindDays => onChange({ ...value, remindDays })} />
    </>}
  </div>;
}

/** «Prioritaria» dentro de «Editar cita»: se puede poner, cambiar o quitar la estrella. */
export function PriorityEditField({ value, onChange }: { value: PriorityDraft; onChange: (value: PriorityDraft) => void }) {
  return <div className={"space-y-3 rounded-xl border p-3 " + (value.on ? "border-amber-300 bg-amber-50" : "border-[#e9e0d8]")} data-testid="edit-priority">
    <button type="button" aria-pressed={value.on} onClick={() => onChange({ ...value, on: !value.on })} className="flex min-h-11 w-full items-center gap-2 text-left text-sm font-semibold">
      <Star className={"size-5 shrink-0 " + (value.on ? "fill-amber-400 text-amber-500" : "text-[#8f8da1]")} />
      {value.on ? "Cita prioritaria (VIP)" : "Marcar como prioritaria (VIP)"}
    </button>
    {value.on && <>
      <label className="block space-y-1.5 text-sm font-medium">Qué hay que asegurar (opcional)
        <Input value={value.note} maxLength={150} placeholder="Corona pieza 1.6" className="bg-white" onChange={event => onChange({ ...value, note: event.target.value })} />
      </label>
      <RemindDays value={value.remindDays} onChange={remindDays => onChange({ ...value, remindDays })} />
    </>}
  </div>;
}

export type PriorityTarget = { eventId: number; title: string; current?: PriorityItem };

/** Estrella de una cita ya agendada: qué asegurar y cuántos días antes. */
export function PriorityDialog({ target, onClose }: { target: PriorityTarget; onClose: () => void }) {
  const [note, setNote] = useState(target.current ? priorityText(target.current) : "");
  const [remindDays, setRemindDays] = useState(target.current?.remindDays ?? DEFAULT_REMIND_DAYS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError("");
    try { await action(); onClose(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar."); setBusy(false); }
  };
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[94dvh] overflow-y-auto">
      <DialogHeader><DialogTitle>★ Cita prioritaria</DialogTitle><DialogDescription>{target.title}</DialogDescription></DialogHeader>
      <label className="block space-y-1.5 text-sm font-medium">Qué hay que asegurar
        <Input value={note} maxLength={150} placeholder="Corona pieza 1.6" onChange={event => setNote(event.target.value)} />
      </label>
      <RemindDays value={remindDays} onChange={setRemindDays} />
      {error && <p role="alert" className="text-sm font-medium text-[#a43542]">{error}</p>}
      <DialogFooter>
        {target.current && <Button variant="outline" className="text-[#a43542]" disabled={busy} onClick={() => void run(() => sendPriority("DELETE", { eventId: target.eventId }))}>Quitar estrella</Button>}
        <Button className="bg-[#594775] hover:bg-[#4b3b62]" disabled={busy} onClick={() => void run(() => sendPriority("PUT", { eventId: target.eventId, note: note.trim(), remindDays }))}>{busy ? "Guardando…" : "Guardar"}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

/**
 * `mode="avisos"`: solo las que ya hay que preparar (desde N días antes), en Inicio y Agenda; sin ninguna no ocupa espacio.
 * `mode="todas"`: la agenda prioritaria completa.
 */
export function PriorityList({ mode, items, error, onEdit, onOpenPatient }: { mode: "avisos" | "todas"; items: PriorityItem[]; error?: string; onEdit?: (item: PriorityItem) => void; onOpenPatient: (id: number) => void }) {
  const [failure, setFailure] = useState("");
  const today = santiagoDateISO(new Date());
  const shown = mode === "avisos" ? items.filter(item => priorityState(item, today) === "avisar") : items;
  const ready = useCallback(async (item: PriorityItem, value: boolean) => {
    setFailure("");
    try { await sendPriority("PATCH", { eventId: item.eventId, ready: value }); }
    catch (cause) { setFailure(cause instanceof Error ? cause.message : "No se pudo guardar."); }
  }, []);
  // Si no se pudieron leer, el recuadro lo dice: sin aviso parecería que no hay nada que preparar.
  if (mode === "avisos" && !shown.length) return error ? <p role="alert" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-950">{error}</p> : null;
  return <section aria-label={mode === "avisos" ? "Prioritarias por preparar" : "Agenda prioritaria"} data-testid={`priority-${mode}`} className={mode === "avisos" ? "mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3" : ""}>
    {mode === "avisos" && <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-amber-950"><Star className="size-4 fill-amber-400 text-amber-500" />Prioritarias por preparar ({shown.length})</h3>}
    {(error || failure) && <p role="alert" className="mb-2 text-sm font-medium text-[#a43542]">{failure || error}</p>}
    {!shown.length && !error && <p className="py-6 text-center text-sm text-[#6e6b7b]">No hay citas prioritarias. Márcalas al agendar o con la estrella de una cita en la semana.</p>}
    <ul className="space-y-2">{shown.map(item => {
      const state = priorityState(item, today);
      const text = priorityText(item);
      return <li key={item.eventId} className="rounded-lg border border-[#efe3c8] bg-white p-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="break-words font-semibold text-[#37353e]">{item.who}</p>
            {text && <p className="break-words text-sm text-[#4b3f5e]">{text}</p>}
            <p className="mt-1 text-xs text-[#6e6b7b]">{dayLabel(item.day)} · {item.time} · <strong className={state === "avisar" ? "text-amber-800" : state === "listo" ? "text-emerald-800" : ""}>{state === "listo" ? "✓ Listo" : countdownLabel(daysUntil(today, item.day))}</strong>{state === "programada" && ` · avisa ${item.remindDays} ${item.remindDays === 1 ? "día" : "días"} antes`}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {onEdit && <Button size="sm" variant={state === "listo" ? "outline" : "default"} className={state === "listo" ? "" : "bg-emerald-700 hover:bg-emerald-800"} onClick={() => void ready(item, state !== "listo")}>{state === "listo" ? "Deshacer" : <><Check className="mr-1 size-3.5" />Ya está listo</>}</Button>}
            {mode === "todas" && onEdit && <Button size="sm" variant="outline" onClick={() => onEdit(item)}>Editar</Button>}
            {item.patientId !== null && <Button size="sm" variant="outline" onClick={() => onOpenPatient(item.patientId!)}>Ficha</Button>}
          </div>
        </div>
      </li>;
    })}</ul>
  </section>;
}
