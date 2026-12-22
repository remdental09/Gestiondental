"use client";
/* eslint-disable @next/next/no-img-element -- Las rutas de imágenes clínicas son autenticadas y cargan con la sesión del navegador. */
import { createPortal } from "react-dom";
import { PdfPages } from "@/components/pdf-pages";
import { embeddedPdfWorks } from "@/lib/pdf-embed";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, FileText, Maximize2, Trash2, X, ZoomIn, ZoomOut } from "lucide-react";
import type { ClinicalImage } from "@/app/clinical-data";
import { formatFdi } from "@/app/clinical-data";
import { thumbUrl } from "@/lib/image-compress";
import { isReportNote } from "@/lib/report-reading";
import { canBecomeDevice } from "@/lib/device-register";
import { buildImageTree, flattenImageTree, isDocumentImage, isPdfImage } from "@/lib/image-tree";
import { IMAGE_VIEW_EVENT, IMAGE_ZOOM_STEPS, nextImageZoom } from "@/lib/live-image-view";

const where = (image: ClinicalImage) => image.tooth == null ? "Imagen general" : `Pieza FDI ${formatFdi(image.tooth)}`;

/** Informe a pantalla completa, con páginas legibles y desplazamiento propio. */
function FullImageView({ image, onClose, onStep }: { image: ClinicalImage; onClose: () => void; onStep: (by: number) => void }) {
  const dialog = useRef<HTMLDialogElement | null>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    const previous = document.activeElement as HTMLElement | null;
    el.showModal();
    return () => { if (el.open) el.close(); previous?.focus(); };
  }, []);
  return createPortal(<dialog ref={dialog} aria-label="Visor a pantalla completa" onCancel={event => { event.preventDefault(); closeRef.current(); }}
    className="fixed inset-0 m-0 h-[100dvh] max-h-none w-screen max-w-none overflow-hidden border-0 bg-[#241c35] p-0 text-white backdrop:bg-black/70">
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-white/20 px-3 py-2 md:px-6">
        <div className="min-w-0"><strong>{isReportNote(image.note) ? "Informe" : image.kind}</strong><p className="truncate text-sm text-[#e9e0d8]">{image.name} · {image.addedAt}</p></div>
        <div className="flex shrink-0 gap-1">
          <button type="button" aria-label="Archivo anterior" onClick={() => onStep(-1)} className="rounded-lg p-2 hover:bg-white/10"><ChevronLeft/></button>
          <button type="button" aria-label="Archivo siguiente" onClick={() => onStep(1)} className="rounded-lg p-2 hover:bg-white/10"><ChevronRight/></button>
          <button type="button" autoFocus aria-label="Cerrar pantalla completa" onClick={onClose} className="rounded-lg p-2 hover:bg-white/10"><X/></button>
        </div>
      </header>
      {isDocumentImage(image)
        ? <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center"><FileText className="size-12" aria-hidden="true"/><p>Este archivo no se ve aquí: se abre con tu programa de documentos.</p><a href={image.url} className="rounded-lg bg-white px-4 py-2 font-semibold text-[#594775]">Descargar {image.name}</a></div>
        : isPdfImage(image)
        ? <div className="min-h-0 flex-1 overflow-y-auto"><div className="mx-auto max-w-[1100px]"><PdfPages key={image.url} url={image.url} title={image.name} openLink className="w-full"/></div></div>
        : <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto"><img src={image.url} alt={image.note || image.name} className="h-full w-full object-contain"/></div>}
    </div>
  </dialog>, document.body);
}

export function ImageLienzo({ images, initialSelectedId, onRemove, onMakeDevice, onClose }: { images: ClinicalImage[]; initialSelectedId?: number; onRemove: (id: number) => Promise<void>; onMakeDevice?: (image: ClinicalImage) => Promise<void>; onClose: () => void }) {
  const tree = useMemo(() => buildImageTree(images), [images]);
  const flat = useMemo(() => flattenImageTree(tree), [tree]);
  const [selectedId, setSelectedId] = useState<number | null>(() => images.some(image => image.id === initialSelectedId) ? initialSelectedId! : null);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState("");
  const [moving, setMoving] = useState(false);
  const [loadError, setLoadError] = useState(false);
  // Zoom de la imagen abierta (por voz o con los botones): se guarda con su imagen y vuelve a 100 % al cambiar de imagen.
  const [zoomState, setZoomState] = useState<{ id: number | null; percent: number }>({ id: null, percent: 100 });
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const index = flat.findIndex(image => image.id === selectedId);
  const selected = index >= 0 ? flat[index] : null;
  const zoom = zoomState.id === (selected?.id ?? null) ? zoomState.percent : 100;
  const zoomTo = (percent: number) => setZoomState({ id: selected?.id ?? null, percent });
  const zoomStep = (action: "in" | "out" | "reset") => { const change = nextImageZoom(zoom, action); if (!("error" in change)) zoomTo(change.percent); };
  const selectedId0 = selected?.id ?? null;
  const reportSelected = !!selected && isReportNote(selected.note);
  useEffect(() => { setExpandedId(reportSelected ? selectedId0 : null); }, [selectedId0, reportSelected]);
  useEffect(() => {
    const onView = (event: Event) => {
      const detail = (event as CustomEvent<{ percent?: number }>).detail;
      if (typeof detail?.percent === "number") setZoomState({ id: selectedId0, percent: detail.percent });
    };
    window.addEventListener(IMAGE_VIEW_EVENT, onView);
    return () => window.removeEventListener(IMAGE_VIEW_EVENT, onView);
  }, [selectedId0]);
  // Al cambiar el zoom la imagen crece alrededor del centro del marco.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    frame.scrollTo({ left: Math.max(0, (frame.scrollWidth - frame.clientWidth) / 2), top: Math.max(0, (frame.scrollHeight - frame.clientHeight) / 2), behavior: "instant" });
  }, [zoom, selectedId0]);
  const toggle = (id: string) => setFolded(previous => { const next = new Set(previous); if (!next.delete(id)) next.add(id); return next; });
  const step = (by: number) => { if (flat.length) { setLoadError(false); setSelectedId(flat[(index + by + flat.length) % flat.length].id); } };
  let order = 0;

  return <section className="lz" data-sel={selected ? "1" : "0"} data-testid="image-lienzo" aria-label="Imágenes del paciente">
    <span className="lz-aurora" aria-hidden="true"/>
    <aside className="lz-tree" aria-label="Árbol de imágenes">
      <div className="mb-2 flex items-center justify-between gap-2"><strong className="text-sm text-white">Imágenes · {flat.length}</strong><button type="button" onClick={onClose} aria-label="Cerrar lienzo de imágenes" className="rounded-lg p-2 text-white hover:bg-white/10"><X className="size-4"/></button></div>
      {tree.length ? <ul role="tree" className="space-y-2">{tree.map(branch => <li key={branch.id} role="treeitem" aria-expanded={!folded.has(branch.id)} className="lz-node" style={{ "--lz-i": order++ } as React.CSSProperties}>
        <button type="button" onClick={() => toggle(branch.id)} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-sm font-bold text-white hover:bg-white/10"><ChevronDown className={`size-4 transition-transform ${folded.has(branch.id) ? "-rotate-90" : ""}`} aria-hidden="true"/><span className="flex-1">{branch.label}</span><span className="rounded-full bg-[#ef895f] px-2 text-xs text-[#38304a]">{branch.count}</span></button>
        {!folded.has(branch.id) && <ul role="group" className="ml-3 space-y-1 border-l border-white/20 pl-2">{branch.leaves.map(leaf => <li key={leaf.id} className="lz-node" style={{ "--lz-i": order++ } as React.CSSProperties}>
          <p className="px-1 pt-1 text-xs font-semibold uppercase tracking-wide text-[#e9e0d8]">{leaf.label} <span className="font-normal">· {leaf.images.length}</span></p>
          <ul className="space-y-1">{leaf.images.map(image => <li key={image.id} role="treeitem" aria-selected={image.id === selectedId}><button type="button" onClick={() => { setLoadError(false); setSelectedId(image.id); }} aria-label={`Abrir ${image.name}`} className={`flex min-h-12 w-full items-center gap-2 rounded-lg border px-1.5 text-left ${image.id === selectedId ? "border-[#ef895f] bg-white/15" : "border-transparent hover:bg-white/10"}`}>
            <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-black/30">{isPdfImage(image) || isDocumentImage(image) ? <FileText className="size-5 text-white" aria-hidden="true"/> : <img src={thumbUrl(image.url)} alt="" loading="lazy" className="size-10 object-cover"/>}</span>
            <span className="min-w-0 text-xs text-white"><span className="block truncate font-semibold">{where(image)}</span><span className="block truncate text-[#e9e0d8]">{isReportNote(image.note) ? image.note.replace(/^Informe · /, "") : image.addedOn ?? image.addedAt}</span></span>
          </button></li>)}</ul>
        </li>)}</ul>}
      </li>)}</ul> : <p className="rounded-lg border border-dashed border-white/30 p-4 text-center text-sm text-white">No hay imágenes para mostrar.</p>}
    </aside>
    <div className="lz-view" aria-live="polite">
      {selected ? <div key={selected.id} data-voice-image-id={selected.id} className="lz-in flex h-full min-h-0 flex-col">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-white"><div className="min-w-0"><strong>{selected.kind}</strong><p className="truncate text-xs text-[#e9e0d8]">{selected.name} · {where(selected)} · {selected.addedAt}</p></div>
          <div className="flex gap-1"><button type="button" aria-label="Ver a pantalla completa" onClick={() => setExpandedId(selected.id)} className="rounded-lg p-2 hover:bg-white/10"><Maximize2 className="size-4"/></button>{!isPdfImage(selected) && !isDocumentImage(selected) && <><button type="button" aria-label="Alejar imagen" onClick={() => zoomStep("out")} disabled={zoom <= IMAGE_ZOOM_STEPS[0]} className="rounded-lg p-2 hover:bg-white/10 disabled:opacity-40" data-testid="image-zoom-out"><ZoomOut/></button><button type="button" aria-label={"Ajustar imagen. Ahora " + zoom + " por ciento"} onClick={() => zoomStep("reset")} disabled={zoom === IMAGE_ZOOM_STEPS[0]} className="min-w-12 rounded-lg px-1 text-xs font-medium hover:bg-white/10 disabled:opacity-70" data-testid="image-zoom-reset">{zoom}%</button><button type="button" aria-label="Acercar imagen" onClick={() => zoomStep("in")} disabled={zoom >= IMAGE_ZOOM_STEPS[IMAGE_ZOOM_STEPS.length - 1]} className="rounded-lg p-2 hover:bg-white/10 disabled:opacity-40" data-testid="image-zoom-in"><ZoomIn/></button></>}<button type="button" aria-label="Imagen anterior" onClick={() => step(-1)} className="rounded-lg p-2 hover:bg-white/10"><ChevronLeft/></button><button type="button" aria-label="Imagen siguiente" onClick={() => step(1)} className="rounded-lg p-2 hover:bg-white/10"><ChevronRight/></button><button type="button" aria-label="Volver al árbol" onClick={() => setSelectedId(null)} className="rounded-lg p-2 hover:bg-white/10"><X/></button></div></div>
        {isDocumentImage(selected) ? <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-white"><FileText className="size-12" aria-hidden="true"/><p>Este archivo no se ve aquí: se abre con tu programa de documentos.</p><a href={selected.url} className="rounded-lg bg-white px-4 py-2 font-semibold text-[#594775]">Descargar {selected.name}</a></div> : isPdfImage(selected) ? (typeof navigator === "undefined" || embeddedPdfWorks(navigator) ? <iframe src={selected.url} title={selected.name} className="min-h-[60vh] flex-1 rounded-lg bg-white"/> : <PdfPages key={selected.url} url={selected.url} title={selected.name} openLink className="h-[60vh] shrink-0 rounded-lg bg-white"/>) : <div ref={frameRef} data-testid="image-frame" data-zoom={zoom} className="lz-frame flex min-h-[50vh] flex-1 rounded-lg bg-black/30" style={zoom === 100 ? undefined : { maxHeight: "80dvh" }}><img src={selected.url} alt={selected.note || selected.name} onError={() => setLoadError(true)} className={zoom === 100 ? "h-full min-h-[50vh] w-full object-contain" : "m-auto h-auto max-w-none shrink-0"} style={zoom === 100 ? undefined : { width: `${zoom}%` }}/></div>}
        {loadError && <p role="alert" className="mt-2 text-sm text-[#ffb3bb]">No se pudo cargar la imagen. Intenta abrirla de nuevo o revisa la conexión.</p>}
        {selected.note && <p className="mt-2 text-sm text-white">{selected.note}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-3">{onMakeDevice && canBecomeDevice(selected, !isPdfImage(selected) && !isDocumentImage(selected)) && <button type="button" disabled={moving} data-testid="image-to-device" onClick={() => { setError(""); setMoving(true); void onMakeDevice(selected).catch(reason => setError(reason instanceof Error ? reason.message : "No se pudo pasar a Productos.")).finally(() => setMoving(false)); }} className="inline-flex min-h-11 items-center rounded-lg bg-white px-4 text-sm font-semibold text-[#594775] hover:bg-[#f9f4ef] disabled:opacity-60">{moving ? "Leyendo la etiqueta…" : "Es un dispositivo médico: pasar a Productos"}</button>}<button type="button" disabled={moving} onClick={() => { setError(""); void onRemove(selected.id).then(() => setSelectedId(null)).catch(reason => setError(reason instanceof Error ? reason.message : "No se pudo quitar el archivo.")); }} className="inline-flex min-h-11 items-center gap-1 rounded-lg px-3 text-sm font-semibold text-[#ffb3bb] hover:bg-white/10"><Trash2 className="size-4" aria-hidden="true"/>Quitar archivo</button>{error && <span role="alert" className="text-sm text-[#ffb3bb]">{error}</span>}</div>
      </div> : <p className="lz-hint">Elige una imagen del árbol para abrirla aquí.</p>}
    </div>
    {selected && expandedId === selected.id && typeof document !== "undefined" && <FullImageView image={selected} onClose={() => setExpandedId(null)} onStep={step}/>}
  </section>;
}
