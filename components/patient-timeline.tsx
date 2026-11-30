import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, Bell, CalendarDays, ClipboardList, FileText, Images, Printer, ScrollText, Wallet, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { printNode } from "@/lib/print-node";
import {
  TIMELINE_KINDS, TIMELINE_KIND_LABEL, TIMELINE_KIND_SINGULAR, buildPatientTimeline, filterTimeline,
  type TimelineControl, type TimelineDay, type TimelineDocument, type TimelineEntry, type TimelineInput, type TimelineKind, type TimelineTone,
} from "@/lib/patient-timeline";

export type TimelineTarget = "evoluciones" | "presupuestos" | "periodontograma" | "imagenes" | "documentos" | "agenda" | "controles";

type Props = Omit<TimelineInput, "documents" | "controls" | "now"> & {
  patientId: number;
  /** Solo se ofrece «Abrir» hacia donde el rol puede entrar. */
  canOpen: (target: TimelineTarget) => boolean;
  onOpen: (target: TimelineTarget, entry: TimelineEntry) => void;
};

const STYLE: Record<TimelineKind, { icon: LucideIcon; dot: string; target: TimelineTarget; action: string }> = {
  cita: { icon: CalendarDays, dot: "bg-[#e6e4ee] text-[#473a6d]", target: "agenda", action: "Ver en la agenda" },
  evolucion: { icon: ClipboardList, dot: "bg-teal-100 text-teal-800", target: "evoluciones", action: "Ir a evoluciones" },
  documento: { icon: ScrollText, dot: "bg-indigo-100 text-indigo-800", target: "documentos", action: "Abrir documentación" },
  presupuesto: { icon: FileText, dot: "bg-amber-100 text-amber-800", target: "presupuestos", action: "Ver presupuestos" },
  pago: { icon: Wallet, dot: "bg-emerald-100 text-emerald-800", target: "presupuestos", action: "Ver pagos" },
  control: { icon: Bell, dot: "bg-sky-100 text-sky-800", target: "controles", action: "Ver controles" },
  examen: { icon: Activity, dot: "bg-rose-100 text-rose-800", target: "periodontograma", action: "Ver periodontograma" },
  imagen: { icon: Images, dot: "bg-slate-100 text-slate-700", target: "imagenes", action: "Ver imágenes" },
};
const TONE: Record<TimelineTone, string> = {
  neutral: "bg-[#efeef4] text-[#3b3355]", good: "bg-emerald-50 text-emerald-800", warn: "bg-amber-50 text-amber-900", bad: "bg-rose-50 text-rose-900",
};

