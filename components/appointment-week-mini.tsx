"use client";
import { useMemo, useState } from "react";
import { LockKeyhole } from "lucide-react";
import { agendaBlockLabel, useAgendaBlocks } from "@/components/use-agenda-blocks";
import { blocksOn, toMinutes } from "@/lib/agenda-box";
import { addDays, blocksByDay, conflictsWith, formatSpan, formatTime, freeSummary, gridHours, proposedBlock, timeAtOffset, weekMonday, type WeekEvent } from "@/lib/appointment-week";

const DAY_NAMES = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

/** Semana en miniatura para «Agendar cita»: muestra cómo está cubierta la semana mientras se elige día, hora y duración. */
export function AppointmentWeekMini({ events, day, time, minutes, onPick, expanded: expandedProp, onExpandedChange, selectedBox, selectedProfessionalId, onBlockDay }: { events: WeekEvent[]; day: string; time: string; minutes: number; onPick: (day: string, time: string) => void; expanded?: boolean; onExpandedChange?: (value: boolean) => void; selectedBox?: string; selectedProfessionalId?: number; onBlockDay?: (day: string) => void }) {
  // «Ampliar» puede controlarlo el diálogo (que entonces se ensancha casi a pantalla completa) o quedar interno.
  const [expandedOwn, setExpandedOwn] = useState(false);
  const expanded = expandedProp ?? expandedOwn;
  const setExpanded = (value: boolean) => { setExpandedOwn(value); onExpandedChange?.(value); };
  const [nav, setNav] = useState({ anchor: day, offset: 0 });
  // Al cambiar el día elegido (toque o campo de fecha) la vista vuelve a la semana de ese día.
  const offset = nav.anchor === day ? nav.offset : 0;
  const setOffset = (value: number) => setNav({ anchor: day, offset: value });
  const weekStart = addDays(weekMonday(day || new Date().toISOString().slice(0, 10)), offset * 7);
  const days = useMemo(() => blocksByDay(events, weekStart), [events, weekStart]);
  const blocked = useAgendaBlocks(weekStart, addDays(weekStart, 6));
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const selectedBoxId = blocked.boxes.find(b => b.name === selectedBox)?.id;
  const relevant = blocked.blocks.filter(b => (b.boxId === null || b.boxId === selectedBoxId) && (b.professionalId == null || selectedProfessionalId == null || b.professionalId === selectedProfessionalId));
  const busy = (key: string) => [...(days[key] ?? []), ...blocksOn(relevant,key).map(b => ({ id: -b.id, title: "Bloqueado: " + b.reason, start: toMinutes(b.start), end: toMinutes(b.end) }))].sort((a,b)=>a.start-b.start);
  const proposed = proposedBlock(day, time, minutes);
  const { startHour, endHour } = gridHours(days, proposed);
  const hourHeight = expanded ? 84 : 52;
  const height = (endHour - startHour) * hourHeight;
  const top = (minute: number) => ((minute - startHour * 60) / 60) * hourHeight;
  const dayKeys = Object.keys(days);
  // Ampliada se ve la semana completa (también el domingo).
  const visibleKeys = dayKeys.filter((key, index) => expanded || index < 6 || days[key]!.length > 0 || blocksOn(blocked.blocks,key).length > 0 || key === day);
  const conflicts = proposed ? conflictsWith(busy(proposed.day), proposed) : [];
  const summary = freeSummary(busy(day));
  const hours = Array.from({ length: endHour - startHour }, (_, index) => startHour + index);
  const rangeLabel = `${Number(weekStart.slice(8))}–${Number(addDays(weekStart, 6).slice(8))} ${new Date(`${weekStart}T12:00:00Z`).toLocaleDateString("es-CL", { month: "short", timeZone: "UTC" })}`;

  return (
    <section aria-label="Semana en miniatura" data-testid="appt-week-mini" className="space-y-1.5 rounded-lg border border-[#e9e0d8] bg-white p-2">
      <div className="flex items-center justify-between gap-2 text-sm">
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Semana anterior" className="h-9 w-9 rounded-md border text-lg" onClick={() => setOffset(offset - 1)}>‹</button>
          <span className="min-w-[6.5rem] text-center font-medium text-[#594775]">{rangeLabel}</span>
          <button type="button" aria-label="Semana siguiente" className="h-9 w-9 rounded-md border text-lg" onClick={() => setOffset(offset + 1)}>›</button>
        </div>
        <button type="button" className="min-h-8 px-2 font-medium text-[#594775] underline" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? "Reducir" : "Ampliar"}</button>
      </div>
      {onBlockDay && day >= today && <button type="button" className="min-h-9 w-full rounded-md border border-red-200 text-sm font-semibold text-red-800 hover:bg-red-50" onClick={()=>onBlockDay(day)}>Bloquear / desbloquear día seleccionado</button>}
      {blocked.error && <p role="alert" className="text-sm text-red-800">No se pudieron consultar los bloqueos.</p>}
      <div className="flex" style={{ height: height + (expanded ? 26 : 22) }}>
        <div className={`${expanded ? "w-12 pt-[26px] text-sm" : "w-10 pt-[22px] text-xs"} shrink-0 leading-none text-[#6e6b7b]`} aria-hidden="true">
          {hours.map(hour => <div key={hour} style={{ height: hourHeight }}>{`${hour}:00`}</div>)}
        </div>
        <div className="grid min-w-0 flex-1 gap-px" style={{ gridTemplateColumns: `repeat(${visibleKeys.length}, minmax(0, 1fr))` }}>
          {visibleKeys.map(key => {
            const index = dayKeys.indexOf(key);
            const selected = key === day;
            return (
              <div key={key} className="min-w-0">
                <div className={`${expanded ? "h-[26px] text-base" : "h-[22px] text-xs"} flex items-center justify-center gap-0.5 font-medium ${selected ? "text-[#594775]" : "text-[#6e6b7b]"}`}><span className="truncate">{DAY_NAMES[index]} {Number(key.slice(8))}</span>{onBlockDay&&key>=today&&<button type="button" aria-label={`Bloquear o desbloquear ${DAY_NAMES[index]} ${Number(key.slice(8))}`} title="Bloquear o desbloquear este día" data-testid="appt-week-day-block" className="inline-flex size-5 shrink-0 items-center justify-center rounded text-red-800 hover:bg-red-100" onClick={()=>onBlockDay(key)}><LockKeyhole className="size-3.5"/></button>}</div>
                <button
                  type="button"
                  aria-label={`Elegir hora el ${DAY_NAMES[index]} ${Number(key.slice(8))}`}
                  className={`relative block w-full overflow-hidden rounded-sm border text-left ${selected ? "border-[#bcb7d0] bg-[#fbf8f6]" : "border-[#f6ede6] bg-[#fdfbf9]"}`}
                  style={{ height }}
                  onClick={event => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    onPick(key, timeAtOffset(event.clientY - rect.top, hourHeight, startHour, endHour));
                  }}
                >
                  {blocksOn(relevant,key).map(b => {
                    const start = Math.max(startHour * 60,toMinutes(b.start)), end = Math.min(endHour * 60,toMinutes(b.end));
                    if(end <= start) return null;
                    return <span key={"block-"+b.id} title={b.reason+" · "+agendaBlockLabel(b,blocked.boxes,blocked.professionals)} data-testid="appt-week-block" className="absolute inset-x-0 overflow-hidden break-words border-y border-red-300 bg-red-100 px-1 text-[11px] font-semibold text-red-900" style={{top:top(start),height:Math.max(12,top(end)-top(start))}}>Bloqueado · {b.reason}<br/>{agendaBlockLabel(b,blocked.boxes,blocked.professionals)}</span>;
                  })}
                  {days[key]!.map(block => (
                    <span key={block.id} className={`absolute inset-x-0 overflow-hidden break-words border-y border-white bg-[#cfd8e8] ${expanded ? "px-1.5 py-1 text-sm" : "px-1 py-0.5 text-xs"} font-medium leading-[1.15] text-[#1f2a44]`} style={{ top: top(block.start), height: Math.max(12, top(block.end) - top(block.start)) }}>{expanded ? `${formatTime(block.start)} ` : ""}{block.title}</span>
                  ))}
                  {proposed && proposed.day === key && (
                    <span data-testid="appt-week-proposed" className={`absolute inset-x-0 border-2 ${conflicts.length ? "border-[#a43542] bg-[#a43542]/40" : "border-[#594775] bg-[#d4c9c0]/70"}`} style={{ top: top(proposed.start), height: Math.max(3, top(proposed.end) - top(proposed.start)) }} />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>
      {(days[day] ?? []).length > 0 && (
        <ul aria-label="Citas de ese día" className="space-y-0.5 rounded-md bg-[#fbf8f6] p-2.5 text-sm text-[#1f2a44]">
          {(days[day] ?? []).map(block => <li key={block.id} className="flex gap-2"><span className="shrink-0 font-semibold tabular-nums">{formatTime(block.start)}–{formatTime(block.end)}</span><span className="min-w-0 break-words">{block.title}</span></li>)}
        </ul>
      )}
      <p className="text-sm text-[#4e4b5e]" aria-live="polite">
        {conflicts.length ? <span role="alert" className="font-medium text-[#a43542]">Se cruza con {conflicts.map(block => `${block.title} (${formatTime(block.start)})`).join(", ")}.</span> : null}
        {conflicts.length ? " " : ""}
        {!blocked.loaded ? "Disponibilidad de bloqueos aún no verificada." : summary.freeMinutes > 0 ? `Ese día quedan ${formatSpan(summary.freeMinutes)} libres${summary.largest ? `; el mayor hueco es de ${formatTime(summary.largest.start)} a ${formatTime(summary.largest.end)}` : ""}.` : "Ese día no quedan horas libres."}
      </p>
    </section>
  );
}
