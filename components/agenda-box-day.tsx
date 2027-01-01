"use client";
import { defaultBoxFor } from "@/lib/professional-box";

import { AgendaBlockEditor } from "@/components/agenda-block-editor";
import { AgendaUnlockReason } from "@/components/agenda-unlock-reason";
import { AgendaBlockPeriod } from "@/components/agenda-block-period";
import { CelularWarning } from "@/components/celular-warning";
import { useEscape } from "@/components/use-escape";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ListOrdered, MessageCircle, Palette, Rows3, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AGENDA_CHANGED, AGENDA_SYNCED, CONTROLS_CHANGED } from "@/components/next-controls";
import { NO_PRIORITY, PriorityField, sendPriority } from "@/components/priority";
import { priorityText, type PriorityItem } from "@/lib/priority";
import {
  BLOCK_COLOR, SLOT_MINUTES, durationLabel, durationOptions, LEGEND, QUICK_STATUS, STATUS_COLOR, WEEKDAY_SHORT, addDays, blocksOn, dayBlockLayout, cardBox, clockAt, columnOf, columnsFor, dayRange,
  freeSlots, freesSlot, preferredBoxIndex, textOn, toClock, toMinutes, weekOf, weekdayOf, whatsappNumber, type AgendaBlock, type BoxSchedule, type FreeSlot,
} from "@/lib/agenda-box";
import { ATTENDANCE_LABEL, type AttendanceStatus } from "@/lib/dashboard";
import type { Professional } from "@/lib/professionals";
import { chileClock, minutesBetween, nextTimes, waitLabel } from "@/lib/appointment-cycle";
import { FreedSlotSuggestions, WaitingRoom, WaitlistSheet } from "@/components/waiting-room";
import { isStaffRole, selectableStatuses } from "@/lib/role-policy";
import { isFutureChileAppointment } from "@/lib/appointment-booking";
import { canMarkConfirmed, confirmationLink, confirmationSummary, statusAfterAsking } from "@/lib/confirmacion-whatsapp";
import { answerLink, answerTokenFor, LINK_FAILED, registerAnswerLink } from "@/lib/enlace-confirmacion";
import { useAgendaRefresh } from "@/components/use-agenda-refresh";
import { initialAgendaFilter } from "@/lib/professionals";

type Box = { id: number; name: string; enabled: boolean; color?: string | null };
type Appt = { key: string; source: "app" | "cal"; id: number; patientId: number | null; patientName: string; phone: string; day: string; start: string; minutes: number; reason: string; boxId: number | null; professional: string; professionalId: number | null; professionalColor: string | null; status: AttendanceStatus; google: boolean; needsPatient: boolean; declined?: boolean; arrivedAt: string | null; inBoxAt: string | null; doneAt: string | null };
type PatientLite = { id: number; name: string; rut: string | null; phone: string };
type Data = { boxes: Box[]; schedules: BoxSchedule[]; blocks: AgendaBlock[]; appointments: Appt[]; patients: PatientLite[]; professional: string; professionals: Professional[]; myProfessionalId?: number | null; defaultProfessionalId: number | null };
type Draft = { boxId: number | null; day: string; time: string; minutes: number; professionalId: number | null };

const chileToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const chileNowMinutes = () => { const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date()).split(":").map(Number); return h * 60 + m; };
const chileNowTime = () => new Intl.DateTimeFormat("en-GB", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
const fold = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const longDay = (day: string) => new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(day + "T12:00:00Z"));
/** Último profesional elegido en el selector de la agenda del día ("all" = todos). */
const PRO_FILTER_KEY = "speakdent-agenda-profesional";
const fieldCls = "h-11 w-full rounded-md border border-[#e6dcd3] bg-white px-2 text-base sm:h-9 sm:text-sm";
const BLOCKED = "bloqueado";

async function post(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await fetch("/api/agenda-box", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "No se pudo guardar.");
  return data;
}

/** La cita a la que apunta el enlace «Confirmar / Anular» del mensaje. */
const answerTarget = (appt: Appt) => ({ source: appt.source, refId: appt.id, day: appt.day, start: appt.start });
const askMessage = (appt: Appt, clinicName?: string) => confirmationLink(appt.phone, { patientName: appt.patientName, day: appt.day, start: appt.start, clinicName, link: answerLink(answerTokenFor(answerTarget(appt))) });

/** Hoja inferior en iPhone, ventana centrada en escritorio. */
function Sheet({ title, onClose, children, busy = false, dirty = false }: { title: string; onClose: () => void; children: React.ReactNode; busy?: boolean; dirty?: boolean }) {
  // Escape (y «atrás» en Android) no cierra mientras guarda, y pregunta antes de descartar lo escrito.
  useEscape(() => { if (!busy && (!dirty || window.confirm("¿Cerrar sin guardar lo escrito?"))) onClose(); });
  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
    <div className="max-h-[90dvh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl sm:max-w-lg sm:rounded-2xl" onClick={event => event.stopPropagation()}>
      <div className="mb-3 flex items-center justify-between gap-2"><h4 className="text-lg font-semibold">{title}</h4><button type="button" aria-label="Cerrar" className="grid size-11 place-items-center rounded-full hover:bg-[#f7f1eb]" onClick={onClose}><X className="size-5" /></button></div>
      {children}
    </div>
  </div>;
}

