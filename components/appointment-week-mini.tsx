"use client";
import { useMemo, useState, type CSSProperties } from "react";
import { LockKeyhole } from "lucide-react";
import { agendaBlockLabel, useAgendaBlocks } from "@/components/use-agenda-blocks";
import { blocksOn, toMinutes } from "@/lib/agenda-box";
import { addDays, blocksByDay, conflictsWith, formatSpan, formatTime, freeSummary, gridHours, gridTicks, proposedBlock, timeAtOffset, weekMonday, type WeekEvent } from "@/lib/appointment-week";
const styles = {
  container: "appt-week-container", dayPicker: "appt-week-dayPicker", grid: "appt-week-grid",
  gutter: "appt-week-gutter", header: "appt-week-header", tick: "appt-week-tick",
  columns: "appt-week-columns", column: "appt-week-column", activeColumn: "appt-week-activeColumn",
  dayGrid: "appt-week-dayGrid", selectedGrid: "appt-week-selectedGrid", event: "appt-week-event",
  eventTime: "appt-week-eventTime", eventTitle: "appt-week-eventTitle", block: "appt-week-block", blockText: "appt-week-blockText",
} as const;

const DAY_NAMES = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

export function AppointmentWeekMini({ events, day, time, minutes, onPick, expanded: expandedProp, onExpandedChange, selectedBox, selectedProfessionalId, onBlockDay }: { events: WeekEvent[]; day: string; time: string; minutes: number; onPick: (day: string, time: string) => void; expanded?: boolean; onExpandedChange?: (value: boolean) => void; selectedBox?: string; selectedProfessionalId?: number; onBlockDay?: (day: string) => void }) {
  const [expandedOwn, setExpandedOwn] = useState(false);
  const expanded = expandedProp ?? expandedOwn;
  const setExpanded = (value: boolean) => { setExpandedOwn(value); onExpandedChange?.(value); };
  const [nav, setNav] = useState({ anchor: day, offset: 0 });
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
  const gridDays = Object.fromEntries(Object.keys(days).map(key => [key, busy(key)]));
  const { startHour, endHour } = gridHours(gridDays, proposed);
  const hourHeight = expanded ? 84 : 52;
  const height = (endHour - startHour) * hourHeight;
  const top = (minute: number) => ((minute - startHour * 60) / 60) * hourHeight;
  const dayKeys = Object.keys(days);
  const activeDay = dayKeys.includes(day) ? day : weekStart;
  const visibleKeys = dayKeys.filter((key, index) => expanded || index < 6 || days[key]!.length > 0 || blocksOn(blocked.blocks,key).length > 0 || key === day);
  const conflicts = proposed ? conflictsWith(busy(proposed.day), proposed) : [];
  const summary = freeSummary(busy(activeDay));
  const ticks = gridTicks(startHour, endHour, expanded ? 15 : 30);
  const rangeLabel = `${Number(weekStart.slice(8))}–${Number(addDays(weekStart, 6).slice(8))} ${new Date(`${weekStart}T12:00:00Z`).toLocaleDateString("es-CL", { month: "short", timeZone: "UTC" })}`;
  const pick = (key: string, value: string) => {
    if (key !== day) setNav({ anchor: key, offset: 0 });
    onPick(key, value);
  };
  const gridLines = {
    backgroundImage: "linear-gradient(to bottom, #c8bdcf 1px, transparent 1px), linear-gradient(to bottom, #ddd4dc 1px, transparent 1px), linear-gradient(to bottom, #eee6e1 1px, transparent 1px)",
    backgroundSize: `100% ${hourHeight}px, 100% ${hourHeight / 2}px, 100% ${hourHeight / 4}px`,
  };

  return (
    <section aria-label="Semana en miniatura" data-testid="appt-week-mini" className={styles.container}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Semana anterior" className="h-9 w-9 rounded-md border text-lg" onClick={() => setOffset(offset - 1)}>‹</button>
          <span className="min-w-[6.5rem] text-center font-medium text-[#594775]">{rangeLabel}</span>
          <button type="button" aria-label="Semana siguiente" className="h-9 w-9 rounded-md border text-lg" onClick={() => setOffset(offset + 1)}>›</button>
        </div>
        <button type="button" className="min-h-8 px-2 font-medium text-[#594775] underline" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? "Reducir" : "Ampliar"}</button>
      </div>
      {onBlockDay && activeDay >= today && <button type="button" className="min-h-9 w-full rounded-md border border-red-200 text-sm font-semibold text-red-800 hover:bg-red-50" onClick={()=>onBlockDay(activeDay)}>Bloquear / desbloquear día seleccionado</button>}
      {blocked.error && <p role="alert" className="text-sm text-red-800">No se pudieron consultar los bloqueos.</p>}
      <div className={styles.dayPicker} aria-label="Elegir día de la semana">
        {dayKeys.map((key, index) => <button key={key} type="button" aria-pressed={key === activeDay} onClick={()=>pick(key,time)} className={`rounded-md border px-1 py-1.5 text-center text-xs ${key === activeDay ? "border-[#594775] bg-[#eee7f4] font-semibold text-[#49355f]" : "border-[#e9e0d8] text-[#4e4b5e]"}`}><span className="block">{DAY_NAMES[index]}</span><span className="block text-sm">{Number(key.slice(8))}</span></button>)}
      </div>
      <div className={styles.grid}>
        <div className={styles.gutter}>
          <div className={styles.header}>Hora</div>
          <div className="relative" style={{ height }}>
            {ticks.map(minute => <span key={minute} className={styles.tick} style={{ top: top(minute) }}>{formatTime(minute)}</span>)}
          </div>
        </div>
        <div className={styles.columns} style={{ "--days": visibleKeys.length } as CSSProperties}>
          {visibleKeys.map(key => {
            const index = dayKeys.indexOf(key);
            const selected = key === activeDay;
            return (
              <div key={key} className={`${styles.column} ${selected ? styles.activeColumn : ""}`}>
                <div className={styles.header}>
                  <span>{DAY_NAMES[index]} {Number(key.slice(8))}</span>
                  {onBlockDay && key >= today && <button type="button" aria-label={`Bloquear o desbloquear ${DAY_NAMES[index]} ${Number(key.slice(8))}`} title="Bloquear o desbloquear este día" data-testid="appt-week-day-block" className="inline-flex size-5 shrink-0 items-center justify-center rounded text-red-800 hover:bg-red-100" onClick={()=>onBlockDay(key)}><LockKeyhole className="size-3.5"/></button>}
                </div>
                <button type="button" aria-label={`Elegir hora el ${DAY_NAMES[index]} ${Number(key.slice(8))}`}
                  className={`${styles.dayGrid} ${selected ? styles.selectedGrid : ""}`}
                  style={{ height, ...gridLines }}
                  onClick={event => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    pick(key, event.detail === 0 ? time : timeAtOffset(event.clientY - rect.top, hourHeight, startHour, endHour));
                  }}>
                  {blocksOn(relevant,key).map(b => {
                    const start = Math.max(startHour * 60,toMinutes(b.start)), end = Math.min(endHour * 60,toMinutes(b.end));
                    if(end <= start) return null;
                    const label = `Bloqueado · ${b.reason} · ${agendaBlockLabel(b,blocked.boxes,blocked.professionals)}`;
                    return <span key={"block-"+b.id} title={label} data-testid="appt-week-block" className={styles.block} style={{top:top(start),height:Math.max(3,top(end)-top(start))}}><span className={styles.blockText}>{label}</span></span>;
                  })}
                  {days[key]!.map(block => {
                    const blockHeight = top(block.end) - top(block.start);
                    return <span key={block.id} title={`${formatTime(block.start)}–${formatTime(block.end)} · ${block.title}`} className={styles.event} style={{ top: top(block.start), height: Math.max(3, blockHeight) }}>
                      {blockHeight >= 32 && <span className={styles.eventTime}>{formatTime(block.start)}–{formatTime(block.end)}</span>}
                      {blockHeight >= 16 && <span className={styles.eventTitle}>{block.title}</span>}
                    </span>;
                  })}
                  {proposed && proposed.day === key && <span data-testid="appt-week-proposed" className={`pointer-events-none absolute inset-x-0 border-2 ${conflicts.length ? "border-[#a43542] bg-[#a43542]/40" : "border-[#594775] bg-[#d4c9c0]/70"}`} style={{ top: top(proposed.start), height: Math.max(3, top(proposed.end) - top(proposed.start)) }} />}
                </button>
              </div>
            );
          })}
        </div>
      </div>
      {busy(activeDay).length > 0 && <ul aria-label="Citas de ese día" className="space-y-1 rounded-md bg-[#fbf8f6] p-2.5 text-sm text-[#1f2a44]">
        {busy(activeDay).map(block => <li key={block.id} className="flex flex-wrap gap-x-2"><span className="shrink-0 font-semibold tabular-nums">{formatTime(block.start)}–{formatTime(block.end)}</span><span className="min-w-0 break-words">{block.title}</span></li>)}
      </ul>}
      <p className="text-sm text-[#4e4b5e]" aria-live="polite">
        {conflicts.length ? <span role="alert" className="font-medium text-[#a43542]">Se cruza con {conflicts.map(block => `${block.title} (${formatTime(block.start)})`).join(", ")}.</span> : null}
        {conflicts.length ? " " : ""}
        {!blocked.loaded ? "Disponibilidad de bloqueos aún no verificada." : summary.freeMinutes > 0 ? `Ese día quedan ${formatSpan(summary.freeMinutes)} libres${summary.largest ? `; el mayor hueco es de ${formatTime(summary.largest.start)} a ${formatTime(summary.largest.end)}` : ""}.` : "Ese día no quedan horas libres."}
      </p>
    </section>
  );
}
