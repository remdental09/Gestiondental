"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { escapeTaken } from "@/lib/android-back";
import { Molar16Viewer } from "@/components/molar16-viewer";
import type { Molar16State } from "@/lib/molar16";
import { X } from "lucide-react";
import { CariesOverlay } from "@/components/caries-overlay";
import { ToothTimeline } from "@/components/tooth-timeline";
import { ToothStory } from "@/components/tooth-story";
import { formatFdi, type ClinicalImage, type CrownDetails, type OdontogramSurface, type PerioExam, type PerioSiteKey, type PerioTooth, type SurfaceFinding, type ToothHistoryEvent } from "@/app/clinical-data";
import { cariesDetail } from "@/lib/caries";
import { PhotoStack } from "@/components/photo-stack";
import { FaceLetters } from "@/components/face-letters";
import { isLesionStatus, isEruptionStatus, isNotInMouth } from "@/lib/tooth-status";
import { isHealthyWindow, toothPhotoFor, toothVideoFor, type CariesSpotInput, type RestorationInput, type ToothFace } from "@/lib/tooth-photos";
import { bitingFaceName, chileLabel, innerFaceName, toothKind, toothKindLabel } from "@/app/tooth-3d-map";

const CONDITION_LABEL: Record<SurfaceFinding["condition"], string> = {
  not_examined: "Sin examinar",
  sound: "Sin lesión visible",
  caries: "Lesión de caries",
  restored: "Obturación",
  sealant: "Sellante",
  other_restoration: "Otra restauración",
};

type Origin = { top: number; left: number; width: number; height: number };

const formatHistoryDate = (clinicalDate: string | undefined, recordedAt: string) => {
  const source = clinicalDate ? `${clinicalDate}T12:00:00` : recordedAt;
  const date = new Date(source);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeZone: "America/Santiago" }).format(date) : "Fecha no consignada";
};

