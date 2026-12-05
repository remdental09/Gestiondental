"use client";
import { chileDay } from "@/lib/chile-day";
import { useState } from "react";
import { PERIO_SITES, formatFdi, type PerioExam, type PerioReading, type PerioSiteKey, type PerioTooth, type ToothHistoryEvent } from "@/app/clinical-data";

const dayOf = (iso?: string, fallback = "") => iso ? chileDay(iso) : chileDay(fallback);
/** Hitos antiguos guardaron la causa de ausencia en inglés («other»): se muestra en español. */
const spanishTitle = (title: string) => title.replace(/^(Causa de ausencia: )(caries|other|unknown)$/, (_, head: string, value: string) => head + (value === "caries" ? "caries" : value === "other" ? "otra causa" : "sin registrar"));
const shown = (day: string) => (day ? day.split("-").reverse().join("-") : "sin fecha");
const MOBILITY = ["", "I", "II", "III"];
const FURCATION = ["", "I", "II", "III"];
const inputClass = "rounded-md border border-[#ced0dc] bg-white px-2 py-1 text-sm";

type EventFields = { title: string; detail: string; clinicalDate: string };

/** Evolución de una pieza en el tiempo: hitos del odontograma y sondaje por sitio, con variación entre exámenes y edición por fecha. */
export function ToothTimeline({ tooth, history, exams, mode, editableIds = [], onDeleteEvent, onEditEvent, onDeleteReading, onEditReading }: {
  tooth: number; history: ToothHistoryEvent[]; exams: PerioExam[]; mode: "odontograma" | "periodontograma"; editableIds?: string[];
  onDeleteEvent?: (tooth: number, eventId: string, title: string) => Promise<void>;
  onEditEvent?: (tooth: number, eventId: string, fields: EventFields) => Promise<void>;
  onDeleteReading?: (tooth: number, examId: number, day: string) => Promise<void>;
  onEditReading?: (tooth: number, examId: number, reading: PerioTooth, clinicalDate: string) => Promise<void>;
}) {
  const [message, setMessage] = useState("");
  const [editingEvent, setEditingEvent] = useState<string | null>(null);
  const [eventDraft, setEventDraft] = useState<EventFields>({ title: "", detail: "", clinicalDate: "" });
  const [editingExam, setEditingExam] = useState<number | null>(null);
  const [readingDraft, setReadingDraft] = useState<PerioTooth | null>(null);
  const [examDate, setExamDate] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (task: () => Promise<void>) => {
    setMessage(""); setBusy(true);
    try { await task(); } catch (error) { setMessage(error instanceof Error ? error.message : "No se pudo completar el cambio."); return false; } finally { setBusy(false); }
    return true;
  };

  const events = history
    .filter((event) => event.tooth === tooth)
    .map((event) => ({ id: event.id, day: dayOf(event.clinicalDate, event.recordedAt), title: spanishTitle(event.title || event.eventType), detail: event.detail || "", manual: event.source === "manual" }))
    .sort((a, b) => b.day.localeCompare(a.day));
  const sessions = events.reduce<Array<{ key: string; day: string; events: typeof events }>>((groups, event) => {
    // Agrupa los hitos de una misma pieza y día en una atención; los hitos sin fecha
    // quedan separados porque no hay una fecha fiable para afirmar que son la misma sesión.
    const key = event.day ? `day:${event.day}` : `event:${event.id}`;
    const session = groups.find((item) => item.key === key);
    if (session) session.events.push(event);
    else groups.push({ key, day: event.day, events: [event] });
    return groups;
  }, []);
  const measured = exams
    .filter((exam) => exam.teeth[tooth])
    .map((exam) => ({ exam, data: exam.teeth[tooth], day: dayOf(exam.recordedAt) }))
    .sort((a, b) => a.day.localeCompare(b.day));
  const sites = PERIO_SITES.map((site) => site.key as PerioSiteKey);
  const today = chileDay(new Date().toISOString());

  const patchSite = (site: PerioSiteKey, patch: Partial<PerioReading>) => setReadingDraft((current) => {
    if (!current) return current;
    const old = current.sites[site] ?? { depth: null, margin: null, bleeding: false, suppuration: false };
    return { ...current, sites: { ...current.sites, [site]: { ...old, ...patch } } };
  });

  return (
    <section className="rounded-xl border border-[#dddbe6] bg-white p-4" aria-label={`Evolución de la pieza ${formatFdi(tooth)}`} data-testid="tooth-timeline">
      <h4 className="font-semibold">Evolución de la pieza FDI {formatFdi(tooth)}</h4>
      {message ? <p role="alert" className="mt-2 text-sm text-rose-700">{message}</p> : null}
      {mode === "odontograma" && (
        <div className="mt-3 space-y-2 text-sm text-[#3b3355]">
          {events.length === 0 && <p className="text-[#6b6a7c]">Sin cambios registrados para esta pieza.</p>}
          {sessions.map((session, sessionIndex) => <details key={session.key} className="rounded-lg border border-[#e6e4ee] bg-white p-2.5" open={sessionIndex === 0} data-testid="tooth-evolution-session">
            <summary className="cursor-pointer font-semibold text-[#473a6d]">
              {shown(session.day)}{session.events.length > 1 ? <span className="ml-2 text-xs font-normal text-[#6b6a7c]">{session.events.length} registros de la misma atención</span> : null}
            </summary>
            <ul className="mt-2 space-y-2">
          {session.events.map((event) => {
            const editable = editableIds.includes(event.id);
            if (editingEvent === event.id) {
              return (
                <li key={event.id} className="space-y-2 rounded-lg border border-[#9d93c4] bg-[#f7f6fa] p-2.5">
                  <label className="block text-xs">Fecha<input type="date" max={today} value={eventDraft.clinicalDate} onChange={(e) => setEventDraft({ ...eventDraft, clinicalDate: e.target.value })} className={`${inputClass} ml-2`} /></label>
                  <label className="block text-xs">Hito<input value={eventDraft.title} maxLength={180} onChange={(e) => setEventDraft({ ...eventDraft, title: e.target.value })} className={`${inputClass} mt-1 w-full`} /></label>
                  <label className="block text-xs">Detalle<input value={eventDraft.detail} maxLength={400} onChange={(e) => setEventDraft({ ...eventDraft, detail: e.target.value })} className={`${inputClass} mt-1 w-full`} /></label>
                  <div className="flex gap-3 text-xs font-semibold">
                    <button type="button" disabled={busy || !eventDraft.title.trim()} className="text-[#473a6d] underline disabled:opacity-50" onClick={async () => { if (await run(() => onEditEvent!(tooth, event.id, eventDraft))) setEditingEvent(null); }}>Guardar</button>
                    <button type="button" className="text-[#615f73] underline" onClick={() => setEditingEvent(null)}>Cancelar</button>
                  </div>
                </li>
              );
            }
            return (
              <li key={event.id} className="rounded-lg border border-[#e6e4ee] p-2.5">
                <span className="font-semibold text-[#473a6d]">{event.title}</span>
                {event.detail ? <span className="text-[#615f73]"> — {event.detail}</span> : null}
                {event.manual ? <span className="ml-2 text-xs text-[#6b6a7c]">(manual)</span> : null}
                {editable && onEditEvent ? <button type="button" className="ml-3 text-xs font-semibold text-[#473a6d] underline" aria-label={`Editar hito ${event.title}`} onClick={() => { setEditingEvent(event.id); setEventDraft({ title: event.title, detail: event.detail, clinicalDate: event.day }); }}>Editar</button> : null}
                {editable && onDeleteEvent ? <button type="button" className="ml-3 text-xs font-semibold text-rose-700 underline" aria-label={`Eliminar hito ${event.title}`} onClick={() => run(() => onDeleteEvent(tooth, event.id, event.title))}>Eliminar</button> : null}
              </li>
            );
          })}
            </ul>
          </details>)}
        </div>
      )}
      {mode === "periodontograma" && (
        measured.length === 0 ? <p className="mt-3 text-sm text-[#6b6a7c]">Sin sondaje registrado para esta pieza.</p> : (
          <div className="mt-3 space-y-3">
            {measured.map((row, index) => {
              const before = index > 0 ? measured[index - 1].data : undefined;
              const editing = editingExam === row.exam.id && readingDraft;
              return <article key={row.exam.id} className="min-w-0 space-y-3 rounded-xl border border-[#e6e4ee] bg-white p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <label className="min-w-0 text-xs font-semibold text-[#615f73]">Fecha del examen
                    {editing ? <input type="date" max={today} aria-label="Fecha del examen" value={examDate} onChange={e => setExamDate(e.target.value)} className={`${inputClass} mt-1 block w-full`} /> : <span className="mt-1 block text-sm text-[#473a6d]">{shown(row.day)}</span>}
                  </label>
                  <div className="grid min-w-0 grid-cols-2 gap-2 text-xs sm:min-w-[16rem]">
                    <label className="font-semibold text-[#615f73]">Movilidad{editing ? <select aria-label="Movilidad" value={readingDraft.mobility} onChange={e => setReadingDraft({ ...readingDraft, mobility: e.target.value })} className={`${inputClass} mt-1 w-full`}>{MOBILITY.map(v => <option key={v} value={v}>{v || "–"}</option>)}</select> : <span className="mt-1 block text-sm text-[#35343f]">{row.data.mobility || "–"}</span>}</label>
                    <label className="font-semibold text-[#615f73]">Furcación{editing ? <select aria-label="Furcación" value={readingDraft.furcation} onChange={e => setReadingDraft({ ...readingDraft, furcation: e.target.value })} className={`${inputClass} mt-1 w-full`}>{FURCATION.map(v => <option key={v} value={v}>{v || "–"}</option>)}</select> : <span className="mt-1 block text-sm text-[#35343f]">{row.data.furcation || "–"}</span>}</label>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                  {sites.map(site => {
                    const now = editing ? readingDraft.sites[site] : row.data.sites[site];
                    const prev = before?.sites[site];
                    const depth = now?.depth;
                    const delta = !editing && depth != null && prev?.depth != null ? depth - prev.depth : null;
                    return <div key={site} className="min-w-0 rounded-lg border border-[#eeeaf4] bg-[#faf9fc] p-2">
                      <strong className="block text-xs text-[#615f73]">{site}</strong>
                      {editing ? <>
                        <input type="number" min={0} max={15} aria-label={`Sondaje ${site}`} value={depth ?? ""} onChange={e => patchSite(site, { depth: e.target.value === "" ? null : Math.max(0, Math.min(15, Math.round(Number(e.target.value)))) })} className={`${inputClass} mt-1 w-full min-w-0 px-2`} />
                        <label className="mt-2 flex min-h-8 items-center gap-1 text-xs"><input type="checkbox" aria-label={`Sangrado ${site}`} checked={Boolean(now?.bleeding)} onChange={e => patchSite(site, { bleeding: e.target.checked })} />Sangrado</label>
                      </> : <>
                        <p className={`mt-1 font-semibold ${depth != null && depth >= 6 ? "text-rose-800" : depth != null && depth >= 4 ? "text-amber-800" : "text-[#35343f]"}`}>{depth == null ? "–" : depth}{now?.bleeding ? " · S" : ""}</p>
                        {delta ? <span className={`text-xs ${delta > 0 ? "text-rose-700" : "text-emerald-700"}`}>{delta > 0 ? `+${delta}` : delta} vs. anterior</span> : null}
                      </>}
                    </div>;
                  })}
                </div>
                {(onDeleteReading || onEditReading) && <div className="flex flex-wrap gap-x-3 gap-y-2 text-sm font-semibold">
                  {editing ? <>
                    <button type="button" disabled={busy} className="text-[#473a6d] underline disabled:opacity-50" onClick={async () => { if (await run(() => onEditReading!(tooth, row.exam.id, readingDraft, examDate && examDate !== row.day ? examDate : ""))) { setEditingExam(null); setReadingDraft(null); } }}>Guardar</button>
                    <button type="button" className="text-[#615f73] underline" onClick={() => { setEditingExam(null); setReadingDraft(null); }}>Cancelar</button>
                  </> : <>
                    {onEditReading ? <button type="button" className="text-[#473a6d] underline" aria-label={`Editar medición del ${shown(row.day)}`} onClick={() => { setEditingExam(row.exam.id); setReadingDraft(structuredClone(row.data)); setExamDate(row.day); }}>Editar</button> : null}
                    {onDeleteReading ? <button type="button" className="text-rose-700 underline" aria-label={`Eliminar medición del ${shown(row.day)}`} onClick={() => run(() => onDeleteReading(tooth, row.exam.id, shown(row.day)))}>Eliminar</button> : null}
                  </>}
                </div>}
              </article>;
            })}
            <p className="text-xs text-[#615f73]">Profundidad de sondaje en mm; · S = sangrado; +/− = cambio respecto del examen anterior. Cambiar la fecha mueve todo el examen.</p>
          </div>
        )
      )}
    </section>
  );
}
