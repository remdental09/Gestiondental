"use client";
/* eslint-disable @next/next/no-img-element -- Las imágenes clínicas son rutas autenticadas que se cargan con la sesión del navegador. */
/**
 * Ventana de un implante (hoja que sube desde abajo en el teléfono): todo lo de ese implante está aquí, en dos secciones
 * (etapas, cada una con lo que se usó en ella, e imágenes). La etapa elegida se abre como un lienzo hacia el costado: en
 * pantallas anchas junto a la lista; en el teléfono entra por el lado, con las demás etapas arriba.
 * Se pasa de un implante a otro deslizando o con las flechas.
 * Nada cambia sin un toque del profesional; quitar una marca y descartar lo escrito piden confirmación.
 */
import { escapeTaken } from "@/lib/android-back";
import { CameraButton } from "@/components/camera-button";
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode, type TouchEvent } from "react";
import { createPortal } from "react-dom";
import { Camera, ChevronLeft, ChevronRight, Circle, CircleCheck, CircleDot, ImagePlus, Trash2, X } from "lucide-react";
import type { ClinicalImage } from "@/app/clinical-data";
import { thumbUrl } from "@/lib/image-compress";
import { pieceSummary, stagePieces, type Piece } from "@/lib/implant-pieces";
import { StageDictation } from "@/components/stage-dictation";
import { EvolutionHistory, type EvolutionHistoryNote } from "@/components/evolution-history";
import type { OdontogramData } from "@/app/clinical-data";
import { addedStageNote, MAX_STAGE_NOTE, PERI_IMPLANT_SITES, PHASE_DESCRIPTIONS, connectionText, implantSize, phaseLabel, stageMarks, stageOptions, stageSequenceWarning, type Implant, type PeriImplantAssessmentRecord, type PeriImplantSite, type RecordedPhase, type StageChange } from "@/lib/implants";

const dayLabel = (iso: string) => iso ? iso.split("-").reverse().join("-") : "sin fecha";

/** Recuadro pequeño que identifica el implante: marca, medidas y tipo de conexión. Lo que falta se dice, no se supone. */
export function ImplantIdBox({ item, extra = "" }: { item: Implant; extra?: string }) {
  return <span className="block min-w-0 rounded-xl border border-[#dcd7ea] bg-[#f7f5fb] px-3 py-2" data-testid="implant-id-box">
    <span className="block break-words text-sm font-semibold text-[#2b2540]">{[item.brand, item.system].filter(Boolean).join(" · ") || "Marca sin registrar"}</span>
    <span className="block break-words text-sm text-[#473a6d]">{implantSize(item) || "Medidas sin registrar"} · {connectionText(item.connection) || "Conexión sin registrar"}</span>
    {extra && <span className="block break-words text-xs text-[#615f73]">{extra}</span>}
  </span>;
}

/**
 * Las etapas del implante, cada una con lo que se usó en ella y su fecha. Tocar una abre su pantalla;
 * la actual es la más avanzada marcada.
 */
export function StageList({ item, pieces, open, onOpen }: { item: Implant; pieces: readonly Piece[]; open?: RecordedPhase; onOpen: (phase: RecordedPhase) => void }) {
  const marks = stageMarks(item.history, item.phase, item.placedOn);
  const stages = stageOptions(listedStages(item, pieces, marks));
  return <div data-testid="implant-stages">
    <p className="text-sm text-[#615f73]">Toca una etapa para anotar lo que usaste y su fecha.</p>
    <ol className="mt-1 divide-y divide-[#ebe9f2]">{stages.map(phase => {
      const day = marks[phase.id], marked = day !== undefined, current = item.phase === phase.id;
      const installed = phase.id === "cirugia" ? item.placedOn : "";
      const images = item.images.filter(image => image.stage === phase.id).length;
      const summary = [pieceSummary(stagePieces(pieces, item, phase.id)), images && (images === 1 ? "1 imagen" : `${images} imágenes`), item.stageNotes[phase.id] && "nota"].filter(Boolean).join(" · ");
      const Icon = current ? CircleDot : marked ? CircleCheck : Circle;
      return <li key={phase.id}>
        <button type="button" onClick={() => onOpen(phase.id)} data-testid={`implant-stage-${phase.id}`} data-state={current ? "actual" : marked ? "marcada" : "sin-marcar"} aria-current={open === phase.id ? "true" : undefined}
          className={`flex min-h-14 w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-base ${open === phase.id ? "bg-[#ece8f5]" : "hover:bg-[#f7f5fb]"} ${current ? "text-[#473a6d]" : "text-[#2b2540]"}`}>
          <Icon className={`size-5 shrink-0 ${marked ? "text-[#473a6d]" : "text-[#b4b0c4]"}`} aria-hidden="true"/>
          <span className="min-w-0 flex-1">
            <span className={`block ${current ? "font-semibold" : ""}`}>{phase.label}{current && " (actual)"}</span>
            {summary && <span className="block break-words text-sm text-[#615f73]" data-testid="implant-stage-summary">{summary}</span>}
          </span>
          <span className={`shrink-0 text-right text-sm ${marked ? "text-[#615f73]" : "text-[#8a879b]"}`}>{marked ? dayLabel(day) : installed ? `instalado ${dayLabel(installed)}` : ""}</span>
          <ChevronRight className="size-4 shrink-0 text-[#8a879b]" aria-hidden="true"/>
        </button>
      </li>;
    })}</ol>
  </div>;
}