export function Tooth3DModal({
  tooth,
  status,
  surfaces,
  hasCrown,
  origin,
  onClose,
  returnFocusTo,
  periodontalSites,
  toothHistory = [],
  images = [],
  through,
  periodontalHistory,
  crown,
  onSetCrownDetails,
  editableEventIds,
  onDeleteEvent,
  onEditEvent,
  onDeleteReading,
  onEditReading,
  extras = [],
  endoDone = false,
  editor,
  pilot,
}: {
  tooth: number;
  status: string;
  surfaces: Partial<Record<OdontogramSurface, SurfaceFinding | undefined>>;
  hasCrown: boolean;
  origin: Origin | null;
  onClose: () => void;
  returnFocusTo: HTMLElement | null;
  periodontalSites?: PerioTooth["sites"];
  toothHistory?: ToothHistoryEvent[];
  images?: ClinicalImage[];
  through?: string;
  periodontalHistory?: PerioExam[];
  crown?: CrownDetails;
  onSetCrownDetails?: (tooth: number, material: string, shade: string, foundation: "tooth" | "implant") => Promise<void>;
  editableEventIds?: string[];
  onDeleteEvent?: (tooth: number, eventId: string, title: string) => Promise<void>;
  onEditEvent?: (tooth: number, eventId: string, fields: { title: string; detail: string; clinicalDate: string }) => Promise<void>;
  onDeleteReading?: (tooth: number, examId: number, day: string) => Promise<void>;
  onEditReading?: (tooth: number, examId: number, reading: PerioTooth, clinicalDate: string) => Promise<void>;
  /** Lesiones y fracturas que conviven con el estado principal. */
  extras?: string[];
  endoDone?: boolean;
  /** Controles para editar la pieza sin cerrar la ventana (los mismos del panel de abajo). */
  editor?: ReactNode;
  pilot?: Molar16State | null;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const focusFrame = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [grown, setGrown] = useState(reducedMotion);
  const [videoFailed, setVideoFailed] = useState(false);
  const [face, setFace] = useState<ToothFace>("vestibular");
  const [view, setView] = useState<{ tooth: number; key: string } | null>(null);
  // Fichas antiguas sin soporte guardado: una pieza en estado implante lleva la corona sobre el implante.
  const propCrownFoundation = crown?.foundation === "implant" || (!crown?.foundation && (status === "Implante" || status === "Implante con pilar")) ? "implant" : "tooth";
  const crownFoundationKey = `${tooth}|${propCrownFoundation}|${crown?.material ?? ""}|${crown?.shade ?? ""}|${crown?.source ?? ""}`;
  const [crownFoundationDraft, setCrownFoundationDraft] = useState<{ key: string; value: "tooth" | "implant" } | null>(null);
  const crownFoundation = crownFoundationDraft?.key === crownFoundationKey ? crownFoundationDraft.value : propCrownFoundation;
  const [savingCrown, setSavingCrown] = useState(false);
  const [crownMessage, setCrownMessage] = useState("");
  const saveCrownFoundation = async () => {
    if (!onSetCrownDetails || !crown) return;
    setSavingCrown(true);
    setCrownMessage("");
    try {
      await onSetCrownDetails(tooth, crown.material, crown.shade ?? "", crownFoundation);
      setCrownMessage("Corrección guardada y releída en el odontograma.");
    } catch (error) {
      setCrownMessage(error instanceof Error ? error.message : "No se pudo guardar la corrección.");
    } finally {
      setSavingCrown(false);
    }
  };
  useLayoutEffect(() => {
    if (focusFrame.current !== null) cancelAnimationFrame(focusFrame.current);
    return () => {
      const target = returnFocusTo;
      focusFrame.current = requestAnimationFrame(() => {
        if (target?.isConnected) target.focus({ preventScroll: true });
      });
    };
  }, [returnFocusTo]);
  useLayoutEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReducedMotion(media.matches);
    media.addEventListener("change", apply);
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      // Con otra ventana encima (p. ej. dictar la pieza), la tecla es de esa.
      if (event.key === "Escape" && !escapeTaken(event, dialogRef.current)) { event.preventDefault(); onCloseRef.current(); }
      // Con el foco perdido (control deshabilitado o ya desmontado) el tabulador vuelve a la ventana, no a lo de atrás.
      if (event.key === "Tab" && !escapeTaken(event, dialogRef.current)) {
        const items = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled), select:not(:disabled), input:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex='-1'])") ?? []).filter(item => item.getClientRects().length > 0);
        if (!items.length) return;
        const first = items[0], last = items[items.length - 1];
        if (!dialogRef.current?.contains(document.activeElement)) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
        else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener("keydown", onKey);
    const frame = reducedMotion ? 0 : requestAnimationFrame(() => setGrown(true));
    return () => {
      media.removeEventListener("change", apply);
      window.removeEventListener("keydown", onKey);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [reducedMotion]);
  const dx = origin ? origin.left + origin.width / 2 - window.innerWidth / 2 : 0;
  const dy = origin ? origin.top + origin.height / 2 - window.innerHeight / 2 : 0;
  const placed = reducedMotion || grown || !origin;

  const findings = (["O", "V", "P", "M", "D"] as OdontogramSurface[])
    .filter((surface) => surfaces[surface] && surfaces[surface]?.condition !== "not_examined")
    .map((surface) => {
      const finding = surfaces[surface]!;
      const face = surface === "O" ? bitingFaceName(tooth) : surface === "P" ? innerFaceName(tooth) : surface === "V" ? "Vestibular" : surface === "M" ? "Mesial" : "Distal";
      const material = pilot && (finding.condition === "restored" || finding.condition === "other_restoration")
        ? [finding.restorationMaterial, finding.restorationStage === "provisional" ? "provisoria" : finding.restorationStage === "definitive" ? "definitiva" : ""].filter(Boolean).join(" · ") : "";
      const detail = finding.condition === "caries" ? ` · ${cariesDetail(finding)}` : material ? ` · ${material}` : "";
      return `${face}: ${CONDITION_LABEL[finding.condition]}${detail}`;
    });
  // Foto realista de la pieza (invertida si es superior), con las lesiones de caries registradas; reemplaza al antiguo modelo 3D.
  const isImplant = status === "Implante" || status === "Implante con pilar";
  const cariesSurfaces: CariesSpotInput[] = (["O", "V", "P", "M", "D"] as OdontogramSurface[]).filter(surface => surfaces[surface]?.condition === "caries").map(surface => ({ surface, depth: (surfaces[surface]?.depth ?? null) as CariesSpotInput["depth"] }));
  const restoredSurfaces = (["O", "V", "P", "M", "D"] as OdontogramSurface[]).filter(surface => surfaces[surface]?.condition === "restored" || surfaces[surface]?.condition === "other_restoration");
  const restorations: RestorationInput[] = restoredSurfaces.map(surface => ({ surface, material: surfaces[surface]?.restorationMaterial ?? null, stage: surfaces[surface]?.restorationStage ?? null }));
  const sealedSurfaces = (["O", "V", "P", "M", "D"] as OdontogramSurface[]).filter(surface => surfaces[surface]?.condition === "sealant");
  // Una imagen por situación: la pieza puede tener varias (corona + granuloma, caries + fractura). Se elige cuál ver.
  const lesionViews = [...(isLesionStatus(status) ? [status] : []), ...extras.filter(item => item !== status && isLesionStatus(item))];
  const baseStatus = isLesionStatus(status) ? "Sin hallazgos" : status;
  const surfaceCount = cariesSurfaces.length + restoredSurfaces.length + sealedSurfaces.length;
  const baseLabel = baseStatus === "Corona" ? "Corona" : baseStatus === "Sin hallazgos" ? (surfaceCount ? "Caras: caries y obturaciones" : "Pieza sin la lesión") : baseStatus;
  const views = [
    ...lesionViews.map(key => ({ key, label: key })),
    ...(!isImplant && (surfaceCount > 0 || baseStatus !== "Sin hallazgos") ? [{ key: "base", label: baseLabel }] : []),
    ...(endoDone && (hasCrown || baseStatus === "Corona") ? [{ key: "endo", label: "Endodoncia" }] : []),
  ];
  const defaultView = lesionViews[0] ?? "base";
  const current = view?.tooth === tooth && views.some(item => item.key === view.key) ? view.key : defaultView;
  // Una pieza que no está en boca no muestra la foto de un diente presente: solo su silueta.
  const photo = isNotInMouth(status) ? null : current !== "base" && current !== "endo"
    ? toothPhotoFor({ fdi: tooth, status: current, crown: false, implant: false, face, cariesSurfaces })
    : toothPhotoFor({ fdi: tooth, status: baseStatus, implant: isImplant, implantPhase: status === "Implante con pilar" ? "pilar" : hasCrown ? "corona" : "sumergido", crown: current === "endo" ? false : hasCrown || status === "Corona", endo: endoDone, caries: cariesSurfaces.length > 0, restored: restoredSurfaces.length > 0, cariesSurfaces, restoredSurfaces, restorations, sealedSurfaces, face });
  const absentLabel = isEruptionStatus(status) ? status : "Pieza ausente";
  const absentGhost = isNotInMouth(status) ? toothPhotoFor({ fdi: tooth, status: "Sin hallazgos" }) : null;
  const healthyVideo = photo && isHealthyWindow(status, findings.length, Boolean(periodontalSites)) && !videoFailed ? toothVideoFor(tooth, status) : null;
  for (const item of [...extras].reverse()) if (item !== status && !findings.includes(item)) findings.unshift(item);
  if (endoDone) findings.push("Endodoncia");
  if (status && status !== "Sin hallazgos") findings.unshift((status === "Implante" || status === "Implante con pilar") && hasCrown ? "Implante con corona" : status === "Implante con pilar" ? "Implante con pilar (sin corona)" : status === "Corona" ? "Corona" : status === "Ausente" ? "Ausente / extraído" : status);
  const sortedToothHistory = [...toothHistory].filter(event => event.tooth === tooth).sort((a,b) => new Date(b.clinicalDate ? `${b.clinicalDate}T12:00:00` : b.recordedAt).getTime() - new Date(a.clinicalDate ? `${a.clinicalDate}T12:00:00` : a.recordedAt).getTime());
  const findingLabel = (finding?: SurfaceFinding) => {
    if (!finding) return "Sin registro";
    const caries = finding.condition === "caries" ? " · " + cariesDetail(finding) : "";
    const restoration = finding.condition === "restored" ? [
      finding.restorationStage === "provisional" ? "provisoria" : finding.restorationStage === "definitive" ? "definitiva" : "",
      finding.restorationMaterial ?? "",
    ].filter(Boolean) : [];
    return CONDITION_LABEL[finding.condition] + caries + (restoration.length ? " · " + restoration.join(" · ") : "");
  };
  const eventDescription = (event: ToothHistoryEvent) => {
    const after = event.after;
    if (event.eventType === "diagnosis") return [event.title ? `Diagnóstico: ${event.title}` : "Diagnóstico consignado", event.detail].filter(Boolean).join(" · ");
    if (event.eventType === "surface" && event.surface) {
      const face = event.surface === "O" ? bitingFaceName(tooth) : event.surface === "P" ? innerFaceName(tooth) : event.surface === "V" ? "Vestibular" : event.surface === "M" ? "Mesial" : "Distal";
      const transition = findingLabel(event.before?.surfaces[event.surface]) + " → " + findingLabel(after?.surfaces[event.surface]);
      return face + ": " + (event.title ? event.title + " · " : "") + transition;
    }
    if (event.eventType === "status") return `${event.before?.status ?? "Sin hallazgos"} → ${after?.status ?? "Sin hallazgos"}`;
    if (event.eventType === "missing_reason") return event.title ?? `Causa de ausencia: ${after?.missingReason ?? "sin especificar"}`;
    if (event.eventType === "crown") return `${event.title ?? "Corona"}${after?.crown?.material ? ` · ${after.crown.material}` : ""}`;
    const state = after?.status && after.status !== "Sin hallazgos" ? after.status : "Estado actualizado";
    return `${event.title ?? state}${after?.crown?.material ? ` · ${after.crown.material}` : ""}`;
  };
  return <div className="fixed inset-0 z-50" role="presentation">
    <button type="button" className="absolute inset-0 bg-[#10343a]/45" aria-label="Cerrar ventana de la pieza" onClick={onClose} />
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="tooth-3d-title"
      data-live-tooth-detail={tooth}
      className="fixed top-1/2 left-1/2 z-10 flex max-h-[92vh] supports-[height:1dvh]:max-h-[92dvh] w-[min(68rem,calc(100%-1.5rem))] flex-col overflow-hidden rounded-xl border border-[#d5e4e2] bg-white shadow-xl"
      style={{ transform: placed ? "translate(-50%, -50%) scale(1)" : `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.18)`, transition: reducedMotion ? "none" : "transform 480ms ease" }}
    >
      <div className="flex items-start justify-between gap-3 border-b border-[#e4eeed] px-4 py-3 sm:px-5">
        <div>
          <p id="tooth-3d-title" className="text-lg font-semibold text-[#38304a]">FDI {formatFdi(tooth)} · {chileLabel(tooth)}</p>
          <p className="mt-0.5 text-sm text-[#5d7579]">{toothKindLabel(toothKind(tooth))} · {periodontalSites ? "seis sitios periodontales · solo lectura" : onSetCrownDetails ? "odontograma editable" : "solo lectura"}</p>
        </div>
        <button ref={closeRef} type="button" className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border-2 border-[#594775] bg-white px-3 text-sm font-bold text-[#4b3b62] shadow-sm hover:bg-[#e7f3f1] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#594775]/30" onClick={onClose} aria-label="Cerrar ventana de la pieza" title="Cerrar ventana de la pieza"><X className="size-5" /><span>Cerrar</span></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-5">
        {tooth === 16 && pilot && !periodontalSites && <Molar16Viewer
          key={JSON.stringify([through, pilot, surfaces])} state={pilot} summary={findings} through={through}
        />}
        {tooth === 16 && pilot !== undefined ? <div className={pilot ? "[&_label]:max-w-full [&_select]:max-w-full" : undefined}>{editor}</div> : editor}
        <div className={`grid grid-cols-1 gap-4 ${periodontalHistory !== undefined ? "lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]" : "lg:grid-cols-[minmax(0,1.1fr)_minmax(18rem,0.9fr)]"}`}>
        <div className="min-w-0">
        {periodontalSites ? <div className="mb-3 grid grid-cols-3 gap-1.5 text-center text-xs sm:gap-2" aria-label="Seis sitios periodontales">
          {(["MV", "V", "DV", "ML", "L", "DL"] as PerioSiteKey[]).map(key => { const reading = periodontalSites[key]; const depth = reading?.depth; const measured = depth !== null && depth !== undefined; const color = !measured ? "#94a3b8" : depth >= 6 ? "#be123c" : depth >= 4 ? "#b45309" : "#047857"; return <div key={key} className="rounded-lg border border-[#eee7e0] bg-white px-1 py-1.5"><span className="font-semibold">{key}</span><span className="ml-1 font-medium" style={{color}}>{measured ? `${depth} mm` : "sin medir"}</span>{reading?.bleeding && <span className="block text-red-700">Sangrado</span>}{reading?.suppuration && <span className="block text-violet-700">Supuración</span>}</div>; })}
        </div> : findings.length > 0 ? <ul className="mb-3 flex flex-wrap gap-2">{findings.map((line) => <li key={line} className="rounded-full bg-[#f3f7f7] px-3 py-1 text-xs font-medium text-[#4b3f5e]">{line}</li>)}</ul> : <p className="mb-3 text-sm text-[#6e6b7b]">Sin hallazgos registrados en esta pieza.</p>}
        {views.length > 1 && !periodontalSites && <div className="mb-2 flex flex-wrap justify-center gap-1.5" role="group" aria-label="Qué situación ver en la imagen" data-testid="tooth-modal-views">
          {views.map(item => <button key={item.key} type="button" aria-pressed={current === item.key} onClick={() => setView({ tooth, key: item.key })} className={`rounded-full border px-3 py-1 text-xs font-semibold ${current === item.key ? "border-[#594775] bg-[#594775] text-white" : "border-[#e6dbd2] bg-white text-[#4b3f5e] hover:bg-[#f9f4f0]"}`}>{item.label}</button>)}
        </div>}
        {pilot ? null : photo ? <figure className="relative m-0 mx-auto w-[min(70vw,280px)] overflow-hidden rounded-xl bg-[#14161b]" data-testid="tooth-modal-photo" data-upper={!healthyVideo && photo.upper ? "true" : "false"}>
          {healthyVideo ? <video src={healthyVideo.src} poster={healthyVideo.poster} autoPlay={!reducedMotion} loop muted playsInline preload="auto" controls={reducedMotion} onError={() => setVideoFailed(true)} aria-label={`Video referencial de la pieza ${formatFdi(tooth)} girando 360 grados, sin hallazgos registrados`} data-testid="tooth-modal-video" className="block h-auto w-full" style={{ transform: healthyVideo.transform }} />
            : <><PhotoStack photo={photo} intrinsic eager alt={`Imagen referencial de la pieza ${formatFdi(tooth)}${photo.face === "palatina" ? ", cara palatina o lingual" : ""}`} /><CariesOverlay spots={photo.lesions} labels={false} cover /><FaceLetters tooth={tooth} face={photo.face} /></>}
          {photo.hasPalatal && !healthyVideo && <button type="button" data-testid="tooth-modal-face" onClick={() => setFace(current => current === "palatina" ? "vestibular" : "palatina")} aria-pressed={face === "palatina"} className="absolute right-2 top-2 rounded-full bg-white/90 px-3 py-1 text-xs font-semibold text-[#4b3f5e] shadow hover:bg-white">{face === "palatina" ? "Ver cara vestibular" : `Ver cara ${Math.floor(tooth / 10) <= 2 ? "palatina" : "lingual"}`}</button>}
          <figcaption className="absolute inset-x-0 bottom-0 bg-black/60 px-2 py-1 text-center text-xs text-white/90">Imagen referencial, no es el paciente</figcaption>
        </figure> : isNotInMouth(status) ? (absentGhost
          ? <figure className="relative m-0 mx-auto w-[min(70vw,280px)] overflow-hidden rounded-xl bg-[#14161b]" data-testid="tooth-modal-absent"><span className="block opacity-25 grayscale"><PhotoStack photo={absentGhost} intrinsic eager alt={`Pieza ${formatFdi(tooth)}: ${absentLabel.toLowerCase()} (silueta referencial)`} /></span><FaceLetters tooth={tooth} /><span className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-sm font-semibold uppercase tracking-wide text-white">{absentLabel}</span><figcaption className="absolute inset-x-0 bottom-0 bg-black/60 px-2 py-1 text-center text-xs text-white/90">Silueta referencial, no es el paciente</figcaption></figure>
          : <p className="rounded-lg bg-[#f2f5f5] px-3 py-6 text-center text-sm text-[#6e6b7b]">{absentLabel}.</p>) : null}
        </div>
        <aside className="min-w-0 space-y-4" aria-label={`Historia clínica de la pieza FDI ${formatFdi(tooth)}`}>
          <section className="rounded-xl border border-[#dbe8e7] bg-[#fbf8f5] p-3 sm:p-4">
            {periodontalHistory === undefined && <ToothStory tooth={tooth} history={toothHistory} endoNow={endoDone} size="large" />}
            <h3 className="text-sm font-semibold text-[#38304a]">Evolución de la pieza</h3>
            <p className="mt-1 text-xs leading-5 text-[#6e6b7b]">Estado actual e hitos clínicos fechados registrados para esta pieza.</p>
            {periodontalHistory === undefined && (onEditEvent || images.length > 0 || through) ? <ToothTimeline tooth={tooth} history={toothHistory} images={images} through={through} exams={[]} mode="odontograma" editableIds={editableEventIds} onDeleteEvent={onDeleteEvent} onEditEvent={onEditEvent} /> : sortedToothHistory.length ? <ol className="relative mt-3 space-y-0 border-l border-[#b8d2cf] pl-4">
              {sortedToothHistory.map(event => <li key={event.id} className="relative pb-4 last:pb-0">
                <span className="absolute -left-[1.31rem] top-1.5 size-2 rounded-full bg-[#594775]" aria-hidden="true" />
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#594775]">{formatHistoryDate(event.clinicalDate, event.recordedAt)}{event.source === "evolution" ? " · Evolución" : ""}</p>
                <p className="mt-0.5 text-sm font-medium text-[#4b3f5e]">{eventDescription(event)}</p>
              </li>)}
            </ol> : <p className="mt-3 rounded-lg bg-white px-3 py-2 text-sm text-[#6e6b7b]">Aún no hay cambios históricos registrados para esta pieza.</p>}
          </section>
          {onSetCrownDetails && hasCrown && crown && <section className="rounded-xl border border-amber-200 bg-amber-50 p-3 sm:p-4" aria-label="Corregir soporte de la corona">
            <h3 className="text-sm font-semibold text-amber-950">¿La corona está clasificada incorrectamente?</h3>
            <p className="mt-1 text-xs leading-5 text-amber-900">Puedes corregir si va sobre un diente natural o sobre un implante. La aplicación conserva el material y registra la corrección en el historial.</p>
            <label className="mt-3 block text-xs font-medium text-amber-950">Soporte de la corona
              <select value={crownFoundation} disabled={savingCrown} onChange={event => setCrownFoundationDraft({ key: crownFoundationKey, value: event.target.value === "implant" ? "implant" : "tooth" })} className="mt-1 block h-10 w-full rounded-lg border border-amber-300 bg-white px-3 text-sm text-[#4b3f5e]">
                <option value="tooth">Diente natural</option>
                <option value="implant">Implante</option>
              </select>
            </label>
            <button type="button" disabled={savingCrown || (crownFoundation === propCrownFoundation && crown.source !== "evolution")} onClick={() => void saveCrownFoundation()} className="mt-3 min-h-9 rounded-lg bg-amber-900 px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
              {savingCrown ? "Guardando corrección…" : "Guardar corrección"}
            </button>
            {crownMessage && <p role="status" className="mt-2 text-xs text-amber-950">{crownMessage}</p>}
          </section>}
          {periodontalHistory !== undefined && <ToothTimeline tooth={tooth} history={toothHistory} exams={periodontalHistory} mode="periodontograma" onDeleteReading={onDeleteReading} onEditReading={onEditReading} />}
        </aside>
        </div>
      </div>
    </div>
  </div>;
}
