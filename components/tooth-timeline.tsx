"use client";
import { chileDay } from "@/lib/chile-day";
import { useState } from "react";
import { PERIO_SITES, formatFdi, type ClinicalImage, type PerioExam, type PerioReading, type PerioSiteKey, type PerioTooth, type ToothHistoryEvent } from "@/app/clinical-data";
import { toothHistoryFeed } from "@/lib/tooth-history-feed";

const dayOf = (iso?: string, fallback = "") => iso ? chileDay(iso) : chileDay(fallback);
/** Hitos antiguos guardaron la causa de ausencia en inglés («other»): se muestra en español. */
const spanishTitle = (title: string) => title.replace(/^(Causa de ausencia: )(caries|other|unknown)$/, (_, head: string, value: string) => head + (value === "caries" ? "caries" : value === "other" ? "otra causa" : "sin registrar"));
const shown = (day: string) => (day ? day.split("-").reverse().join("-") : "sin fecha");
const MOBILITY = ["", "I", "II", "III"];
const FURCATION = ["", "I", "II", "III"];
const inputClass = "rounded-md border border-[#ddd4cd] bg-white px-2 py-1 text-sm";

type EventFields = { title: string; detail: string; clinicalDate: string };

/** Evolución de una pieza en el tiempo: hitos del odontograma y sondaje por sitio, con variación entre exámenes y edición por fecha. */
export function ToothTimeline({ tooth, history, images = [], through, exams, mode, editableIds = [], onDeleteEvent, onEditEvent, onDeleteReading, onEditReading }: {
  tooth: number; history: ToothHistoryEvent[]; images?: ClinicalImage[]; through?: string; exams: PerioExam[]; mode: "odontograma" | "periodontograma"; editableIds?: string[];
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

  const sessions = toothHistoryFeed(tooth, history, images, through);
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
    <section className="rounded-xl border border-[#e9e0d8] bg-white p-4" aria-label={`Evolución de la pieza ${formatFdi(tooth)}`} data-testid="tooth-timeline">
      <h4 className="font-semibold">Evolución de la pieza FDI {formatFdi(tooth)}</h4>
      {message ? <p role="alert" className="mt-2 text-sm text-rose-700">{message}</p> : null}
      {mode === "odontograma" && (
        <div className="mt-3 space-y-2 text-sm text-[#4b3f5e]">
          {sessions.length === 0 && <p className="text-[#6e6b7b]">Sin hitos ni imágenes asignadas a esta pieza.</p>}
          {sessions.map((session, sessionIndex) => <details key={session.key} className="rounded-lg border border-[#efe9e3] bg-white p-2.5" open={sessionIndex === 0} data-testid="tooth-evolution-session">
            <summary className="cursor-pointer font-semibold text-[#594775]">
              {shown(session.day)}{session.items.length > 1 ? <span className="ml-2 text-xs font-normal text-[#6e6b7b]">{session.items.length} registros de la misma fecha</span> : null}
            </summary>
            <ul className="mt-2 space-y-2">
          {session.items.map((item) => {
            if (item.kind === "image") {
              const image = item.image;
              return <li key={item.key} className="min-w-0 rounded-lg border border-[#efe9e3] p-2.5" data-testid="tooth-history-image">
                <a href={image.url} target="_blank" rel="noopener noreferrer" className="flex min-w-0 items-center gap-3 text-[#594775] underline">
                  {image.contentType.startsWith("image/") ? <img src={image.url} alt="" loading="lazy" className="size-12 shrink-0 rounded-md bg-[#f8f2ed] object-cover" /> : <span className="flex size-12 shrink-0 items-center justify-center rounded-md bg-[#f8f2ed] text-xs no-underline">{image.contentType === "application/pdf" ? "PDF" : "Archivo"}</span>}
                  <span className="min-w-0 break-words"><strong className="block text-sm">{image.kind}</strong><span className="block text-xs">{image.name}</span></span>
                </a>
                {image.note && <p className="mt-1 break-words text-xs text-[#646072]">{image.note}</p>}
              </li>;
            }
            const event = { id: item.event.id, day: item.day, title: spanishTitle(item.event.title || item.event.eventType), detail: item.event.detail || "", manual: item.event.source === "manual" };
            const editable = editableIds.includes(event.id);
            if (editingEvent === event.id) {
              return (
                <li key={event.id} className="space-y-2 rounded-lg border border-[#a29cbb] bg-[#fbf8f5] p-2.5">
                  <label className="block text-xs">Fecha<input type="date" max={today} value={eventDraft.clinicalDate} onChange={(e) => setEventDraft({ ...eventDraft, clinicalDate: e.target.value })} className={`${inputClass} ml-2`} /></label>
                  <label className="block text-xs">Hito<input value={eventDraft.title} maxLength={180} onChange={(e) => setEventDraft({ ...eventDraft, title: e.target.value })} className={`${inputClass} mt-1 w-full`} /></label>
                  <label className="block text-xs">Detalle<input value={eventDraft.detail} maxLength={400} onChange={(e) => setEventDraft({ ...eventDraft, detail: e.target.value })} className={`${inputClass} mt-1 w-full`} /></label>
                  <div className="flex gap-3 text-xs font-semibold">
                    <button type="button" disabled={busy || !eventDraft.title.trim()} className="text-[#594775] underline disabled:opacity-50" onClick={async () => { if (await run(() => onEditEvent!(tooth, event.id, eventDraft))) setEditingEvent(null); }}>Guardar</button>
                    <button type="button" className="text-[#646072] underline" onClick={() => setEditingEvent(null)}>Cancelar</button>
                  </div>
                </li>
              );
            }
            return (
              <li key={event.id} className="rounded-lg border border-[#efe9e3] p-2.5">
                <span className="font-semibold text-[#594775]">{event.title}</span>
                {event.detail ? <span className="text-[#646072]"> — {event.detail}</span> : null}
                {event.manual ? <span className="ml-2 text-xs text-[#6e6b7b]">(manual)</span> : null}
                {editable && onEditEvent ? <button type="button" className="ml-3 text-xs font-semibold text-[#594775] underline" aria-label={`Editar hito ${event.title}`} onClick={() => { setEditingEvent(event.id); setEventDraft({ title: event.title, detail: event.detail, clinicalDate: event.day }); }}>Editar</button> : null}
                {editable && onDeleteEvent ? <button type="button" className="ml-3 text-xs font-semibold text-rose-700 underline" aria-label={`Eliminar hito ${event.title}`} onClick={() => run(() => onDeleteEvent(tooth, event.id, event.title))}>Eliminar</button> : null}
              </li>
            );
          })}
            </ul>
          </details>)}
        </div>
      )}
      {mode === "periodontograma" && (
        measured.length === 0 ? <p className="mt-3 text-sm text-[#6e6b7b]">Sin sondaje registrado para esta pieza.</p> : (
          <div className="mt-3 space-y-3">
            {measured.map((row, index) => {
              const before = index > 0 ? measured[index - 1].data : undefined;
              const editing = editingExam === row.exam.id && readingDraft;
              return <article key={row.exam.id} className="min-w-0 space-y-3 rounded-xl border border-[#efe9e3] bg-white p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <label className="min-w-0 text-xs font-semibold text-[#646072]">Fecha del examen
                    {editing ? <input type="date" max={today} aria-label="Fecha del examen" value={examDate} onChange={e => setExamDate(e.target.value)} className={`${inputClass} mt-1 block w-full`} /> : <span className="mt-1 block text-sm text-[#594775]">{shown(row.day)}</span>}
                  </label>
                  <div className="grid min-w-0 grid-cols-2 gap-2 text-xs sm:min-w-[16rem]">
                    <label className="font-semibold text-[#646072]">Movilidad{editing ? <select aria-label="Movilidad" value={readingDraft.mobility} onChange={e => setReadingDraft({ ...readingDraft, mobility: e.target.value })} className={`${inputClass} mt-1 w-full`}>{MOBILITY.map(v => <option key={v} value={v}>{v || "–"}</option>)}</select> : <span className="mt-1 block text-sm text-[#37353e]">{row.data.mobility || "–"}</span>}</label>
                    <label className="font-semibold text-[#646072]">Furcación{editing ? <select aria-label="Furcación" value={readingDraft.furcation} onChange={e => setReadingDraft({ ...readingDraft, furcation: e.target.value })} className={`${inputClass} mt-1 w-full`}>{FURCATION.map(v => <option key={v} value={v}>{v || "–"}</option>)}</select> : <span className="mt-1 block text-sm text-[#37353e]">{row.data.furcation || "–"}</span>}</label>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                  {sites.map(site => {
                    const now = editing ? readingDraft.sites[site] : row.data.sites[site];
                    const prev = before?.sites[site];
                    const depth = now?.depth;
                    const delta = !editing && depth != null && prev?.depth != null ? depth - prev.depth : null;
                    return <div key={site} className="min-w-0 rounded-lg border border-[#f6efe8] bg-[#fdfaf8] p-2">
                      <strong className="block text-xs text-[#646072]">{site}</strong>
                      {editing ? <>
                        <input type="number" min={0} max={15} aria-label={`Sondaje ${site}`} value={depth ?? ""} onChange={e => patchSite(site, { depth: e.target.value === "" ? null : Math.max(0, Math.min(15, Math.round(Number(e.target.value)))) })} className={`${inputClass} mt-1 w-full min-w-0 px-2`} />
                        <label className="mt-2 flex min-h-8 items-center gap-1 text-xs"><input type="checkbox" aria-label={`Sangrado ${site}`} checked={Boolean(now?.bleeding)} onChange={e => patchSite(site, { bleeding: e.target.checked })} />Sangrado</label>
                      </> : <>
                        <p className={`mt-1 font-semibold ${depth != null && depth >= 6 ? "text-rose-800" : depth != null && depth >= 4 ? "text-amber-800" : "text-[#37353e]"}`}>{depth == null ? "–" : depth}{now?.bleeding ? " · S" : ""}</p>
                        {delta ? <span className={`text-xs ${delta > 0 ? "text-rose-700" : "text-emerald-700"}`}>{delta > 0 ? `+${delta}` : delta} vs. anterior</span> : null}
                      </>}
                    </div>;
                  })}
                </div>
                {(onDeleteReading || onEditReading) && <div className="flex flex-wrap gap-x-3 gap-y-2 text-sm font-semibold">
                  {editing ? <>
                    <button type="button" disabled={busy} className="text-[#594775] underline disabled:opacity-50" onClick={async () => { if (await run(() => onEditReading!(tooth, row.exam.id, readingDraft, examDate && examDate !== row.day ? examDate : ""))) { setEditingExam(null); setReadingDraft(null); } }}>Guardar</button>
                    <button type="button" className="text-[#646072] underline" onClick={() => { setEditingExam(null); setReadingDraft(null); }}>Cancelar</button>
                  </> : <>
                    {onEditReading ? <button type="button" className="text-[#594775] underline" aria-label={`Editar medición del ${shown(row.day)}`} onClick={() => { setEditingExam(row.exam.id); setReadingDraft(structuredClone(row.data)); setExamDate(row.day); }}>Editar</button> : null}
                    {onDeleteReading ? <button type="button" className="text-rose-700 underline" aria-label={`Eliminar medición del ${shown(row.day)}`} onClick={() => run(() => onDeleteReading(tooth, row.exam.id, shown(row.day)))}>Eliminar</button> : null}
                  </>}
                </div>}
              </article>;
            })}
            <p className="text-xs text-[#646072]">Profundidad de sondaje en mm; · S = sangrado; +/− = cambio respecto del examen anterior. Cambiar la fecha mueve todo el examen.</p>
          </div>
        )
      )}
    </section>
  );
}
