"use client";
import { useCallback, useEffect, useState } from "react";
import { Check, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useAgendaRefresh } from "@/components/use-agenda-refresh";
import { santiagoDateISO } from "@/app/agenda-week";
import { countdownLabel, dayLabel, daysUntil, DEFAULT_REMIND_DAYS, MAX_REMIND_DAYS, MAX_REPEAT_DAYS, MAX_REPEAT_HOURS, noticeText, priorityState, priorityText, REMIND_CHOICES, REPEAT_CHOICES, type PriorityDraft, type PriorityItem } from "@/lib/priority";

export async function sendPriority(method: "PUT" | "PATCH" | "DELETE", body: { eventId: number; note?: string; remindDays?: number; repeatEvery?: number; ready?: boolean }) {
  const response = await fetch("/api/prioridades", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error || "No se pudo guardar la cita prioritaria.");
  const { calendar } = await response.json().catch(() => ({})) as { calendar?: string };
  window.dispatchEvent(new Event("gd-priorities-changed"));
  if (method === "PUT" && (calendar === "error" || calendar === "solo-lectura")) window.alert(calendar === "error"
    ? "La cita quedó prioritaria, pero no se pudo poner la notificación en Google Calendar. En unos minutos, entra a «★ Prioritarias», toca «Editar» y «Guardar»."
    : "La cita quedó prioritaria, pero tu Google Calendar está en solo lectura: sin notificación en el celular. En Agenda → Google Calendar, toca «reconecta».");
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

const REPEAT_LABELS = ["Una vez", "Cada día", "Cada 2 días"];

/** Primer día en que todavía puede salir el correo: pasado el mediodía, el de mañana. */
function firstMailDay(now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "America/Santiago" }).format(now)) % 24;
  return santiagoDateISO(new Date(now.getTime() + (hour >= 12 ? 86_400_000 : 0)));
}

function RemindDays({ value, repeatEvery, day, onChange }: { value: number; repeatEvery: number; day?: string; onChange: (value: { remindDays: number; repeatEvery: number }) => void }) {
  const setDays = (remindDays: number) => onChange({ remindDays, repeatEvery });
  // La unidad elegida se recuerda aunque aún no haya número escrito.
  const [chosenUnit, setUnit] = useState<"dias" | "horas">("dias");
  const unit = repeatEvery < 0 ? "horas" : repeatEvery > 0 ? "dias" : chosenUnit;
  const setEvery = (count: number, next: "dias" | "horas") => {
    setUnit(next);
    const clean = Math.max(0, Math.min(next === "horas" ? MAX_REPEAT_HOURS : MAX_REPEAT_DAYS, Math.trunc(count || 0)));
    onChange({ remindDays: value, repeatEvery: next === "horas" && clean ? -clean : clean });
  };
  return <div className="space-y-2">
    <p className="text-sm font-medium">Empezar a avisarme, antes de la cita</p>
    <div className="grid grid-cols-4 gap-1 rounded-2xl border border-[#efe7df] bg-white p-1">
      {REMIND_CHOICES.map(days => <button key={days} type="button" aria-pressed={value === days} onClick={() => setDays(days)} className={"min-h-11 rounded-xl text-sm font-semibold " + (value === days ? "bg-[#594775] text-white" : "text-[#594775] hover:bg-[#f6f1ec]")}>{days === 1 ? "1 día" : `${days} días`}</button>)}
    </div>
    <label className="flex items-center justify-end gap-2 text-xs text-[#6e6b7b]">Otro plazo
      <Input type="number" inputMode="numeric" min={0} max={MAX_REMIND_DAYS} value={value} aria-label="Días antes" className="h-9 w-16 bg-white text-center" onChange={event => setDays(Math.max(0, Math.min(MAX_REMIND_DAYS, Math.trunc(Number(event.target.value) || 0))))} />
      días
    </label>
    <p className="text-sm font-medium">Repetir el aviso</p>
    <div className="grid grid-cols-3 gap-1 rounded-2xl border border-[#efe7df] bg-white p-1" data-testid="priority-repeat">
      {REPEAT_CHOICES.map(every => <button key={every} type="button" aria-pressed={repeatEvery === every} onClick={() => onChange({ remindDays: value, repeatEvery: every })} className={"min-h-11 rounded-xl text-sm font-semibold " + (repeatEvery === every ? "bg-[#594775] text-white" : "text-[#594775] hover:bg-[#f6f1ec]")}>{REPEAT_LABELS[every]}</button>)}
    </div>
    <div className="flex items-center justify-end gap-2 text-xs text-[#6e6b7b]">Otro: cada
      <Input type="number" inputMode="numeric" min={1} max={unit === "horas" ? MAX_REPEAT_HOURS : MAX_REPEAT_DAYS} value={repeatEvery ? Math.abs(repeatEvery) : ""} aria-label="Repetir cada" className="h-9 w-16 bg-white text-center" onChange={event => setEvery(Number(event.target.value), unit)} />
      <select aria-label="Horas o días" value={unit} onChange={event => setEvery(Math.abs(repeatEvery), event.target.value as "dias" | "horas")} className="h-9 rounded-lg border border-[#ded6cf] bg-white px-2 text-sm">
        <option value="dias">días</option>
        <option value="horas">horas</option>
      </select>
    </div>
    {day && /^\d{4}-\d{2}-\d{2}$/.test(day) && <p role="status" className="text-sm text-[#594775]" data-testid="priority-when">{noticeText(day, value, repeatEvery, firstMailDay())}</p>}
  </div>;
}

