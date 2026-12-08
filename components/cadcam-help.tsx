"use client";
import { useRef, useState } from "react";
import { Info } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { CadcamKind } from "@/lib/cadcam";

// Globo de instrucciones: al pasar el cursor (ordenador) o al tocar (celular) explica cómo subir o vincular archivos CAD/CAM.
export function cadcamHelpLines(kind: CadcamKind, picker: boolean): string[] {
  const what = kind === "escaneo" ? "el escaneo" : "el diseño";
  return [
    `Un archivo: sube ${what} (STL, PLY, OBJ, ZIP…). Puedes guardarlo en la app (usa tu espacio) o en tu Google Drive (no usa espacio).`,
    "Una carpeta: sube una carpeta completa, por ejemplo la de exocad, a tu Drive. Solo desde un computador; en iPhone comprime la carpeta en ZIP y súbela como archivo.",
    ...(picker ? ["Elegir de mi Drive: abre el selector de Google y vincula archivos que ya tienes en Drive, sin copiarlos. Se eligen archivos, no carpetas."] : []),
    "Enlazar carpeta de Drive: pega el enlace de una carpeta tuya de Drive; queda un acceso directo y se abre en Drive.",
    "STL, PLY y OBJ se ven y giran aquí; los demás formatos se guardan y se descargan.",
  ];
}

export function CadcamHelp({ kind, picker, label = "¿Cómo subo?" }: { kind: CadcamKind; picker: boolean; label?: string }) {
  const [open, setOpen] = useState(false);
  const pointer = useRef("mouse");
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <span
          role="button"
          tabIndex={0}
          aria-label="Cómo subir archivos CAD/CAM"
          data-testid="cadcam-help"
          onPointerEnter={event => { if (event.pointerType === "mouse") setOpen(true); }}
          onPointerLeave={event => { if (event.pointerType === "mouse") setOpen(false); }}
          onPointerDown={event => { pointer.current = event.pointerType; }}
          onClick={event => { event.preventDefault(); setOpen(old => pointer.current === "mouse" ? true : !old); }}
          onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setOpen(old => !old); } }}
          className="inline-flex min-h-9 cursor-help items-center gap-1 text-sm text-[#594775] underline decoration-dotted decoration-[#9088a1] underline-offset-4"
        >
          {label}
          <Info aria-hidden className="size-3.5 shrink-0 text-[#756195]" />
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" onOpenAutoFocus={event => event.preventDefault()} className="max-h-[70vh] w-96 max-w-[92vw] overflow-y-auto border-[#ddd6cf] bg-white p-4 text-sm font-normal normal-case text-[#37353e]">
        <p className="mb-2 font-semibold text-[#4b3f5e]">Cómo subir {kind === "escaneo" ? "un escaneo" : "un diseño"}</p>
        <ul className="list-disc space-y-1 pl-5 text-xs leading-5">{cadcamHelpLines(kind, picker).map(line => <li key={line}>{line}</li>)}</ul>
      </PopoverContent>
    </Popover>
  );
}
