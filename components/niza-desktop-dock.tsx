"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronUp, Mic } from "lucide-react";

/** Menú compacto sobre el botón de ayuda. Cerrarlo no desconecta Niza ni quita permisos al micrófono. */
export function NizaDesktopDock({ children, armed, rescueReady, notice, forceOpen }: {
  children: ReactNode; armed: boolean; rescueReady: boolean; notice: boolean; forceOpen: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const open = expanded || forceOpen;
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  useEffect(() => {
    if (!open || forceOpen) return;
    const onPointer = (event: PointerEvent) => {
      // No capturar ni cancelar el clic: debe llegar al botón de la ficha.
      if (event.target instanceof Node && !root.current?.contains(event.target)) setExpanded(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        setExpanded(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, forceOpen]);
  const status = [armed ? "Activación de voz/aplausos encendida" : "", rescueReady ? "Respaldo de rescate activo" : "", notice ? "Hay un aviso" : ""].filter(Boolean).join(" · ");
  return <div ref={root} onBlur={event => { if (!forceOpen && !event.currentTarget.contains(event.relatedTarget)) setExpanded(false); }} className="relative print:hidden" data-testid="niza-desktop-compact">
    <button type="button" ref={trigger} onClick={() => setExpanded(value => !value)}
      aria-label={"Controles de Niza" + (status ? " · " + status : "")} aria-expanded={open} aria-controls={menuId}
      title={status || (open ? "Ocultar controles de Niza" : "Mostrar controles de Niza")} disabled={forceOpen}
      data-testid="niza-desktop-expand"
      className="relative flex min-h-10 shrink-0 items-center gap-1 rounded-lg border border-[#d6c5b3] bg-[#fbf7f2] px-2 text-xs font-semibold text-[#473a6d] hover:bg-[#f3eae0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#473a6d]">
      <Mic className="size-4" aria-hidden="true"/><span className="hidden 2xl:inline">Niza</span>
      <ChevronUp className="size-3" aria-hidden="true"/>
      {(armed || rescueReady || notice) && <span aria-hidden="true" className={"absolute right-0.5 top-0.5 size-2 rounded-full border border-white " + (notice ? "bg-amber-500" : "bg-emerald-600")}/>}
    </button>
    <div id={menuId} hidden={!open} aria-label="Opciones de Niza" role="group" data-testid="niza-desktop-options"
      className={(open ? "flex" : "hidden") + " absolute bottom-full right-0 z-40 mb-2 max-h-[min(70dvh,34rem)] w-max max-w-[min(calc(100vw-1rem),20rem)] flex-col items-end gap-2 overflow-y-auto rounded-xl border border-[#e2dfea] bg-white p-3 shadow-xl"}>
      {children}
    </div>
  </div>;
}