const HowItWarns = () => <p className="text-xs leading-5 text-[#6e6b7b]">Te avisamos con una notificación de Google Calendar (hasta 28 días antes) y un correo en la mañana, si los tienes conectados. Si eliges horas, el correo sale con ese ritmo. En Google caben 4 notificaciones antes de la cita; el correo las sigue todas.</p>;

/** Fila con interruptor para «prioritaria»; al encenderlo se abren sus opciones. */
function PrioritySwitch({ on, onToggle, testId, children }: { on: boolean; onToggle: () => void; testId: string; children: React.ReactNode }) {
  return <div className={"rounded-2xl border transition-colors " + (on ? "border-amber-200 bg-amber-50/70" : "border-[#efe7df] bg-white")} data-testid={testId}>
    <button type="button" aria-pressed={on} onClick={onToggle} className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-3 text-left text-sm font-semibold">
      <span className={"grid size-9 shrink-0 place-items-center rounded-full " + (on ? "bg-amber-100" : "bg-[#f6f1ec]")}>
        <Star className={"size-[18px] " + (on ? "fill-amber-400 text-amber-500" : "text-[#8f8da1]")} />
      </span>
      <span className="min-w-0 flex-1">{on ? "Cita prioritaria (VIP)" : "Marcar como prioritaria (VIP)"}</span>
      <span aria-hidden="true" className={"relative h-6 w-11 shrink-0 rounded-full transition-colors " + (on ? "bg-[#594775]" : "bg-[#ddd5cd]")}>
        <span className={"absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow-sm transition-transform " + (on ? "translate-x-5" : "")} />
      </span>
    </button>
    {on && <div className="space-y-3 px-3 pb-3">{children}<HowItWarns /></div>}
  </div>;
}

export type PriorityChoice = { on: boolean; remindDays: number; repeatEvery: number };
export const NO_PRIORITY: PriorityChoice = { on: false, remindDays: DEFAULT_REMIND_DAYS, repeatEvery: 0 };

/** Opción «Prioritaria» al agendar. Lo que se recordará es el motivo ya escrito. */
export function PriorityField({ value, day, onChange }: { value: PriorityChoice; day?: string; onChange: (value: PriorityChoice) => void }) {
  return <PrioritySwitch testId="appt-priority" on={value.on} onToggle={() => onChange({ ...value, on: !value.on })}>
    <p className="text-xs text-[#6e6b7b]">Te recordará el motivo de la cita (p. ej. «Corona pieza 1.6»).</p>
    <RemindDays value={value.remindDays} repeatEvery={value.repeatEvery} day={day} onChange={next => onChange({ ...value, ...next })} />
  </PrioritySwitch>;
}

/** «Prioritaria» dentro de «Editar cita»: se puede poner, cambiar o quitar la estrella. */
export function PriorityEditField({ value, day, onChange }: { value: PriorityDraft; day?: string; onChange: (value: PriorityDraft) => void }) {
  return <PrioritySwitch testId="edit-priority" on={value.on} onToggle={() => onChange({ ...value, on: !value.on })}>
    <label className="block space-y-1.5 text-sm font-medium">Qué hay que asegurar (opcional)
      <Input value={value.note} maxLength={150} placeholder="Corona pieza 1.6" className="h-11 bg-white" onChange={event => onChange({ ...value, note: event.target.value })} />
    </label>
    <RemindDays value={value.remindDays} repeatEvery={value.repeatEvery} day={day} onChange={next => onChange({ ...value, ...next })} />
  </PrioritySwitch>;
}

export type PriorityTarget = { eventId: number; title: string; day?: string; current?: PriorityItem };

/** Estrella de una cita ya agendada: qué asegurar y cuántos días antes. */
export function PriorityDialog({ target, onClose }: { target: PriorityTarget; onClose: () => void }) {
  const [note, setNote] = useState(target.current ? priorityText(target.current) : "");
  const [when, setWhen] = useState({ remindDays: target.current?.remindDays ?? DEFAULT_REMIND_DAYS, repeatEvery: target.current?.repeatEvery ?? 0 });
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
      <RemindDays value={when.remindDays} repeatEvery={when.repeatEvery} day={target.current?.day ?? target.day} onChange={setWhen} />
      <HowItWarns />
      {error && <p role="alert" className="text-sm font-medium text-[#a43542]">{error}</p>}
      <DialogFooter>
        {target.current && <Button variant="outline" className="text-[#a43542]" disabled={busy} onClick={() => void run(() => sendPriority("DELETE", { eventId: target.eventId }))}>Quitar estrella</Button>}
        <Button className="bg-[#594775] hover:bg-[#4b3b62]" disabled={busy} onClick={() => void run(() => sendPriority("PUT", { eventId: target.eventId, note: note.trim(), ...when }))}>{busy ? "Guardando…" : "Guardar"}</Button>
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