// El día ya viene en hora de Chile: se formatea en UTC para que no se corra.
const dayFormat = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("es-CL", { ...options, timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
const monthLabel = (month: string) => { const text = dayFormat(`${month}-01`, { month: "long", year: "numeric" }); return text.charAt(0).toUpperCase() + text.slice(1); };

type Remote<T> = { items: T[]; state: "cargando" | "listo" | "error" };

export function PatientTimeline({ patientId, canOpen, onOpen, ...input }: Props) {
  const [documents, setDocuments] = useState<Remote<TimelineDocument>>({ items: [], state: input.clinical ? "cargando" : "listo" });
  const [controls, setControls] = useState<Remote<TimelineControl>>({ items: [], state: "cargando" });
  const [kind, setKind] = useState<TimelineKind | "todo">("todo");
  const [month, setMonth] = useState("");
  const [showAnnulled, setShowAnnulled] = useState(false);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [attempt, setAttempt] = useState(0);
  const printable = useRef<HTMLDivElement>(null);

  const clinical = input.clinical;
  const load = useCallback(async <T,>(url: string, field: string, set: (value: Remote<T>) => void, alive: () => boolean) => {
    set({ items: [], state: "cargando" });
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error();
      const data = await response.json() as Record<string, T[] | undefined>;
      if (alive()) set({ items: data[field] ?? [], state: "listo" });
    } catch { if (alive()) set({ items: [], state: "error" }); }
  }, []);
  useEffect(() => {
    let live = true;
    const alive = () => live;
    if (clinical) void load<TimelineDocument>(`/api/documentos?patientId=${patientId}&resumen=1`, "documents", setDocuments, alive);
    void load<TimelineControl>(`/api/controles?patientId=${patientId}`, "controls", setControls, alive);
    return () => { live = false; };
  }, [patientId, clinical, attempt, load]);

  const entries = buildPatientTimeline({ ...input, documents: documents.items, controls: controls.items, now: new Date() });
  const view = filterTimeline(entries, { kind, month, showAnnulled });
  const loading = documents.state === "cargando" || controls.state === "cargando";
  const missing = useMemo(() => [documents.state === "error" ? "los documentos" : "", controls.state === "error" ? "los controles" : ""].filter(Boolean).join(" ni "), [documents.state, controls.state]);
  const toggle = (key: string) => setOpen(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const filterNote = [kind === "todo" ? "Todos los registros" : TIMELINE_KIND_LABEL[kind], month ? monthLabel(month) : "todos los meses", showAnnulled ? "incluye anulados" : "sin anulados"].join(" · ");

  const card = (entry: TimelineEntry) => {
    const style = STYLE[entry.kind];
    const Icon = style.icon;
    const expanded = open.has(entry.key);
    return <li key={entry.key} className={`flex gap-3 rounded-xl border border-[#e6e4ee] bg-white p-3 ${entry.annulled ? "opacity-70" : ""}`} data-testid="timeline-entry" data-kind={entry.kind}>
      <span className={`flex size-9 shrink-0 items-center justify-center rounded-full ${style.dot}`} aria-hidden="true"><Icon className="size-4" /></span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6b6a7c]">
          {entry.time && <span className="font-semibold text-[#473a6d]">{entry.time} h</span>}
          <span>{TIMELINE_KIND_SINGULAR[entry.kind]}</span>
          {entry.badges.map((badge, index) => <span key={index} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONE[badge.tone]}`}>{badge.text}</span>)}
        </p>
        <p className={`mt-1 break-words text-sm font-semibold ${entry.annulled ? "text-[#6b6a7c] line-through" : "text-[#35343f]"}`}>{entry.title}</p>
        {entry.lines.map((line, index) => <p key={index} className="mt-0.5 break-words text-[13px] leading-5 text-[#615f73]">{line}</p>)}
        {entry.body && <p className={`${expanded ? "" : "hidden print:block"} mt-2 whitespace-pre-wrap break-words border-l-2 border-[#e6e4ee] pl-3 text-sm leading-6 text-[#57566a]`}>{entry.body}</p>}
        <div className="mt-1 flex flex-wrap gap-1 print:hidden">
          {entry.body && <Button type="button" variant="ghost" size="sm" className="min-h-10 px-2 text-[#473a6d] hover:bg-[#ece8f6]" aria-expanded={expanded} onClick={() => toggle(entry.key)}>{expanded ? "Ocultar texto" : "Leer evolución"}</Button>}
          {canOpen(style.target) && <Button type="button" variant="ghost" size="sm" className="min-h-10 px-2 text-[#473a6d] hover:bg-[#ece8f6]" onClick={() => onOpen(style.target, entry)}>{style.action}</Button>}
        </div>
      </div>
    </li>;
  };

  const days = (list: TimelineDay[]) => list.map((group, index) => {
    const currentMonth = group.day.slice(0, 7);
    const newMonth = index === 0 || list[index - 1].day.slice(0, 7) !== currentMonth;
    return <div key={group.day || "sin-fecha"}>
      {newMonth && <h4 className="mb-2 mt-4 text-sm font-semibold text-[#473a6d]">{group.day ? monthLabel(currentMonth) : "Sin fecha consignada"}</h4>}
      <div className="grid gap-2 border-t border-[#ebeaf1] py-3 sm:grid-cols-[4.5rem_minmax(0,1fr)] sm:gap-4" data-testid="timeline-day" data-day={group.day}>
        <p className="flex items-baseline gap-2 text-[#473a6d] sm:flex-col sm:items-center sm:gap-0 sm:pt-1">
          {group.day ? <><span className="text-2xl font-semibold leading-none">{Number(group.day.slice(8))}</span><span className="text-xs font-semibold uppercase">{dayFormat(group.day, { month: "short" }).replace(".", "")}</span><span className="text-xs text-[#6b6a7c]">{dayFormat(group.day, { weekday: "short" }).replace(".", "")}</span></> : <span className="text-xs text-[#6b6a7c]">s/f</span>}
        </p>
        <ul className="space-y-2">{group.entries.map(card)}</ul>
      </div>
    </div>;
  });

  const chip = (value: TimelineKind | "todo", label: string, count: number) => <button key={value} type="button" aria-pressed={kind === value} onClick={() => setKind(value)} className={`min-h-10 rounded-full border px-3 text-[13px] font-semibold ${kind === value ? "border-[#473a6d] bg-[#473a6d] text-white" : "border-[#dddbe6] bg-white text-[#57566a] hover:border-[#9d93c4]"}`}>{label} <span className="font-normal opacity-80">{count}</span></button>;

  return <div className="surface" data-testid="patient-timeline">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="font-semibold">Historial del paciente</h3>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Filtrar el historial por mes" className="min-h-10 rounded-lg border border-[#d2d4df] bg-white px-2 text-sm text-[#35343f]" value={month} onChange={event => setMonth(event.target.value)}>
          <option value="">Todos los meses</option>
          {view.months.map(value => <option key={value} value={value}>{monthLabel(value)}</option>)}
          {month && !view.months.includes(month) && <option value={month}>{monthLabel(month)}</option>}
        </select>
        {view.annulled > 0 && <label className="flex min-h-10 items-center gap-2 text-sm text-[#57566a]"><input type="checkbox" className="size-4 accent-[#473a6d]" checked={showAnnulled} onChange={event => setShowAnnulled(event.target.checked)} />Mostrar anulados ({view.annulled})</label>}
        <Button type="button" variant="outline" size="sm" className="min-h-10" disabled={loading || view.shown === 0} onClick={() => printNode(printable.current)}><Printer className="mr-2 size-4" />Imprimir</Button>
      </div>
    </div>
    <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filtrar el historial por tipo">
      {chip("todo", "Todo", view.total)}
      {TIMELINE_KINDS.filter(value => view.counts[value] > 0 || value === kind).map(value => chip(value, TIMELINE_KIND_LABEL[value], view.counts[value]))}
    </div>
    {loading && <p role="status" className="mt-3 text-sm text-[#615f73]">Cargando documentos y controles…</p>}
    {missing && <p role="alert" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">No se pudieron cargar {missing}: el historial está incompleto. <button type="button" className="font-semibold underline" onClick={() => setAttempt(value => value + 1)}>Reintentar</button></p>}
    <div ref={printable} className="mt-2">
      <div className="mb-3 hidden print:block"><h2 className="text-lg font-semibold">Historial de {input.patientName}</h2><p className="text-xs">{filterNote}{missing ? ` · incompleto: faltan ${missing.replace(" ni ", " y ")}` : ""}</p></div>
      {view.upcoming.length > 0 && <section aria-label="Por venir" className="mt-3 rounded-xl bg-[#f6f5f9] p-3" data-testid="timeline-upcoming"><h4 className="text-sm font-semibold uppercase tracking-wide text-[#473a6d]">Por venir</h4>{days(view.upcoming)}</section>}
      {view.past.length > 0 && <section aria-label="Registros anteriores">{days(view.past)}</section>}
      {view.shown === 0 && !loading && <p className="rounded-xl border border-dashed border-[#dddbe6] p-6 text-center text-sm text-[#6b6a7c]">{entries.length ? "Nada que mostrar con estos filtros." : "Todavía no hay registros en esta ficha."}</p>}
    </div>
  </div>;
}