/** En el teléfono el lienzo ocupa el ancho: las demás etapas quedan arriba, a un toque. */
export function StageStrip({ item, pieces, open, onOpen }: { item: Implant; pieces: readonly Piece[]; open: RecordedPhase; onOpen: (phase: RecordedPhase) => void }) {
  const marks = stageMarks(item.history, item.phase, item.placedOn);
  const box = useRef<HTMLDivElement | null>(null);
  // Solo se mueve la tira (nunca la ventana) para que la etapa abierta quede a la vista.
  useEffect(() => {
    const strip = box.current, chosen = strip?.querySelector<HTMLElement>('[aria-current="true"]');
    if (strip && chosen) strip.scrollLeft = chosen.offsetLeft - (strip.clientWidth - chosen.offsetWidth) / 2;
  }, [open]);
  return <div ref={box} data-nostep className="relative -mx-4 flex touch-pan-x gap-2 overflow-x-auto px-4 pb-2 md:hidden" role="group" aria-label="Etapas del implante" data-testid="implant-stage-strip">
    {stageOptions(listedStages(item, pieces, marks)).map(phase => <button key={phase.id} type="button" onClick={() => onOpen(phase.id)} aria-current={open === phase.id ? "true" : undefined} data-testid={`implant-chip-${phase.id}`}
      className={`inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full border px-3 text-sm font-semibold ${open === phase.id ? "border-[#473a6d] bg-[#473a6d] text-white" : "border-[#d8d5e4] bg-white text-[#473a6d]"}`}>
      {marks[phase.id] !== undefined && <CircleCheck className="size-4" aria-hidden="true"/>}{phase.label}
    </button>)}
  </div>;
}

type PeriDraft = { date: string; sites: Record<PeriImplantSite, { probingDepth: string; mucosalMargin: string; bleeding: string; suppuration: string }>; keratinizedWidth: string; plaque: string; note: string };
type PeriAssessmentInput = { date: string; sites: PeriDraft["sites"]; keratinizedWidth: string; plaque: string; note: string };
const emptyPeriDraft = (date: string): PeriDraft => ({ date, sites: Object.fromEntries(PERI_IMPLANT_SITES.map(site => [site, { probingDepth: "", mucosalMargin: "", bleeding: "", suppuration: "" }])) as PeriDraft["sites"], keratinizedWidth: "", plaque: "", note: "" });
const periSiteLabel: Record<PeriImplantSite, string> = { mv: "MV", v: "V", dv: "DV", ml: "ML", l: "L", dl: "DL" };
const yesNo = (value: boolean | null) => value === null ? "Sin registrar" : value ? "Sí" : "No";

