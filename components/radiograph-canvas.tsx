"use client";

import type { CSSProperties, ReactNode } from "react";
import { Check } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RADIOGRAPH_TYPES, type RadiographType } from "@/lib/patient-image-view";

/** Esquemas propios de cada toma (referenciales, no son radiografías reales). */
const tooth = "M0 6C0 1 5 0 8 2c3-2 8-1 8 4 0 4-2 6-2.500 10-.500 5-1 10-2.500 10S9.500 19 8 19s-1.500 7-3 7-2-5-2.500-10C2 12 0 10 0 6Z";
const at = (x: number, y: number, scale = 1, flip = false) => <path key={`${x}-${y}`} d={tooth} transform={`translate(${x} ${y}) scale(${scale} ${flip ? -scale : scale})`}/>;
const SKETCH: Record<string, ReactNode> = {
  periapical: <>{at(38, 14, 1.5)}<circle cx="50" cy="54" r="5" fill="none" strokeDasharray="2 2"/></>,
  bitewing: <>{[22, 42, 62].map(x => at(x, 30, 1, true))}{[22, 42, 62].map(x => at(x, 36))}<path d="M14 33h72" fill="none"/></>,
  oclusal: <>{[[18, 44], [21, 28], [31, 15], [44, 9], [57, 15], [67, 28], [70, 44]].map(([x, y]) => <ellipse key={`${x}-${y}`} cx={x + 6} cy={y + 6} rx="6" ry="7"/>)}</>,
  panoramica: <><path d="M8 18c4 26 22 38 42 38s38-12 42-38" fill="none"/>{[16, 28, 40, 52, 64, 76].map((x, i) => at(x, [16, 24, 27, 27, 24, 16][i], .55))}</>,
  serie: <>{[10, 31, 52, 73].flatMap(x => [8, 35].map(y => <g key={`${x}-${y}`}><rect x={x} y={y} width="17" height="21" rx="3" fill="none"/>{at(x + 4.500, y + 4, .5)}</g>))}</>,
  lateral: <path d="M40 58c0-9-14-12-14-28C26 15 38 6 53 6s24 10 24 21l6 11-6 2v7c0 5-5 6-12 5v6M52 46h20" fill="none"/>,
  frontal: <><path d="M50 5c18 0 27 12 27 27 0 13-10 28-27 28S23 45 23 32C23 17 32 5 50 5Z" fill="none"/><circle cx="40" cy="30" r="6" fill="none"/><circle cx="60" cy="30" r="6" fill="none"/><path d="M50 36v8M39 50h22" fill="none"/></>,
  carpal: <path d="M36 60V42L24 30m16 6V12m10 24V7m10 29V11m6 31 4-22M36 60h28V42c-8-6-20-6-28 0" fill="none"/>,
  atm: <><path d="M24 22c8-18 40-18 50 2" fill="none"/><circle cx="49" cy="32" r="11"/><path d="M45 42l-8 20m18-21 2 21" fill="none"/></>,
};

export function RadiographCanvas({ open, selected, onSelect, onClose }: {
  open: boolean;
  selected: RadiographType | null;
  onSelect: (type: RadiographType | null) => void;
  onClose: () => void;
}) {
  return <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
    <DialogContent className="rx-canvas max-h-[92vh] supports-[height:1dvh]:max-h-[92dvh] overflow-y-auto border-[#755589] bg-gradient-to-br from-[#241c35] via-[#38304a] to-[#594775] text-white sm:max-w-7xl [&>button]:text-white">
      <DialogHeader><DialogTitle className="text-xl text-white">¿Qué radiografía vas a capturar?</DialogTitle><DialogDescription className="text-[#dad1ca]">Elige el tipo: quedará escrito en las próximas capturas y archivos que agregues.</DialogDescription></DialogHeader>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3" role="group" aria-label="Tipo de radiografía">
        {RADIOGRAPH_TYPES.map((type, index) => { const on = selected?.id === type.id; return <button key={type.id} type="button" aria-pressed={on} onClick={() => onSelect(type)} style={{ "--rx-i": index } as CSSProperties} className={`rx-tile group relative flex flex-col items-center gap-2 overflow-hidden rounded-2xl border p-3 text-center ${on ? "border-[#ef895f] bg-white/15 ring-2 ring-[#ef895f]" : "border-white/15 bg-white/5 hover:border-[#9fd8ff]/70 hover:bg-white/10"}`} data-testid={`radiograph-${type.id}`}>
          <span className="rx-film flex h-24 w-full items-center justify-center rounded-xl bg-[#05070d]" aria-hidden="true"><svg viewBox="0 0 100 66" className="h-20 w-full fill-[#cfe9ff]/35 stroke-[#cfe9ff]" strokeWidth="1.600" strokeLinecap="round" strokeLinejoin="round">{SKETCH[type.id]}</svg></span>
          <span className="text-sm font-semibold leading-tight">{type.label}</span>
          <span className="text-[11px] leading-4 text-[#dad1ca]">{type.help}</span>
          {on && <span className="absolute right-2 top-2 rounded-full bg-[#ef895f] p-1"><Check className="size-3.5" aria-hidden="true"/></span>}
        </button>; })}
      </div>
      <button type="button" className="min-h-11 justify-self-center rounded-xl px-4 text-sm font-semibold text-[#dad1ca] underline hover:text-white" onClick={() => onSelect(null)} data-testid="radiograph-none">Sin especificar el tipo</button>
    </DialogContent>
  </Dialog>;
}