/** Agenda «Día por box» (como Dentalsoft): una columna por box, filas de 10 minutos (el módulo estándar), tarjetas del color de su estado. */
export function AgendaBoxDay({ onOpenPatient, onChanged, spaceRole, clinicName, priorities, onStar, requestedDay, onDayChange }: { onOpenPatient?: (id: number) => void; onChanged?: () => void; spaceRole?: string; clinicName?: string; priorities?: PriorityItem[]; onStar?: (target: { eventId: number; title: string }) => void; requestedDay?: string; onDayChange?: (day: string) => void }) {
  /** Asistente: solo cambia estados (llegó / en box / atendida); no agenda, no mueve ni edita la lista de espera. */
  const assistant = spaceRole === "asistente";
  const [day, setDay] = useState(chileToday);
  useEffect(() => { if (requestedDay) setDay(requestedDay); }, [requestedDay]);
  const chooseDay = (value: string) => { setDay(value); onDayChange?.(value); };
  const week = useMemo(() => weekOf(day), [day]);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [legendOpen, setLegendOpen] = useState(false);
  const [compact, setCompact] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [boxIndex, setBoxIndex] = useState(0);
  const [selected, setSelected] = useState<Appt | null>(null);
  const [selectedBlock, setSelectedBlock] = useState<AgendaBlock | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [nowMin, setNowMin] = useState(chileNowMinutes);
  const [nowIso, setNowIso] = useState(() => new Date().toISOString());
  const [waitlistOpen, setWaitlistOpen] = useState(false);
  const [freed, setFreed] = useState<Appt | null>(null);
  const [proFilter, setProFilter] = useState<number | "">("");
  const filterStarted = useRef(false);
  const touch = useRef<{ x: number; y: number } | null>(null);

  const [reloadKey, setReloadKey] = useState(0);
  const load = useCallback(async () => { setReloadKey(key => key + 1); }, []);
  const refreshTick = useAgendaRefresh();
  useEffect(() => {
    let live = true;
    fetch(`/api/agenda-box?from=${week[0]}&to=${week[6]}`, { cache: "no-store" })
      .then(async response => { const next = await response.json() as Data & { error?: string }; if (!response.ok) throw new Error(next.error || "No se pudo cargar la agenda."); return next; })
      .then(next => { if (live) { setData(next); setError(""); } })
      .catch(cause => { if (live) setError(cause instanceof Error ? cause.message : "No se pudo cargar la agenda."); });
    return () => { live = false; };
  }, [week, reloadKey, refreshTick]);
  useEffect(() => {
    const onSynced = () => void load();
    window.addEventListener(AGENDA_SYNCED, onSynced);
    window.addEventListener(AGENDA_CHANGED, onSynced);
    window.addEventListener(CONTROLS_CHANGED, onSynced);
    const timer = window.setInterval(() => { setNowMin(chileNowMinutes()); setNowIso(new Date().toISOString()); }, 30000);
    const query = window.matchMedia("(max-width: 1535px)");
    const apply = () => setMobile(query.matches);
    apply();
    query.addEventListener?.("change", apply);
    return () => { window.removeEventListener(AGENDA_SYNCED, onSynced); window.removeEventListener(AGENDA_CHANGED, onSynced); window.removeEventListener(CONTROLS_CHANGED, onSynced); window.clearInterval(timer); query.removeEventListener?.("change", apply); };
  }, [load]);

  const changed = useCallback(async (message?: string) => {
    if (message) setNotice(message);
    await load();
    window.dispatchEvent(new Event(AGENDA_SYNCED));
    onChanged?.();
  }, [load, onChanged]);

  const boxes = useMemo(() => data?.boxes ?? [], [data]);
  const boxIds = useMemo(() => new Set(boxes.filter(b => b.enabled).map(b => b.id)), [boxes]);
  const todays = useMemo(() => (data?.appointments ?? []).filter(a => a.day === day), [data, day]);
  const professionals = useMemo(() => data?.professionals ?? [], [data]);
  const ownerPro = data?.defaultProfessionalId ?? null;
  // Con varios profesionales activos la agenda abre en el profesional de quien la usa (o en el último que eligió); una sola vez por visita.
  useEffect(() => {
    if (!data || filterStarted.current) return;
    filterStarted.current = true;
    let remembered: string | null = null;
    try { remembered = window.localStorage.getItem(PRO_FILTER_KEY); } catch { /* sin almacenamiento: se usa el profesional propio */ }
    setProFilter(initialAgendaFilter(data.professionals, data.myProfessionalId ?? null, remembered));
  }, [data]);
  const chooseProFilter = (value: number | "") => {
    setProFilter(value);
    try { window.localStorage.setItem(PRO_FILTER_KEY, value === "" ? "all" : String(value)); } catch { /* solo es una comodidad */ }
  };
  /** Citas sin profesional (antiguas, controles, de Google) son del profesional principal. */
  const proOf = useCallback((a: Appt) => a.professionalId ?? ownerPro, [ownerPro]);
  const chipOf = (a: Appt) => { const pro = professionals.find(p => p.id === proOf(a)); return pro ? { name: pro.name, color: pro.color } : a.professional ? { name: a.professional, color: a.professionalColor ?? "#594775" } : null; };
  const visibleAppts = todays.filter(a => !hidden.has(a.status) && (proFilter === "" || proOf(a) === proFilter));
  const dayBlocks = useMemo(() => blocksOn(data?.blocks ?? [], day), [data, day]);
  const layout = dayBlockLayout(dayBlocks, proFilter, professionals);
  const columns = columnsFor(boxes, todays);
  if (!columns.length && layout.visible.some(b => b.boxId === null)) columns.push({ id: null });
  useEffect(() => { if (mobile && data) setBoxIndex(preferredBoxIndex(columns, todays, boxIds)); }, [day, mobile, data?.appointments]);
  const range = dayRange(data?.schedules ?? [], day, [...todays, ...layout.visible.map(b => ({ start: b.start, minutes: toMinutes(b.end) - toMinutes(b.start) }))]);
  const row = compact ? 12 : 20;
  const height = ((range.to - range.from) / SLOT_MINUTES) * row;
  const scheduled = todays.filter(a => !freesSlot(a.status)).length;
  const confirmation = confirmationSummary(todays);
  const shownColumns = mobile ? columns.slice(Math.min(boxIndex, Math.max(0, columns.length - 1)), Math.min(boxIndex, Math.max(0, columns.length - 1)) + 1) : columns;
  const boxName = (id: number | null) => id === null ? "Sin box" : boxes.find(b => b.id === id)?.name ?? "Box";
  const today = chileToday();
  const eventIdOf = (a: Appt) => a.source === "app" ? -a.id : a.id;
  const priorityOf = (a: Appt) => priorities?.find(item => item.eventIds.includes(eventIdOf(a)));

  const setStatus = async (appt: Appt, status: AttendanceStatus) => {
    setError("");
    const previous = data;
    const stamp = new Date().toISOString();
    const updated = (a: Appt): Appt => ({ ...a, status, ...nextTimes(a, status, stamp) });
    setData(current => current && { ...current, appointments: current.appointments.map(a => a.key === appt.key ? updated(a) : a) });
    setSelected(current => current && current.key === appt.key ? updated(current) : current);
    try {
      await post({ action: "estado", source: appt.source, id: appt.id, status });
      if (freesSlot(status) && !freesSlot(appt.status)) setFreed(appt);
      await changed();
    }
    catch (cause) { setData(previous); setError(cause instanceof Error ? cause.message : "No se pudo cambiar el estado."); }
  };

  /** Quien puede cambiar estados de confirmación (la asistente solo marca llegó / en box / atendida). */
  const canAsk = selectableStatuses(spaceRole, ["notificada_whatsapp"] as AttendanceStatus[]).length > 0;
  const askLink = (appt: Appt) => askMessage(appt, clinicName);
  /** Activa el enlace del mensaje al tocar el botón. */
  const activate = (appt: Appt) => void registerAnswerLink(answerTarget(appt)).then(ok => { if (!ok) setError(LINK_FAILED); });
  /** Al abrir el chat de WhatsApp, la cita pasa sola a «Notificada por WhatsApp» (solo si estaba «Agendada»). */
  const askedOf = (appt: Appt) => { const next = statusAfterAsking(appt.status); if (next) void setStatus(appt, next); };

  const onTouchStart = (event: React.TouchEvent) => { const t = event.touches[0]; touch.current = { x: t.clientX, y: t.clientY }; };
  const onTouchEnd = (event: React.TouchEvent) => {
    const start = touch.current; touch.current = null;
    if (!start || !mobile) return;
    const t = event.changedTouches[0];
    const dx = t.clientX - start.x, dy = t.clientY - start.y;
    if (Math.abs(dx) < 60 || Math.abs(dy) > 45) return;
    setBoxIndex(index => Math.max(0, Math.min(columns.length - 1, index + (dx < 0 ? 1 : -1))));
  };

  /** Profesional por defecto del cupo: el del horario del box a esa hora; si no hay, el principal. */
  const openSlot = (boxId: number | null, time: string, minutes = 30, professionalId?: number | null) => {
    if (assistant) return;
    // También si se ocultó el color en la leyenda, tocar un cierre abre su detalle.
    const blocked = layout.forBox(boxId).find(({ block, shared }) => !shared && block.start <= time && time < block.end);
    if (blocked) { setSelectedBlock(blocked.block); return; }
    if (!isFutureChileAppointment(day, time)) { setNotice("No puedes agendar una hora que ya pasó."); return; }
    const fromSchedule = professionalId ?? (boxId === null ? null : freeSlots(data?.schedules ?? [], boxId, day, [], []).find(s => toMinutes(s.start) <= toMinutes(time) && toMinutes(time) < toMinutes(s.start) + s.minutes)?.professionalId ?? null);
    const active = (id: number | null) => id !== null && professionals.some(p => p.id === id && p.active) ? id : null;
    const chosenProfessionalId = active(fromSchedule) ?? active(proFilter === "" ? null : proFilter) ?? ownerPro;
    setDraft({ boxId: boxId ?? defaultBoxFor(professionals.find(p => p.id === chosenProfessionalId), boxes), day, time, minutes, professionalId: chosenProfessionalId });
  };

  return <div data-testid="agenda-box-day">
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" aria-label="Semana anterior" className="grid size-11 place-items-center rounded-lg border border-[#e9e0d8] hover:bg-[#f7f1eb]" onClick={() => chooseDay(addDays(day, -7))}><ChevronLeft className="size-5" /></button>
      <div className="grid min-w-0 flex-1 grid-cols-7 gap-1" role="tablist" aria-label="Días de la semana">
        {week.map(d => <button key={d} type="button" role="tab" aria-selected={d === day} onClick={() => chooseDay(d)} className={"min-h-11 min-w-0 rounded-lg border px-1 text-center text-xs font-medium " + (d === day ? "border-[#594775] bg-[#594775] text-white" : d === today ? "border-[#594775] text-[#594775]" : "border-[#e9e0d8] bg-white text-[#4b3f5e]")}>
          <span className="block">{WEEKDAY_SHORT[weekdayOf(d)]}</span><span className="block text-sm font-semibold">{Number(d.slice(8))}</span>
        </button>)}
      </div>
      <button type="button" aria-label="Semana siguiente" className="grid size-11 place-items-center rounded-lg border border-[#e9e0d8] hover:bg-[#f7f1eb]" onClick={() => chooseDay(addDays(day, 7))}><ChevronRight className="size-5" /></button>
    </div>
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" size="sm" className="min-h-11 sm:min-h-9" onClick={() => chooseDay(chileToday())}>Hoy</Button>
      <label className="flex items-center gap-1 text-sm"><span className="sr-only">Fecha</span><input type="date" aria-label="Fecha" className="h-11 rounded-md border border-[#e6dcd3] px-2 text-base sm:h-9 sm:text-sm" value={day} onChange={event => { if (event.target.value) chooseDay(event.target.value); }} /></label>
      <p className="text-sm font-medium capitalize text-[#4b3f5e]">{longDay(day)}</p>
      <p className="text-sm text-[#646072]" data-testid="box-day-count">{scheduled} {scheduled === 1 ? "cita agendada" : "citas agendadas"}</p>
      {proFilter !== "" && (() => { const pro = professionals.find(p => p.id === proFilter); return pro && <p className="inline-flex items-center gap-2 rounded-full border border-[#e6dcd3] bg-white py-1 pl-2 pr-1 text-sm font-medium text-[#3b3350]" data-testid="professional-on-screen">
        <span className="size-3 rounded-full" style={{ background: pro.color }} aria-hidden="true" />Viendo a {pro.name}
        <button type="button" className="rounded-full px-2 py-0.5 text-xs font-medium text-[#594775] hover:bg-[#f7f1eb]" onClick={() => chooseProFilter("")}>Ver todos</button>
      </p>; })()}
      {confirmation.total > 0 && <p className="inline-flex flex-wrap items-center gap-x-2 rounded-full bg-[#eef6ee] px-3 py-1 text-sm font-medium text-[#1f5a2c]" data-testid="confirm-rate" title="Confirmadas sobre las citas del día (sin canceladas ni inasistidas)">
        ✓ {confirmation.confirmed} de {confirmation.total} confirmadas · {confirmation.percent} %
        {confirmation.waiting > 0 && <span className="font-normal text-[#7a5a12]">· {confirmation.waiting} esperando respuesta</span>}
        {confirmation.unnotified > 0 && <span className="font-normal text-[#646072]">· {confirmation.unnotified} sin avisar</span>}
      </p>}
      <div className="ml-auto flex flex-wrap gap-2">
        {professionals.filter(p => p.active).length > 1 && <select aria-label="Filtrar por profesional" className="h-11 rounded-md border border-[#e6dcd3] bg-white px-2 text-base sm:h-9 sm:text-sm" value={proFilter} onChange={event => chooseProFilter(event.target.value ? Number(event.target.value) : "")} data-testid="professional-filter">
          <option value="">Todos los profesionales</option>{professionals.filter(p => p.active || p.id === proFilter).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>}
        <Button type="button" variant="outline" size="sm" className="min-h-11 sm:min-h-9" onClick={() => setWaitlistOpen(true)} data-testid="open-waitlist"><ListOrdered className="mr-1 size-4" />Lista de espera</Button>
        <Button type="button" variant="outline" size="sm" className="min-h-11 sm:min-h-9" aria-expanded={legendOpen} onClick={() => setLegendOpen(open => !open)}><Palette className="mr-1 size-4" />Colores{hidden.size ? ` (${hidden.size} ocultos)` : ""}</Button>
        <Button type="button" variant="outline" size="sm" className="min-h-11 sm:min-h-9" aria-pressed={compact} onClick={() => setCompact(value => !value)}><Rows3 className="mr-1 size-4" />{compact ? "Expandir" : "Compactar"}</Button>
      </div>
    </div>
    {legendOpen && <div className="mt-2 rounded-xl border border-[#e9e0d8] bg-white p-3" data-testid="box-legend">
      <p className="text-xs text-[#646072]">Toca un estado para mostrarlo u ocultarlo.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {[...LEGEND, { status: BLOCKED, label: "Bloqueado", color: BLOCK_COLOR }].map(item => { const off = hidden.has(item.status); return <button key={item.status} type="button" aria-pressed={!off} onClick={() => setHidden(current => { const next = new Set(current); if (off) next.delete(item.status); else next.add(item.status); return next; })} className={"inline-flex min-h-11 items-center gap-2 rounded-full border px-3 text-sm sm:min-h-8 " + (off ? "border-dashed border-[#d6cdc5] text-[#9d9ba8] line-through" : "border-[#e9e0d8]")}>
          <span className="size-3.5 rounded-full" style={{ background: item.color }} aria-hidden="true" />{item.label}
        </button>; })}
      </div>
      {hidden.size > 0 && <button type="button" className="mt-2 text-sm font-medium text-[#594775] underline" onClick={() => setHidden(new Set())}>Mostrar todos</button>}
    </div>}
    {mobile && columns.length > 1 && <div className="mt-3 flex flex-wrap gap-1" role="tablist" aria-label="Box">
      {columns.map((c, index) => <button key={c.id ?? "sin"} type="button" role="tab" aria-selected={index === boxIndex} onClick={() => setBoxIndex(index)} className={"min-h-11 rounded-full border px-4 text-sm font-medium " + (index === boxIndex ? "border-[#594775] bg-[#594775] text-white" : "border-[#e9e0d8] bg-white")}>{boxName(c.id)}{todays.filter(a => columnOf(boxIds, a.boxId) === c.id).length ? ` (${todays.filter(a => columnOf(boxIds, a.boxId) === c.id).length})` : ""}</button>)}
    </div>}
    {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-950">{error}</p>}
    {notice && <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-950">{notice}</p>}
    {freed && <FreedSlotSuggestions slot={{ day: freed.day, start: freed.start, patientId: freed.patientId, boxLabel: boxName(columnOf(boxIds, freed.boxId)) }} canEdit={!assistant} onClose={() => setFreed(null)} />}
    {data && day === today && <WaitingRoom appts={todays} nowIso={nowIso} boxName={id => boxName(columnOf(boxIds, id))} canMove onToBox={appt => void setStatus(appt, "ingresada")} />}
    {!data && !error && <p role="status" className="mt-4 text-sm text-[#6e6b7b]">Cargando agenda por box…</p>}
    {data && <div className="mt-3 rounded-xl border border-[#efe9e3] bg-[#fdfcfb]" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <div className="flex min-w-0">
        <div className="w-12 shrink-0 border-r border-[#f5ede6]">
          <div className="h-10 border-b border-[#f5ede6]" />
          <div className="relative" style={{ height }}>{Array.from({ length: (range.to - range.from) / 60 }, (_, i) => <span key={i} className="absolute right-1 -translate-y-1/2 text-[11px] text-[#6e6b7b]" style={{ top: i * (60 / SLOT_MINUTES) * row || 6 }}>{toClock(range.from + i * 60)}</span>)}</div>
        </div>
        {shownColumns.map(column => {
          const items = visibleAppts.filter(a => columnOf(boxIds, a.boxId) === column.id);
          const blocks = hidden.has(BLOCKED) ? [] : layout.forBox(column.id);
          const inset = hidden.has(BLOCKED) ? undefined : layout.reserved ? `calc(${layout.reserved}% + 4px)` : undefined;
          const slots: FreeSlot[] = column.id === null ? [] : freeSlots(data.schedules.filter(sc => proFilter === "" || sc.professionalId === proFilter), column.id, day, todays.filter(a => !freesSlot(a.status)).map(a => ({ boxId: columnOf(boxIds, a.boxId), start: a.start, minutes: a.minutes })), data.blocks);
          const box = boxes.find(b => b.id === column.id);
          return <div key={column.id ?? "sin"} className="min-w-0 flex-1 border-r border-[#f5ede6] last:border-r-0" data-testid="box-column">
            <div className="sticky top-0 z-10 flex h-10 items-center justify-center gap-2 border-b border-[#f5ede6] bg-white px-2 text-sm font-semibold">
              <span className="size-2.5 rounded-full" style={{ background: box?.color || (column.id === null ? "#d6cdc5" : "#594775") }} aria-hidden="true" />{boxName(column.id)}
            </div>
            <div className="relative cursor-pointer" style={{ height, backgroundImage: `repeating-linear-gradient(to bottom, #f5ede6 0 1px, transparent 1px ${row}px)` }}
              onClick={event => { if (event.target !== event.currentTarget) return; const y = event.clientY - event.currentTarget.getBoundingClientRect().top; openSlot(column.id, clockAt(y, range.from, row)); }}
              aria-label={`Columna ${boxName(column.id)}: toca una hora libre para agendar`}>
              {day === today && nowMin >= range.from && nowMin <= range.to && <div className="pointer-events-none absolute inset-x-0 z-20 border-t-2 border-rose-500" style={{ top: ((nowMin - range.from) / SLOT_MINUTES) * row }} aria-hidden="true"><span className="absolute -left-1 -top-[5px] size-2 rounded-full bg-rose-500" /></div>}
              {slots.map(slot => { const pos = cardBox(slot.start, slot.minutes, range.from, row); return <button key={"s" + slot.start} type="button" className="absolute inset-x-1 overflow-hidden rounded-md border border-dashed border-[#d6cdc5] bg-white px-1.5 text-left text-[11px] text-[#646072] hover:border-[#594775]" style={{ left: inset, top: pos.top + 1, height: pos.height - 2 }} disabled={assistant} onClick={() => openSlot(column.id, slot.start, slot.minutes, slot.professionalId)} data-testid="free-slot">
                <span className="font-medium">{slot.start}</span>{!compact && <span className="ml-1">Libre · {professionals.find(p => p.id === slot.professionalId)?.name ?? slot.professional}</span>}
              </button>; })}
              {blocks.map(({ block, shared, left, width }) => {
                const minutes = toMinutes(block.end) - toMinutes(block.start);
                const pos = cardBox(block.start, minutes, range.from, row);
                const person = block.professionalId == null ? "" : professionals.find(p => p.id === block.professionalId)?.name ?? "Profesional";
                const period = block.start === "00:00" && block.end === "24:00" ? "Día completo" : `${block.start}–${block.end}`;
                const label = [person, "Bloqueado", period, block.reason].filter(Boolean).join(" · ");
                return <button key={"b" + block.id} type="button" data-testid="agenda-block" aria-label={label} title={label}
                  className="absolute z-[5] flex flex-col items-stretch overflow-clip border-x border-red-900/30 text-left text-xs text-white focus-visible:outline-2 focus-visible:-outline-offset-2"
                  style={{ left: left + "%", width: width + "%", top: pos.top, height: minutes / SLOT_MINUTES * row,
                    backgroundColor: BLOCK_COLOR, backgroundSize: `100% ${row}px, 24px 24px`,
                    backgroundImage: "linear-gradient(#ffffff38 1px, transparent 1px), linear-gradient(135deg, #c62828 25%, #b71c1c 25% 50%, #c62828 50% 75%, #b71c1c 75%)" }}
                  onClick={() => setSelectedBlock(block)}>
                  <span className="sticky top-36 block shrink-0 bg-red-950/35 px-1.5 leading-tight">
                    <strong className="block truncate">{shared ? person : "Bloqueado"} · {period}</strong>
                    <span className="line-clamp-2 break-words">{block.reason}</span>
                  </span>
                </button>;
              })}
              {items.map(appt => { const pos = cardBox(appt.start, appt.minutes, range.from, row); const color = STATUS_COLOR[appt.status]; const wa = whatsappNumber(appt.phone); const asking = canAsk && canMarkConfirmed(appt.status); return <div key={appt.key} role="button" tabIndex={0} className="absolute inset-x-1 z-10 overflow-hidden rounded-md px-1.5 py-0.5 text-left text-[12px] leading-tight shadow-sm ring-1 ring-black/5" style={{ left: inset, top: pos.top + 1, height: pos.height - 2, background: color, color: textOn(color), borderLeft: `4px solid ${chipOf(appt)?.color ?? color}` }} onClick={() => setSelected(appt)} onKeyDown={event => { if (event.key === "Enter") setSelected(appt); }} data-testid="box-appointment" data-status={appt.status}>
                <p className="truncate"><span className="font-medium">{appt.start}–{toClock(toMinutes(appt.start) + appt.minutes)}</span> {appt.declined && canMarkConfirmed(appt.status) && <span className="mr-1 rounded bg-white px-1 text-[10px] font-semibold text-[#a43542]" data-testid="card-declined">✗ No asistirá</span>}{priorityOf(appt) && <span className="mr-1 rounded bg-white px-1 text-[11px] font-semibold text-amber-600" role="img" aria-label="Prioritaria" data-testid="card-priority">★</span>}<b>{appt.patientName}</b>{appt.status === "en_espera" && appt.arrivedAt && <span className="ml-1 rounded bg-white/85 px-1 text-[10px] font-semibold text-[#7a4a12]" data-testid="card-wait">⏱ {waitLabel(minutesBetween(appt.arrivedAt, nowIso))}</span>}</p>
                {!compact && pos.height > (30 / SLOT_MINUTES) * row && <>
                  {(() => { const chip = chipOf(appt); return chip && <p className="mt-0.5"><span className="inline-flex max-w-full items-center gap-1 truncate rounded-full bg-white/90 px-1.5 text-[10px] font-medium text-[#1f2430]" data-testid="professional-chip"><span className="size-2 shrink-0 rounded-full" style={{ background: chip.color }} aria-hidden="true" />{chip.name}</span></p>; })()}
                  {appt.phone && <p className="mt-0.5 flex items-center gap-1 truncate">{appt.phone}{wa && <a href={asking ? askLink(appt) ?? `https://wa.me/${wa}` : `https://wa.me/${wa}`} target="_blank" rel="noreferrer" aria-label={asking ? `Pedir confirmación por WhatsApp a ${appt.patientName}` : `WhatsApp a ${appt.patientName}`} onClick={event => { event.stopPropagation(); if (asking) { activate(appt); askedOf(appt); } }} className="inline-grid size-6 place-items-center rounded-full bg-white/80 text-[#128c7e]" data-testid="card-ask-confirm"><MessageCircle className="size-3.5" /></a>}</p>}
                </>}
              </div>; })}
            </div>
          </div>;
        })}
      </div>
    </div>}
    {data && !(data.schedules.length) && !isStaffRole(spaceRole) && <p className="mt-2 text-xs text-[#6e6b7b]">Tip: en Configuración → Box puedes definir horarios por box para ver los cupos libres. Toca una hora disponible para agendar o un tramo rojo para revisar su bloqueo.</p>}
    {mobile && columns.length > 1 && <p className="mt-2 text-center text-xs text-[#6e6b7b]">Desliza a los lados para cambiar de box.</p>}

    {waitlistOpen && <WaitlistSheet patients={data?.patients ?? []} canEdit={!assistant} onClose={() => setWaitlistOpen(false)} />}
    {selected && <AppointmentSheet spaceRole={spaceRole} clinicName={clinicName} appt={selected} boxes={boxes.filter(b => b.enabled)} professionals={professionals} professionalId={proOf(selected)} boxName={boxName} onClose={() => setSelected(null)} onStatus={status => void setStatus(selected, status)} onOpenPatient={onOpenPatient}
      priority={priorityOf(selected)} onStar={onStar && !assistant && selected.day >= today && !["atendida", "inasistida", "cancelada"].includes(selected.status) ? () => { onStar({ eventId: eventIdOf(selected), title: selected.patientName }); setSelected(null); } : undefined}
      onMove={async change => { try { await post({ action: "mover", id: selected.id, ...change }); setSelected(null); await changed("Cita actualizada."); } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo mover la cita."); } }} />}
    {!hidden.has(BLOCKED)&&dayBlocks.filter(b=>b.professionalId!=null&&(proFilter===""||b.professionalId===proFilter)).length>0&&<div className="mt-3 flex flex-wrap gap-2" aria-label="Bloqueos por profesional">{dayBlocks.filter(b=>b.professionalId!=null&&(proFilter===""||b.professionalId===proFilter)).map(b=><button key={b.id} type="button" className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs font-semibold text-red-900" onClick={()=>setSelectedBlock(b)}>{professionals.find(p=>p.id===b.professionalId)?.name??"Profesional"} · {b.start}–{b.end} · {b.reason}</button>)}</div>}
    {selectedBlock && <Sheet title="Bloqueo" onClose={() => setSelectedBlock(null)}>
      <p className="font-medium">{selectedBlock.reason} · {selectedBlock.start}–{selectedBlock.end}</p>
      <p className="mt-1 text-sm text-[#646072]">{selectedBlock.professionalId!=null ? (professionals.find(p=>p.id===selectedBlock.professionalId)?.name??"Profesional")+" (todos sus boxes)" : boxName(selectedBlock.boxId === null ? null : selectedBlock.boxId)+(selectedBlock.boxId === null ? " (todos los box)" : "")} · {selectedBlock.repeat === "none" ? "Solo " + selectedBlock.day.split("-").reverse().join("-") : (selectedBlock.repeat === "daily" ? "Todos los días" : "Cada " + WEEKDAY_SHORT[weekdayOf(selectedBlock.day)]) + (selectedBlock.until ? " hasta " + selectedBlock.until.split("-").reverse().join("-") : "")}</p>
      {selectedBlock.note && <p className="mt-2 text-sm">{selectedBlock.note}</p>}
      {!assistant && selectedBlock.day>=chileToday() && <AgendaBlockEditor key={selectedBlock.id} block={selectedBlock} save={async data=>{
        await post(data); setSelectedBlock(null); await changed("Bloqueo actualizado."); return true;
      }}/>}
      {!assistant && <AgendaUnlockReason key={day + ":" + selectedBlock.id}>{unlockReason => <>
        {selectedBlock.repeat !== "none" && day >= chileToday() && <Button type="button" className="mt-4 w-full" variant="outline" onClick={async () => { try { await post({ action: "quitarBloqueo", id: selectedBlock.id, unlockReason, occurrenceDay: day }); setSelectedBlock(null); await changed("Solo este día fue liberado; el resto de la serie se mantiene."); } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo liberar el día."); } }}>Liberar solo este día ({day})</Button>}
        <Button type="button" className="mt-4 w-full bg-[#a43542] hover:bg-[#8c2c38]" onClick={async () => { try { await post({ action: "quitarBloqueo", id: selectedBlock.id, unlockReason }); setSelectedBlock(null); await changed("Bloqueo quitado."); } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo quitar."); } }}>{selectedBlock.repeat === "none" ? "Quitar bloqueo" : "Quitar bloqueo (toda la repetición)"}</Button>
      </>}</AgendaUnlockReason>}
    </Sheet>}
    {draft && <SlotSheet draft={draft} boxes={boxes.filter(b => b.enabled)} professionals={professionals} patients={data?.patients ?? []} onClose={() => setDraft(null)}
      onSaved={async message => { setDraft(null); await changed(message); }} />}
  </div>;
}

function AppointmentSheet({ spaceRole, clinicName, appt, boxes, professionals, professionalId, boxName, onClose, onStatus, onMove, onOpenPatient, priority, onStar }: { priority?: PriorityItem; onStar?: () => void; spaceRole?: string; clinicName?: string; appt: Appt; boxes: Box[]; professionals: Professional[]; professionalId: number | null; boxName: (id: number | null) => string; onClose: () => void; onStatus: (status: AttendanceStatus) => void; onMove: (change: Record<string, unknown>) => Promise<void>; onOpenPatient?: (id: number) => void }) {
  const wa = whatsappNumber(appt.phone);
  /** Pedir o registrar la confirmación: solo mientras la cita siga pendiente y el rol pueda cambiar ese estado. */
  const pending = canMarkConfirmed(appt.status) && selectableStatuses(spaceRole, ["confirmada_whatsapp"] as AttendanceStatus[]).length > 0;
  const askUrl = askMessage(appt, clinicName);
  const [linkFailed, setLinkFailed] = useState(false);
  /** Asistente: solo estados del ciclo; el servidor le rechaza mover de box/hora, profesional y duración, así que no se muestran. */
  const assistant = spaceRole === "asistente";
  const legend = LEGEND.filter(item => selectableStatuses(spaceRole, [item.status], appt.status).length > 0);
  const [busy, setBusy] = useState(false);
  const move = async (change: Record<string, unknown>) => { setBusy(true); try { await onMove(change); } finally { setBusy(false); } };
  return <Sheet title={appt.patientName} onClose={onClose} busy={busy}>
    <div className="flex items-center gap-2 text-sm"><span className="size-3 rounded-full" style={{ background: STATUS_COLOR[appt.status] }} aria-hidden="true" /><span className="font-medium">{ATTENDANCE_LABEL[appt.status]}</span></div>
    {(appt.arrivedAt || appt.inBoxAt || appt.doneAt) && <p className="mt-1 text-xs text-[#646072]" data-testid="cycle-times">{[appt.arrivedAt && `Llegó ${chileClock(appt.arrivedAt)}`, appt.inBoxAt && `En box ${chileClock(appt.inBoxAt)}`, appt.doneAt && `Atendida ${chileClock(appt.doneAt)}`, appt.arrivedAt && appt.inBoxAt && `esperó ${waitLabel(minutesBetween(appt.arrivedAt, appt.inBoxAt))}`].filter(Boolean).join(" · ")}</p>}
    <p className="mt-1 text-sm">{appt.start}–{toClock(toMinutes(appt.start) + appt.minutes)} · {boxName(appt.boxId)}{(() => { const pro = professionals.find(p => p.id === professionalId); const name = pro?.name ?? appt.professional; return name ? <span> · <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-full" style={{ background: pro?.color ?? "#594775" }} aria-hidden="true" />{name}</span></span> : null; })()}</p>
    {appt.reason && <p className="mt-1 text-sm"><span className="text-[#646072]">Tratamiento: </span>{appt.reason}</p>}
    {priority && <p className="mt-2 break-words rounded-lg bg-amber-50 p-2 text-sm font-semibold text-amber-900" data-testid="sheet-priority">★ {priorityText(priority) || "Prioritaria"}{priority.readyAt ? " · ✓ listo" : ""}</p>}
    {onStar && <button type="button" onClick={onStar} className="mt-2 min-h-11 w-full rounded-lg border border-amber-300 bg-white px-3 text-sm font-semibold text-amber-900" data-testid="sheet-star">{priority ? "★ Editar prioridad" : "☆ Marcar como prioritaria (VIP)"}</button>}
    {appt.phone && <p className="mt-1 flex items-center gap-2 text-sm">{appt.phone}{wa && !pending && <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1 rounded-full bg-[#25d366] px-3 text-xs font-semibold text-white"><MessageCircle className="size-4" />WhatsApp</a>}</p>}
    {appt.declined && canMarkConfirmed(appt.status) && <p role="status" className="mt-2 rounded-lg bg-rose-50 p-2 text-sm font-semibold text-[#a43542]" data-testid="sheet-declined">✗ Avisó que no asistirá. La hora sigue en la agenda: cambia el estado o muévela según decidas.</p>}
    {linkFailed && <p role="alert" className="mt-2 text-xs font-medium text-[#a43542]">{LINK_FAILED}</p>}
    {pending && <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2" data-testid="confirm-actions">
      {askUrl
        ? <a href={askUrl} target="_blank" rel="noreferrer" onClick={() => { void registerAnswerLink(answerTarget(appt)).then(ok => setLinkFailed(!ok)); const next = statusAfterAsking(appt.status); if (next) onStatus(next); }} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-[#25d366] px-3 text-sm font-semibold text-white" data-testid="ask-confirm"><MessageCircle className="size-5" />{appt.status === "agendada" ? "Pedir confirmación por WhatsApp" : "Volver a escribir por WhatsApp"}</a>
        : <p className="rounded-lg bg-[#faf5f1] p-2 text-xs text-[#646072] sm:col-span-1">Sin celular chileno válido: no se puede abrir WhatsApp.</p>}
      <button type="button" onClick={() => onStatus("confirmada_whatsapp")} className="min-h-12 rounded-lg border-2 border-[#9ccc65] bg-white px-3 text-sm font-semibold text-[#2f5d12]" data-testid="mark-confirmed">✓ Ya confirmó</button>
    </div>}
    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="quick-status">
      {QUICK_STATUS.map(q => <button key={q.status} type="button" aria-pressed={appt.status === q.status} onClick={() => onStatus(q.status)} className="min-h-12 rounded-lg border-2 px-2 text-sm font-semibold" style={{ borderColor: STATUS_COLOR[q.status], background: appt.status === q.status ? STATUS_COLOR[q.status] : "white", color: appt.status === q.status ? textOn(STATUS_COLOR[q.status]) : "#1f2430" }}><span aria-hidden="true">{q.icon}</span> {q.label}</button>)}
    </div>
    <label className="mt-3 block space-y-1 text-sm font-medium">Estado
      <select className={fieldCls} value={appt.status} onChange={event => onStatus(event.target.value as AttendanceStatus)}>{legend.map(item => <option key={item.status} value={item.status}>{item.label}</option>)}</select>
    </label>
    {appt.source === "app" && !assistant && <div className="mt-3 grid grid-cols-2 gap-2">
      <label className="col-span-2 space-y-1 text-sm font-medium">Profesional
        <select className={fieldCls} disabled={busy} value={professionalId ?? ""} onChange={event => { if (event.target.value) void move({ professionalId: Number(event.target.value) }); }}>{professionalId === null && <option value="">Sin profesional</option>}{professionals.filter(p => p.active || p.id === professionalId).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      </label>
      <label className="space-y-1 text-sm font-medium">Box
        <select className={fieldCls} disabled={busy} value={appt.boxId ?? ""} onChange={event => void move({ boxId: event.target.value === "" ? null : Number(event.target.value) })}><option value="">Sin box</option>{boxes.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
      </label>
      <label className="space-y-1 text-sm font-medium">Duración
        <select className={fieldCls} disabled={busy} value={appt.minutes} onChange={event => void move({ minutes: Number(event.target.value) })}>{durationOptions(appt.minutes).map(m => <option key={m} value={m}>{durationLabel(m)}</option>)}</select>
      </label>
    </div>}
    {appt.patientId && onOpenPatient && <Button type="button" variant="outline" className="mt-3 w-full" onClick={() => { onClose(); onOpenPatient(appt.patientId!); }}>Abrir ficha</Button>}
  </Sheet>;
}

function SlotSheet({ draft, boxes, professionals, patients, onClose, onSaved }: { draft: Draft; boxes: Box[]; professionals: Professional[]; patients: PatientLite[]; onClose: () => void; onSaved: (message: string) => Promise<void> }) {
  const [tab, setTab] = useState<"cita" | "bloqueo">("cita");
  const [boxId, setBoxId] = useState<number | null>(draft.boxId);
  const [time, setTime] = useState(draft.time);
  const [minutes, setMinutes] = useState(draft.minutes);
  const [query, setQuery] = useState("");
  const [patient, setPatient] = useState<PatientLite | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [reason, setReason] = useState("");
  const [priority, setPriority] = useState(NO_PRIORITY);
  const [professionalId, setProfessionalId] = useState<number | null>(draft.professionalId);
  const [end, setEnd] = useState(toClock(Math.min(24 * 60 - 1, toMinutes(draft.time) + draft.minutes)));
  const [repeat, setRepeat] = useState<"none" | "weekly" | "daily">("none");
  const [until, setUntil] = useState(draft.day);
  const [blockDay,setBlockDay]=useState(draft.day);
  const [blockScope,setBlockScope]=useState(draft.boxId===null?"all":"box:"+draft.boxId);
  const [blockReason, setBlockReason] = useState("");
  const [blockAllDay, setBlockAllDay] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const matches = useMemo(() => {
    const q = fold(query.trim());
    if (q.length < 2) return [];
    const digits = q.replace(/[^0-9k]/g, "");
    return patients.filter(p => fold(p.name).includes(q) || (digits.length >= 3 && (p.rut ?? "").toLowerCase().replace(/[^0-9k]/g, "").includes(digits)) || String(p.id) === q.replace(/^#/, "")).slice(0, 8);
  }, [patients, query]);

  const save = async () => {
    setBusy(true); setError("");
    try {
      if (tab === "cita") {
        const result = await post({ action: "cita", day: draft.day, time, minutes, boxId, reason, professionalId, ...(isNew ? { newPatient: { name: newName, phone: newPhone } } : { patientId: patient?.id }) });
        const calendar = result.calendar;
        let starred = true;
        // La cita ya quedó guardada: si falla la estrella se avisa, sin repetir la cita.
        if (priority.on) starred = await sendPriority("PUT", { eventId: -(result.appointment as { id: number }).id, note: reason.trim(), remindDays: priority.remindDays, repeatEvery: priority.repeatEvery }).then(() => true, () => false);
        await onSaved("Cita agendada" + (calendar === "ok" ? " y escrita en Google Calendar." : calendar === "solo-lectura" ? ". Google Calendar está en solo lectura: reconéctalo para escribir citas." : ".") + (starred ? "" : " No se pudo marcar como prioritaria: tócala y márcala con la estrella."));
      } else {
        await post({ action: "bloquear", boxId:blockScope.startsWith("box:")?Number(blockScope.slice(4)):null, professionalId:blockScope.startsWith("pro:")?Number(blockScope.slice(4)):null, day: blockDay, start: blockAllDay ? "00:00" : time, end: blockAllDay ? "24:00" : end, repeat, until: repeat === "none" ? null : until, reason: blockReason, note });
        await onSaved("Bloqueo guardado.");
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar."); }
    finally { setBusy(false); }
  };
  const boxSelect = (allOption: boolean) => <label className="space-y-1 text-sm font-medium">Box
    <select className={fieldCls} value={boxId ?? ""} onChange={event => setBoxId(event.target.value === "" ? null : Number(event.target.value))}>{allOption ? <option value="">Todos los box</option> : <option value="">Elegir box</option>}{boxes.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
  </label>;

  return <Sheet title="Detalle cita" onClose={onClose} busy={busy} dirty={Boolean(query.trim() || newName.trim() || newPhone.trim() || reason.trim() || blockReason.trim() || note.trim())}>
    <p className="text-sm capitalize text-[#646072]">{longDay(draft.day)}</p>
    <div className="mt-2 grid grid-cols-2 gap-1 rounded-lg bg-[#f7f1eb] p-1" role="tablist">
      {(["cita", "bloqueo"] as const).map(t => <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={"min-h-11 rounded-md text-sm font-semibold " + (tab === t ? "bg-white shadow" : "text-[#646072]")}>{t === "cita" ? "Cita" : "Bloqueos"}</button>)}
    </div>
    {tab === "cita" ? <div className="mt-3 space-y-3">
      {!isNew ? <div>
        <label className="block space-y-1 text-sm font-medium">Paciente (nombre, RUT o N° de ficha)
          <input className={fieldCls} value={patient ? patient.name : query} onChange={event => { setPatient(null); setQuery(event.target.value); }} placeholder="Buscar paciente" autoComplete="off" />
        </label>
        {!patient && matches.length > 0 && <ul className="mt-1 max-h-56 divide-y overflow-auto rounded-lg border border-[#efe9e3]" role="listbox" aria-label="Pacientes">
          {matches.map(p => <li key={p.id}><button type="button" className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left text-sm hover:bg-[#fbf8f5]" onClick={() => { setPatient(p); setQuery(""); }}><span className="font-medium">{p.name}</span><span className="text-xs text-[#6e6b7b]">{p.rut || `Ficha ${p.id}`}</span></button></li>)}
        </ul>}
        <button type="button" className="mt-2 min-h-11 text-sm font-medium text-[#594775] underline" onClick={() => { setIsNew(true); setNewName(query); }}>+ Paciente nuevo</button>
      </div> : <div className="grid gap-2 rounded-lg bg-[#fbf8f5] p-3">
        <p className="text-sm font-semibold">Paciente nuevo</p>
        <label className="space-y-1 text-sm font-medium">Nombre completo<input className={fieldCls} value={newName} maxLength={120} onChange={event => setNewName(event.target.value)} /></label>
        <label className="space-y-1 text-sm font-medium">Celular<input className={fieldCls} type="tel" inputMode="tel" value={newPhone} maxLength={30} placeholder="+56 9 …" onChange={event => setNewPhone(event.target.value)} /><CelularWarning value={newPhone} /></label>
        <button type="button" className="min-h-11 text-left text-sm font-medium text-[#594775] underline" onClick={() => setIsNew(false)}>Buscar paciente existente</button>
      </div>}
      <div className="grid grid-cols-2 gap-2">
        {boxSelect(false)}
        <label className="space-y-1 text-sm font-medium">Hora<input type="time" step={900} min={tab === "cita" && draft.day === chileToday() ? chileNowTime() : undefined} className={fieldCls} value={time} onChange={event => setTime(event.target.value)} /></label>
        <label className="space-y-1 text-sm font-medium">Duración<select className={fieldCls} value={minutes} onChange={event => setMinutes(Number(event.target.value))}>{durationOptions(minutes).map(m => <option key={m} value={m}>{durationLabel(m)}</option>)}</select></label>
        <label className="space-y-1 text-sm font-medium">Profesional<select className={fieldCls} value={professionalId ?? ""} onChange={event => {
          const id = event.target.value ? Number(event.target.value) : null;
          setProfessionalId(id);
          setBoxId(defaultBoxFor(professionals.find(p => p.id === id), boxes));
        }} data-testid="slot-professional">{professionals.filter(p => p.active).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      </div>
      <label className="block space-y-1 text-sm font-medium">Tratamiento / motivo<input className={fieldCls} value={reason} maxLength={500} placeholder="Ej: Control, Destartraje, Evaluación" onChange={event => setReason(event.target.value)} /></label>
      <PriorityField value={priority} day={draft.day} onChange={setPriority} />
    </div> : <div className="mt-3 grid grid-cols-2 gap-2">
      <div className="col-span-2"><AgendaBlockPeriod day={blockDay} until={until} repeat={repeat} onChange={(d,u,r)=>{setBlockDay(d);setUntil(u);setRepeat(r);}}/></div>
      <label className="col-span-2 space-y-1 text-sm font-medium">Dónde bloquear<select className={fieldCls} value={blockScope} onChange={e=>setBlockScope(e.target.value)}><option value="all">Toda la agenda</option><optgroup label="Profesionales">{professionals.filter(p=>p.active).map(p=><option key={p.id} value={"pro:"+p.id}>{p.name} (todos sus boxes)</option>)}</optgroup><optgroup label="Boxes">{boxes.map(b=><option key={b.id} value={"box:"+b.id}>{b.name}</option>)}</optgroup></select></label>
      <label className="col-span-2 flex min-h-10 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={blockAllDay} onChange={e=>setBlockAllDay(e.target.checked)}/> Día completo</label>
      <label className="space-y-1 text-sm font-medium">Desde<input type="time" step={900} disabled={blockAllDay} className={fieldCls} value={time} onChange={event => setTime(event.target.value)} /></label>
      <label className="space-y-1 text-sm font-medium">Hasta<input type="time" step={900} disabled={blockAllDay} className={fieldCls} value={end} onChange={event => setEnd(event.target.value)} /></label>
      <label className="col-span-2 space-y-1 text-sm font-medium">Motivo del bloqueo (opcional)<input className={fieldCls} value={blockReason} maxLength={120} placeholder="Ej: Almuerzo, Congreso, Mantención" onChange={event => setBlockReason(event.target.value)} /></label>
      <label className="col-span-2 space-y-1 text-sm font-medium">Observación<textarea className="min-h-20 w-full rounded-md border border-[#e6dcd3] p-2 text-base sm:text-sm" value={note} maxLength={500} onChange={event => setNote(event.target.value)} /></label>
    </div>}
    {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-950">{error}</p>}
    <div className="mt-4 flex gap-2">
      <Button type="button" className={"min-h-11 flex-1 " + (tab === "cita" ? "bg-[#594775] hover:bg-[#4b3b62]" : "bg-[#c62828] hover:bg-[#a51f1f]")} disabled={busy || (tab === "cita" && (boxId === null || !(isNew ? newName.trim().length >= 3 : patient)))} onClick={() => void save()}>{busy ? "Guardando…" : tab === "cita" ? "Agendar cita" : "Guardar bloqueo"}</Button>
      <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={onClose}>Cancelar</Button>
    </div>
  </Sheet>;
}