/** Examen periimplantario fechado, con datos por sitio y sin cálculo diagnóstico. */
export function PeriImplantAssessmentEditor({ today, assessments, busy, onSave }: {
  today: string; assessments: PeriImplantAssessmentRecord[]; busy: boolean;
  onSave: (input: PeriAssessmentInput) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState(() => emptyPeriDraft(today));
  const [saving, setSaving] = useState(false);
  const updateSite = (site: PeriImplantSite, key: keyof PeriDraft["sites"][PeriImplantSite], value: string) => setDraft(previous => ({ ...previous, sites: { ...previous.sites, [site]: { ...previous.sites[site], [key]: value } } }));
  const select = (value: string, onChange: (value: string) => void, label: string) => <select value={value} onChange={event => onChange(event.target.value)} aria-label={label} className="min-h-11 w-full rounded-lg border border-[#d8d5e4] bg-white px-2 text-base"><option value="">—</option><option value="si">Sí</option><option value="no">No</option></select>;
  const submit = async () => {
    if (saving || busy) return;
    setSaving(true);
    try {
      const saved = await onSave({ date: draft.date, sites: draft.sites, keratinizedWidth: draft.keratinizedWidth, plaque: draft.plaque, note: draft.note });
      if (saved) setDraft(emptyPeriDraft(today));
    } finally { setSaving(false); }
  };
  const field = "min-h-11 w-full rounded-lg border border-[#d8d5e4] bg-white px-3 text-base";
  return <section className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3" data-testid="peri-implant-assessment">
    <div><h4 className="font-semibold text-[#2b2540]">Control periimplantario</h4><p className="text-sm text-[#615f73]">MV, V, DV, ML, L y DL: registra sondaje, margen mucoso con signo, sangrado y supuración por sitio. Indica el margen según la referencia clínica usada. La aplicación conserva las mediciones sin interpretarlas ni generar diagnósticos; una corrección se agrega como nuevo control.</p></div>
    <label className="block text-sm font-semibold">Fecha del control<input type="date" max={today} value={draft.date} onChange={event => setDraft(previous => ({ ...previous, date: event.target.value }))} className={`${field} mt-1 appearance-none`} data-testid="peri-implant-date"/></label>
    <div className="overflow-x-auto rounded-lg border border-[#d8d5e4] bg-white">
      <table className="min-w-[720px] w-full text-sm" data-testid="peri-implant-sites"><thead><tr className="border-b bg-[#f7f5fb] text-left"><th className="p-2">Sitio</th><th className="p-2">Sondaje (mm)</th><th className="p-2">Margen mucoso (mm, con signo)</th><th className="p-2">Sangrado</th><th className="p-2">Supuración</th></tr></thead>
        <tbody>{PERI_IMPLANT_SITES.map(site => <tr key={site} className="border-b last:border-0"><th scope="row" className="p-2 font-semibold">{periSiteLabel[site]}</th>
          <td className="p-1"><input inputMode="decimal" aria-label={`Sondaje ${periSiteLabel[site]}`} value={draft.sites[site].probingDepth} onChange={event => updateSite(site, "probingDepth", event.target.value)} className={field}/></td>
          <td className="p-1"><input inputMode="decimal" aria-label={`Margen mucoso ${periSiteLabel[site]}`} value={draft.sites[site].mucosalMargin} onChange={event => updateSite(site, "mucosalMargin", event.target.value)} className={field}/></td>
          <td className="p-1">{select(draft.sites[site].bleeding, value => updateSite(site, "bleeding", value), `Sangrado ${periSiteLabel[site]}`)}</td>
          <td className="p-1">{select(draft.sites[site].suppuration, value => updateSite(site, "suppuration", value), `Supuración ${periSiteLabel[site]}`)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label className="text-sm font-semibold">Ancho de mucosa queratinizada (mm)<input inputMode="decimal" value={draft.keratinizedWidth} onChange={event => setDraft(previous => ({ ...previous, keratinizedWidth: event.target.value }))} className={`${field} mt-1`}/></label>
      <label className="text-sm font-semibold">Placa visible{select(draft.plaque, value => setDraft(previous => ({ ...previous, plaque: value })), "Placa visible")}</label>
    </div>
    <label className="block text-sm font-semibold">Observaciones<textarea rows={2} maxLength={1000} value={draft.note} onChange={event => setDraft(previous => ({ ...previous, note: event.target.value }))} className="mt-1 w-full rounded-lg border border-[#d8d5e4] bg-white px-3 py-2 text-base"/></label>
    <button type="button" onClick={() => void submit()} disabled={busy || saving} className="min-h-11 w-full rounded-xl bg-[#473a6d] px-4 text-sm font-semibold text-white disabled:opacity-50" data-testid="peri-implant-save">{saving || busy ? "Guardando…" : "Guardar control periimplantario"}</button>
    {assessments.length > 0 && <div className="space-y-2" data-testid="peri-implant-history"><h5 className="font-semibold">Controles registrados</h5>{assessments.map(record => <details key={record.id} className="rounded-lg border border-[#d8d5e4] bg-white p-2">
      <summary className="min-h-10 cursor-pointer py-2 text-sm font-semibold">{record.date ? dayLabel(record.date) : "Fecha no consignada"}{record.keratinizedWidth !== null ? ` · mucosa queratinizada ${record.keratinizedWidth} mm` : ""}</summary>
      <div className="overflow-x-auto"><table className="min-w-[680px] w-full text-xs"><thead><tr><th className="p-1 text-left">Sitio</th><th className="p-1 text-left">Sondaje</th><th className="p-1 text-left">Margen mucoso</th><th className="p-1 text-left">Sangrado</th><th className="p-1 text-left">Supuración</th></tr></thead><tbody>{PERI_IMPLANT_SITES.map(site => { const value = record.sites[site]; return <tr key={site}><th className="p-1 text-left">{periSiteLabel[site]}</th><td className="p-1">{value.probingDepth ?? "—"}</td><td className="p-1">{value.mucosalMargin ?? "—"}</td><td className="p-1">{yesNo(value.bleeding)}</td><td className="p-1">{yesNo(value.suppuration)}</td></tr>; })}</tbody></table></div>
      <p className="mt-1 text-xs">Placa visible: {yesNo(record.plaque)}{record.note ? ` · ${record.note}` : ""}</p>
    </details>)}</div>}
  </section>;
}

/** Una etapa retirada se sigue mostrando si está marcada o tiene algo anotado. */
function listedStages(item: Implant, pieces: readonly Piece[], marks: Partial<Record<RecordedPhase, string>>): string[] {
  return [...Object.keys(marks), ...Object.keys(item.stageNotes), ...item.images.flatMap(image => image.stage ?? []),
    ...pieces.filter(piece => piece.implantId === item.id).map(piece => piece.stage)];
}

/**
 * Lo que se está escribiendo en la pantalla de una etapa; null = sin tocar.
 * `note`: no es la nota acumulada de la etapa (esa es evolución, fechada, y se ve abajo con `EvolutionHistory`) sino
 * solo lo nuevo que se está por agregar ahora mismo; se guarda y se agrega como una evolución más, nunca reemplaza.
 */
export type StageEdit = {
  phase: RecordedPhase; date: string | null; eventDate: string | null; note: string | null;
  /** Lo que estaba guardado cuando se empezó a escribir: si cambió en otro lado, se muestra y no se pisa solo. */
  dateFrom?: string | null; noteFrom?: string;
  /** Imágenes pegadas en esta etapa que esperan que se diga qué son. */
  pasted?: File[];
};

/** Fecha que muestra una etapa: la escrita, la guardada o la que se propone (hoy; en cirugía, la de instalación si está). */
export function stageDate(item: Implant, edit: StageEdit, today: string): string {
  return edit.date ?? stageMarks(item.history, item.phase, item.placedOn)[edit.phase] ?? (edit.phase === "cirugia" && item.placedOn ? item.placedOn : today);
}

/** ¿Queda una fecha escrita, algo sin agregar a la evolución o una imagen pegada sin guardar? */
export function stagePending(item: Implant, edit: StageEdit | null, today: string): boolean {
  if (!edit) return false;
  const shown = stageMarks(item.history, item.phase, item.placedOn)[edit.phase] ?? stageDate(item, { ...edit, date: null }, today);
  return !!edit.pasted?.length || (edit.note !== null && edit.note.trim() !== "") || (edit.date !== null && edit.date !== shown);
}

/**
 * Pantalla de una etapa: su fecha, lo que se usó (lo pone quien la contiene), sus imágenes y su nota.
 * Nada es obligatorio; anotar algo nuevo marca la etapa.
 */
export function StagePage({ item, edit, today, busy, images, evolutions, allEvolutions, odontogram, evolutionRail, onSyncOdontogram, onEditEvolution, onAnnulEvolution, onEdit, onBack, onChange, onNote, onImages, onOpenImage, onRemoveImage, children }: {
  item: Implant; edit: StageEdit; today: string; busy: boolean;
  images: ClinicalImage[];
  /** Las evoluciones que esta etapa compiló hasta ahora (solo las de esta fase), para mostrarlas como su historia. */
  evolutions: EvolutionHistoryNote[];
  /** Las de todo el implante (todas sus fases), para resolver «reemplaza a» entre ellas. */
  allEvolutions: EvolutionHistoryNote[];
  odontogram: OdontogramData;
  /** Misma barra de accesos directos que usa la evolución general. */
  evolutionRail?: (note: EvolutionHistoryNote, latest: boolean) => ReactNode;
  onSyncOdontogram: (note: EvolutionHistoryNote) => void | Promise<void>;
  onEditEvolution?: (note: EvolutionHistoryNote, title: string, body: string) => Promise<void>;
  onAnnulEvolution: (note: EvolutionHistoryNote) => void;
  onEdit: (change: Partial<StageEdit>) => void;
  onBack: () => void;
  /** Devuelve true si quedó guardado. */
  onChange: (change: StageChange) => Promise<boolean>;
  /** Agrega lo escrito en `edit.note` como una evolución más (nunca reemplaza lo ya guardado). */
  onNote: () => void;
  onImages: (files: File[], view: "Radiografía" | "Foto clínica") => void;
  onOpenImage: (image: ClinicalImage) => void;
  onRemoveImage: (id: number) => void;
  children: ReactNode;
}) {
  const marks = stageMarks(item.history, item.phase, item.placedOn);
  const day = marks[edit.phase], marked = day !== undefined, label = phaseLabel(edit.phase);
  const sequenceWarning = stageSequenceWarning(edit.phase, marks, item.treatmentPlan);
  const date = stageDate(item, edit, today), installed = edit.phase === "cirugia" ? item.placedOn : "";
  /** Lo que se está por agregar ahora (no la nota acumulada: esa se ve abajo, fechada, como evolución). */
  const draftAddition = edit.note ?? "";
  const saved = item.stageNotes[edit.phase] ?? "";
  // Si mientras se escribía, se agregó algo en otro lado, lo guardado ya no coincide con lo que vio el profesional al empezar.
  const noteStale = edit.note !== null && edit.noteFrom !== undefined && edit.noteFrom !== saved;
  const dateConflict = edit.date !== null && edit.dateFrom !== undefined && edit.dateFrom !== (day ?? null) && edit.date !== day;
  const mine = item.images.filter(image => image.stage === edit.phase);
  const radiograph = useRef<HTMLInputElement | null>(null);
  const clinical = useRef<HTMLInputElement | null>(null);
  const noteBox = useRef<HTMLTextAreaElement | null>(null);
  /** Cada dictado se suma a lo que se está por agregar; se guarda como una evolución más, nunca reemplaza lo ya escrito. */
  const insertDictation = (text: string) => {
    onEdit({ note: [draftAddition, text].filter(Boolean).join("\n\n"), ...(edit.note === null ? { noteFrom: saved } : {}) });
    requestAnimationFrame(() => { if (noteBox.current) noteBox.current.scrollTop = noteBox.current.scrollHeight; });
  };
  const save = async (change: StageChange) => { if (await onChange(change)) onEdit({ date: null }); };
  const remove = () => {
    const rest = stageOptions(Object.keys(marks)).filter(other => other.id !== edit.phase && marks[other.id] !== undefined).at(-1);
    const after = edit.phase !== item.phase ? "" : rest ? ` La etapa actual quedará en «${rest.label}».` : " El implante quedará sin etapa registrada.";
    const placed = installed ? ` También se borra la fecha de instalación (${dayLabel(installed)}).` : "";
    if (window.confirm(`¿Desea eliminar la marca de «${label}»?${after}${placed} Lo anotado en la etapa se conserva.`)) void save({ phase: edit.phase, was: day ?? null, remove: true });
  };
  const pick = (view: "Radiografía" | "Foto clínica") => (event: ChangeEvent<HTMLInputElement>) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length) onImages(files, view); };
  const action = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#473a6d] bg-white px-3 text-sm font-semibold text-[#473a6d] hover:bg-[#f3f1f7] disabled:opacity-50";

  return <div className="@container space-y-3" data-testid="implant-stage-page" data-stage={edit.phase}>
    <div className="flex flex-col md:flex-row-reverse md:items-center md:justify-between md:gap-3">
      <button type="button" onClick={onBack} className="-ml-1 inline-flex min-h-11 items-center gap-1 self-start text-sm font-semibold text-[#473a6d] md:ml-0 md:self-auto md:rounded-lg md:px-3 md:hover:bg-[#f3f1f7]" data-testid="implant-stage-back"><ChevronLeft className="size-5 md:hidden" aria-hidden="true"/><span className="md:hidden">Etapas</span><span className="max-md:hidden">Cerrar etapa</span></button>
      <h3 className="text-lg font-bold text-[#2b2540]" data-testid="implant-stage-title">{label}{item.phase === edit.phase && <span className="ml-2 text-sm font-semibold text-[#473a6d]">etapa actual</span>}</h3>
    </div>
    {PHASE_DESCRIPTIONS[edit.phase] && <p className="rounded-lg bg-[#f7f5fb] p-3 text-sm text-[#473a6d]">{PHASE_DESCRIPTIONS[edit.phase]}</p>}
    {sequenceWarning && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="status" data-testid="implant-sequence-warning">{sequenceWarning}</p>}
    {/* Con espacio suficiente: lo usado a un lado; imágenes y nota al otro, sin tener que bajar. */}
    <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2 @2xl:items-start" data-testid="stage-columns">
    <div className="@container min-w-0 space-y-4">
    <div className="space-y-2 rounded-xl bg-[#f3f1f7] p-3" data-testid="implant-stage-editor">
      <label className="block text-sm font-semibold text-[#473a6d]">{edit.phase === "cirugia" ? "Fecha de cirugía (instalación)" : `Fecha de ${label.toLocaleLowerCase("es")}`}
        <input type="date" max={today} value={date} onChange={e => onEdit({ date: e.target.value, ...(edit.date === null ? { dateFrom: day ?? null } : {}) })} className="mt-1 block min-h-11 w-full min-w-0 max-w-full appearance-none rounded-lg border border-[#d8d5e4] bg-white px-3 text-base font-normal text-[#2b2540]" data-testid="implant-stage-date"/></label>
      {!date && <p className="text-xs text-[#615f73]">Sin fecha: la etapa queda marcada sin día.</p>}
      {installed && marked && installed !== day && <button type="button" disabled={busy} onClick={() => void save({ phase: edit.phase, was: day, date: installed })} className="block min-h-11 text-left text-sm font-semibold text-[#473a6d] underline">La instalación dice {dayLabel(installed)}: usar esa fecha</button>}
      {dateConflict ? <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="alert" data-testid="stage-date-conflict">
        <p>Mientras escribías, esta etapa quedó guardada {marked ? (day ? `con fecha ${dayLabel(day)}` : "sin fecha") : "sin marca"}.</p>
        <button type="button" disabled={busy} className={`${action} w-full`} onClick={() => void save({ phase: edit.phase, was: day ?? null, date })}>Reemplazar con {date ? dayLabel(date) : "sin fecha"}</button>
        <button type="button" disabled={busy} className={`${action} w-full`} onClick={() => onEdit({ date: null })}>Dejar lo guardado</button>
      </div> : (!marked || date !== day) ? <button type="button" disabled={busy} onClick={() => void save({ phase: edit.phase, was: day ?? null, date })} data-testid="implant-stage-save"
        className="min-h-11 w-full rounded-xl bg-[#473a6d] px-4 text-sm font-semibold text-white hover:bg-[#3a2f5a] disabled:opacity-50">{marked ? "Guardar fecha" : "Marcar etapa"}</button>
        : <p className="text-xs text-[#615f73]">Etapa marcada.</p>}
    </div>

    {children}
    </div>

    <div className="@container min-w-0 space-y-4">
    <section className="space-y-2" data-testid="stage-images"><h4 className="font-semibold">Radiografías y fotos</h4>
      {mine.length > 0 && <ul className="grid grid-cols-2 gap-2">{mine.map(entry => {
        const image = images.find(found => found.id === entry.imageId);
        return <li key={entry.imageId} className="overflow-hidden rounded-xl border border-[#e6e4ee] bg-white">
          {image ? <button type="button" className="block h-24 w-full bg-[#1f1b30]" onClick={() => onOpenImage(image)} aria-label={`Abrir ${entry.view}`}><img src={thumbUrl(image.url)} loading="lazy" alt={`${entry.view}, ${label}, implante ${item.tooth}`} className="h-24 w-full object-contain"/></button> : <p className="flex h-24 items-center justify-center text-xs text-[#615f73]">Cargando…</p>}
          <div className="flex items-center justify-between gap-1 pl-2"><span className="truncate text-xs">{entry.view}</span><button type="button" disabled={busy} className="rounded-lg p-3 text-rose-800 hover:bg-rose-50" aria-label={`Eliminar imagen ${entry.view}`} onClick={() => onRemoveImage(entry.imageId)}><Trash2 className="size-4" aria-hidden="true"/></button></div>
        </li>;
      })}</ul>}
      {!!edit.pasted?.length && <div className="space-y-2 rounded-xl border border-[#473a6d] bg-[#f7f5fb] p-3" data-testid="stage-pasted" ref={node => node?.scrollIntoView({ block: "nearest" })}>
        <p className="text-sm font-semibold">{edit.pasted.length === 1 ? "Imagen pegada. ¿Qué es?" : `${edit.pasted.length} imágenes pegadas. ¿Qué son?`}</p>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={action} disabled={busy} onClick={() => onImages(edit.pasted!, "Radiografía")}>Radiografía</button>
          <button type="button" className={action} disabled={busy} onClick={() => onImages(edit.pasted!, "Foto clínica")}>Foto clínica</button>
        </div>
        <button type="button" disabled={busy} className="min-h-11 w-full text-sm font-semibold text-rose-800" onClick={() => onEdit({ pasted: undefined })}>No guardar</button>
      </div>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={action} disabled={busy} onClick={() => radiograph.current?.click()}><ImagePlus className="size-4" aria-hidden="true"/>Radiografía</button>
        <button type="button" className={action} disabled={busy} onClick={() => clinical.current?.click()}><Camera className="size-4" aria-hidden="true"/>Foto clínica</button>
        <input ref={radiograph} type="file" multiple accept="image/jpeg,image/png,image/webp" className="hidden" onChange={pick("Radiografía")} data-testid="stage-radiograph-input"/>
        <input ref={clinical} type="file" multiple accept="image/jpeg,image/png,image/webp" className="hidden" onChange={pick("Foto clínica")} data-testid="stage-photo-input"/>
        <CameraButton className={`${action} col-span-2`} disabled={busy} label="Tomar foto clínica" onPick={file => onImages([file], "Foto clínica")}/>
      </div>
    </section>

    <div className="space-y-2" data-testid="stage-note-compose">
      <h4 className="font-semibold">Evolución de esta etapa</h4>
      <label className="block text-sm font-semibold">Fecha de esta evolución
        <input type="date" max={today} value={edit.eventDate ?? today} onChange={e => onEdit({ eventDate: e.target.value })} className="mt-1 block min-h-11 w-full appearance-none rounded-lg border border-[#d8d5e4] bg-white px-3 text-base font-normal" data-testid="implant-evolution-date"/>
      </label>
      <StageDictation disabled={busy} onInsert={insertDictation} />
      <label htmlFor="stage-note-field" className="sr-only">Agregar a la evolución de esta etapa</label>
      <textarea id="stage-note-field" ref={noteBox} rows={4} value={draftAddition} maxLength={MAX_STAGE_NOTE} placeholder="Escribe o dicta lo nuevo de esta etapa…"
        onChange={e => onEdit({ note: e.target.value, ...(edit.note === null ? { noteFrom: saved } : {}) })} className="block w-full rounded-lg border border-[#d8d5e4] bg-white px-3 py-2 text-base font-normal" data-testid="stage-note"/>
      {noteStale ? <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="alert" data-testid="stage-note-conflict">
        <p>Mientras escribías, se agregó esto a la evolución de esta etapa:</p>
        <p className="whitespace-pre-wrap break-words rounded bg-white p-2">{addedStageNote(edit.noteFrom ?? "", saved)}</p>
        <button type="button" disabled={busy} className={`${action} w-full`} onClick={() => onEdit({ noteFrom: saved })}>Agregar lo mío después de eso</button>
        <button type="button" disabled={busy} className={`${action} w-full`} onClick={() => onEdit({ note: null, noteFrom: undefined })}>Descartar lo mío</button>
      </div> : draftAddition.trim() !== "" && <button type="button" disabled={busy} onClick={onNote} className="min-h-11 w-full rounded-xl bg-[#473a6d] px-4 text-sm font-semibold text-white hover:bg-[#3a2f5a] disabled:opacity-50" data-testid="stage-note-save">Agregar a la evolución</button>}
      {/* Lo anotado antes de que la etapa tuviera su propia evolución (no se migra: no hay fecha ni autor que inventarle). Solo lectura. */}
      {!evolutions.length && saved.trim() !== "" && <div className="space-y-1 rounded-lg border border-[#d8d5e4] bg-[#f3f1f7] p-3 text-sm" data-testid="stage-legacy-note">
        <p className="font-semibold text-[#473a6d]">Lo anotado antes de esta evolución fechada</p>
        <p className="whitespace-pre-wrap break-words text-[#2b2540]">{saved}</p>
        <p className="text-xs text-[#615f73]">Sin fecha propia: se escribió antes de este cambio.</p>
      </div>}
      <EvolutionHistory notes={evolutions} allNotes={allEvolutions} odontogram={odontogram} onSyncOdontogram={onSyncOdontogram} onAnnul={onAnnulEvolution} onEdit={onEditEvolution} rail={evolutionRail}/>
    </div>
    {marked && <button type="button" disabled={busy} onClick={remove} data-testid="implant-stage-remove" className="min-h-11 w-full text-sm font-semibold text-rose-800">Quitar marca de la etapa</button>}
    </div>
    </div>
  </div>;
}

export type SheetTab = "etapas" | "datos" | "imagenes";

export function ImplantSheet({ title, patientName, position, summary, tabs, tab, onTab, wide = false, canvas = false, onEscape, scrollKey, covered, locked, onStep, canClose, onClosed, footer, children }: {
  title: string;
  patientName: string;
  /** Lugar de este implante entre los del paciente; null en una ficha nueva. */
  position: { at: number; total: number } | null;
  /** Recuadro de identificación: se ve en todas las secciones. */
  summary?: ReactNode;
  /** null en una ficha nueva (solo sus datos). */
  tabs: { id: SheetTab; label: string }[] | null;
  tab: SheetTab;
  onTab: (tab: SheetTab) => void;
  /** Hay una etapa abierta: en pantallas anchas la ventana se ensancha hacia los lados. */
  wide?: boolean;
  /** El lienzo está a la vista: lista y lienzo se desplazan por separado; en el teléfono se vuelve con «Etapas». */
  canvas?: boolean;
  /** Escape cierra primero lo que esté abierto dentro; false = cerrar la ventana. */
  onEscape?: () => boolean;
  /** Al cambiar, el contenido vuelve arriba. */
  scrollKey: string;
  /** Hay una imagen abierta encima: las teclas son para ella. */
  covered: boolean;
  /** Mientras se guarda no se cambia de implante. */
  locked: boolean;
  /** Pide pasar al implante anterior o siguiente; false si el profesional prefirió quedarse. */
  onStep: (step: 1 | -1) => boolean;
  /** Se pregunta antes de cerrar (puede haber algo sin guardar). */
  canClose: () => boolean;
  onClosed: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const [direction, setDirection] = useState<"" | "next" | "previous">("");
  const [closing, setClosing] = useState(false);
  const panel = useRef<HTMLDivElement | null>(null);
  const body = useRef<HTMLDivElement | null>(null);
  const touch = useRef<{ x: number; y: number; handle: boolean } | null>(null);
  const timer = useRef(0);

  // El fondo no se desplaza mientras la ventana está abierta y al cerrar vuelve el foco a donde estaba.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null, overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus({ preventScroll: true });
    return () => { window.clearTimeout(timer.current); document.body.style.overflow = overflow; before?.focus?.({ preventScroll: true }); };
  }, []);
  useEffect(() => { body.current?.scrollTo(0, 0); }, [scrollKey]);

  const leaving = useRef(false);
  const close = useCallback(() => {
    if (leaving.current || !canClose()) return;
    leaving.current = true; setClosing(true); timer.current = window.setTimeout(onClosed, 200);
  }, [canClose, onClosed]);
  const go = useCallback((step: 1 | -1) => {
    if (!position || locked || position.at + step < 0 || position.at + step >= position.total) return;
    if (onStep(step)) setDirection(step > 0 ? "next" : "previous");
  }, [position, locked, onStep]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Con una imagen o el lector de códigos encima, las teclas son para ellos.
      if (covered || document.querySelector('[data-testid="code-scanner"]')) return;
      if (event.key === "Escape") { if (!escapeTaken(event, panel.current) && !onEscape?.()) close(); return; }
      if (event.target instanceof Element && event.target.closest("input, textarea, select")) return;
      if (event.key === "ArrowRight") go(1);
      if (event.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [covered, close, go, onEscape]);

  /** Deslizar a los lados cambia de implante; hacia abajo desde la cabecera, cierra. */
  const onTouchStart = (event: TouchEvent) => {
    const start = event.touches.length === 1 ? event.touches[0]! : null, target = event.target as Element;
    // Lo que se abre por encima (el lector de códigos) no está dentro de la hoja: sus gestos no cuentan.
    touch.current = start && panel.current?.contains(target) && !target.closest("input, textarea, select, [data-nostep]") ? { x: start.clientX, y: start.clientY, handle: !!target.closest("[data-sheet-handle]") } : null;
  };
  const onTouchEnd = (event: TouchEvent) => {
    const start = touch.current, end = event.changedTouches[0];
    touch.current = null;
    if (!start || !end) return;
    const dx = end.clientX - start.x, dy = end.clientY - start.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > 1.5 * Math.abs(dy)) go(dx < 0 ? 1 : -1);
    else if (start.handle && dy > 80 && dy > 1.5 * Math.abs(dx)) close();
  };

  const arrow = "inline-flex size-11 items-center justify-center rounded-full text-[#473a6d] hover:bg-[#f3f1f7] disabled:opacity-30";

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center" data-testid="implant-sheet">
      <style>{`
        @keyframes gd-implant-up{from{transform:translateY(100%)}to{transform:none}}
        @keyframes gd-implant-down{from{transform:none}to{transform:translateY(100%);opacity:.4}}
        @keyframes gd-implant-fade{from{opacity:0}to{opacity:1}}
        @keyframes gd-implant-next{from{transform:translateX(28px);opacity:0}to{transform:none;opacity:1}}
        @keyframes gd-implant-previous{from{transform:translateX(-28px);opacity:0}to{transform:none;opacity:1}}
        .gd-implant{animation:gd-implant-up .42s cubic-bezier(.2,.9,.2,1)}
        .gd-implant-closing .gd-implant{animation:gd-implant-down .2s ease-in forwards}
        .gd-implant-backdrop{animation:gd-implant-fade .25s ease-out}
        .gd-implant-closing .gd-implant-backdrop{opacity:0;transition:opacity .2s}
        .gd-implant-next{animation:gd-implant-next .28s ease-out}
        .gd-implant-previous{animation:gd-implant-previous .28s ease-out}
        /* Lienzo: entra con una leve traslación, desenfoque y aumento de escala que se disipan, como un panel de macOS/iOS. */
        @keyframes gd-implant-canvas{from{opacity:0;transform:translateX(24px) scale(.98);filter:blur(6px)}to{opacity:1;transform:none;filter:blur(0)}}
        .gd-implant-canvas{animation:gd-implant-canvas .5s cubic-bezier(.16,1,.3,1)}
        .gd-implant{transition:max-width .5s cubic-bezier(.16,1,.3,1)}
        @media (min-width:768px){@keyframes gd-implant-canvas{from{opacity:0;clip-path:inset(0 100% 0 0);transform:translateX(-10px) scale(.99)}to{opacity:1;clip-path:inset(0);transform:none}}}
        @media (min-width:640px){@keyframes gd-implant-up{from{transform:translateY(32px) scale(.96);opacity:0}to{transform:none;opacity:1}}}
        @media (prefers-reduced-motion:reduce){.gd-implant,.gd-implant-closing .gd-implant,.gd-implant-backdrop,.gd-implant-next,.gd-implant-previous,.gd-implant-canvas{animation:none}.gd-implant{transition:none}}
      `}</style>
      <div className={`contents ${closing ? "gd-implant-closing" : ""}`}>
        <button type="button" tabIndex={-1} aria-label="Cerrar ventana del implante" onClick={close} className="gd-implant-backdrop absolute inset-0 cursor-default bg-black/35 backdrop-blur-sm"/>
        <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`${title} de ${patientName}`} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}
          className={`gd-implant relative flex h-[92dvh] w-full touch-pan-y flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl outline-none sm:h-[min(92dvh,52rem)] sm:max-w-3xl sm:rounded-3xl ${wide ? "md:max-w-[min(96vw,76rem)]" : ""}`}>
          <div data-sheet-handle className="touch-none select-none border-b border-[#ebe9f2] px-4 pb-2">
            <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-[#d8d3e3] sm:hidden" aria-hidden="true"/>
            <div className="flex items-center gap-1 pt-1">
              <div className="min-w-0 flex-1">
                <h2 className="text-xl font-bold text-[#2b2540]" data-testid="implant-sheet-title">{title}</h2>
                <p className="truncate text-xs text-[#6b6a7c]">{patientName}</p>
              </div>
              {position && position.total > 1 && <div className="flex items-center" role="group" aria-label="Cambiar de implante">
                <button type="button" className={arrow} disabled={position.at === 0 || locked} onClick={() => go(-1)} aria-label="Implante anterior"><ChevronLeft className="size-5" aria-hidden="true"/></button>
                <span className="whitespace-nowrap text-sm text-[#615f73]" aria-live="polite">{position.at + 1} de {position.total}</span>
                <button type="button" className={arrow} disabled={position.at === position.total - 1 || locked} onClick={() => go(1)} aria-label="Implante siguiente"><ChevronRight className="size-5" aria-hidden="true"/></button>
              </div>}
              <button type="button" className={arrow} onClick={close} aria-label="Cerrar"><X className="size-5" aria-hidden="true"/></button>
            </div>
          </div>

          <div className="md:flex md:items-end">
          {summary && <div className="px-4 pt-3 md:min-w-0 md:flex-1">{summary}</div>}
          {tabs && <div className={`px-4 pt-3 md:w-80 md:shrink-0 md:pl-0 ${canvas ? "max-md:hidden" : ""}`}><div className="flex gap-1 rounded-xl bg-[#f3f1f7] p-1" role="tablist" aria-label="Secciones del implante">{tabs.map(item => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => onTab(item.id)} data-testid={`implant-tab-${item.id}`}
            className={`min-h-11 flex-1 rounded-lg px-1 text-sm font-semibold ${tab === item.id ? "bg-white text-[#2b2540] shadow-sm" : "text-[#615f73]"}`}>{item.label}</button>)}</div></div>}
          </div>

          <div ref={body} className={`min-h-0 flex-1 touch-pan-y overflow-y-auto overflow-x-hidden overscroll-contain px-4 py-3 ${canvas ? "md:overflow-hidden" : ""}`}>
            {/* Sin `key`: lo que está a medias dentro (producto, capturadora) no se vuelve a montar al cambiar de sección. */}
            <div className={`${direction ? `gd-implant-${direction}` : ""} ${canvas ? "md:h-full" : ""}`} onAnimationEnd={event => { if (event.target === event.currentTarget) setDirection(""); }}>{children}</div>
          </div>

          {footer && <div className="space-y-2 border-t border-[#ebe9f2] px-4 pb-[max(.75rem,env(safe-area-inset-bottom))] pt-3">{footer}</div>}
        </div>
      </div>
    </div>, document.body);
}
