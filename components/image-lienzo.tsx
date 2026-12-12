"use client";
/* eslint-disable @next/next/no-img-element -- Las rutas de imágenes clínicas son autenticadas y cargan con la sesión del navegador. */
import { PdfPages } from "@/components/pdf-pages";
import { embeddedPdfWorks } from "@/lib/pdf-embed";
import { useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, FileText, Trash2, X } from "lucide-react";
import type { ClinicalImage } from "@/app/clinical-data";
import { formatFdi } from "@/app/clinical-data";
import { thumbUrl } from "@/lib/image-compress";
import { isReportNote } from "@/lib/report-reading";
import { buildImageTree, flattenImageTree, isPdfImage } from "@/lib/image-tree";

const where = (image: ClinicalImage) => image.tooth == null ? "Imagen general" : `Pieza FDI ${formatFdi(image.tooth)}`;

/** Lienzo dentro de la misma pantalla: árbol ordenado a un lado y la imagen elegida al otro, sin ventana emergente. */
export function ImageLienzo({ images, initialSelectedId, onRemove, onClose }: { images: ClinicalImage[]; initialSelectedId?: number; onRemove: (id: number) => Promise<void>; onClose: () => void }) {
  const tree = useMemo(() => buildImageTree(images), [images]);
  const flat = useMemo(() => flattenImageTree(tree), [tree]);
  const [selectedId, setSelectedId] = useState<number | null>(() => images.some(image => image.id === initialSelectedId) ? initialSelectedId! : null);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState(false);
  const index = flat.findIndex(image => image.id === selectedId);
  const selected = index >= 0 ? flat[index] : null;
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
            <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-black/30">{isPdfImage(image) ? <FileText className="size-5 text-white" aria-hidden="true"/> : <img src={thumbUrl(image.url)} alt="" loading="lazy" className="size-10 object-cover"/>}</span>
            <span className="min-w-0 text-xs text-white"><span className="block truncate font-semibold">{where(image)}</span><span className="block truncate text-[#e9e0d8]">{isReportNote(image.note) ? image.note.replace(/^Informe · /, "") : image.addedOn ?? image.addedAt}</span></span>
          </button></li>)}</ul>
        </li>)}</ul>}
      </li>)}</ul> : <p className="rounded-lg border border-dashed border-white/30 p-4 text-center text-sm text-white">No hay imágenes para mostrar.</p>}
    </aside>
    <div className="lz-view" aria-live="polite">
      {selected ? <div key={selected.id} data-voice-image-id={selected.id} className="lz-in flex h-full min-h-0 flex-col">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-white"><div className="min-w-0"><strong>{selected.kind}</strong><p className="truncate text-xs text-[#e9e0d8]">{selected.name} · {where(selected)} · {selected.addedAt}</p></div>
          <div className="flex gap-1"><button type="button" aria-label="Imagen anterior" onClick={() => step(-1)} className="rounded-lg p-2 hover:bg-white/10"><ChevronLeft/></button><button type="button" aria-label="Imagen siguiente" onClick={() => step(1)} className="rounded-lg p-2 hover:bg-white/10"><ChevronRight/></button><button type="button" aria-label="Volver al árbol" onClick={() => setSelectedId(null)} className="rounded-lg p-2 hover:bg-white/10"><X/></button></div></div>
        {isPdfImage(selected) ? (typeof navigator === "undefined" || embeddedPdfWorks(navigator) ? <iframe src={selected.url} title={selected.name} className="min-h-[60vh] flex-1 rounded-lg bg-white"/> : <PdfPages key={selected.url} url={selected.url} title={selected.name} openLink className="h-[60vh] shrink-0 rounded-lg bg-white"/>) : <img src={selected.url} alt={selected.note || selected.name} onError={() => setLoadError(true)} className="min-h-[50vh] w-full flex-1 rounded-lg bg-black/30 object-contain"/>}
        {loadError && <p role="alert" className="mt-2 text-sm text-[#ffb3bb]">No se pudo cargar la imagen. Intenta abrirla de nuevo o revisa la conexión.</p>}
        {selected.note && <p className="mt-2 text-sm text-white">{selected.note}</p>}
        <div className="mt-2 flex items-center gap-3"><button type="button" onClick={() => { setError(""); void onRemove(selected.id).then(() => setSelectedId(null)).catch(reason => setError(reason instanceof Error ? reason.message : "No se pudo quitar el archivo.")); }} className="inline-flex min-h-11 items-center gap-1 rounded-lg px-3 text-sm font-semibold text-[#ffb3bb] hover:bg-white/10"><Trash2 className="size-4" aria-hidden="true"/>Quitar archivo</button>{error && <span role="alert" className="text-sm text-[#ffb3bb]">{error}</span>}</div>
      </div> : <p className="lz-hint">Elige una imagen del árbol para abrirla aquí.</p>}
    </div>
  </section>;
}
