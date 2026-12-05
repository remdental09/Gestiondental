"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ChevronDown } from "lucide-react";

type Module = { value: string; label: string; style: string };

export function ClinicalModuleMenu({ tabs, activeTab, onSelect }: {
  tabs: Module[];
  activeTab: string;
  onSelect: (tab: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return <div ref={containerRef} className="shrink-0">
    <button
      ref={triggerRef}
      type="button"
      aria-label="Accesos directos: abrir módulos"
      aria-expanded={open}
      aria-controls="clinical-module-menu"
      onClick={() => setOpen(current => !current)}
      data-testid="clinical-module-trigger"
      className="fx-clinical-trigger inline-flex min-h-10 items-center gap-0.5 rounded-lg px-1 text-xs font-semibold text-[#35343f] transition-colors hover:bg-[#e6e4ee] focus-visible:outline-2 focus-visible:outline-[#473a6d] sm:px-2 sm:text-sm"
    >
      <span className="whitespace-nowrap text-[10px] min-[420px]:text-xs sm:text-sm">Accesos directos</span>
      <ChevronDown aria-hidden="true" className={"size-4 shrink-0 transition-transform duration-200 " + (open ? "rotate-180" : "")}/>
    </button>
    {open && <nav id="clinical-module-menu" aria-label="Módulos de la ficha clínica" data-testid="clinical-module-menu" className="fx-clinical-menu absolute inset-x-3 top-full z-30 mx-auto max-h-[calc(100dvh-88px)] max-w-[950px] overflow-y-auto rounded-2xl border border-[#d8d3e5] bg-white/95 p-3 shadow-[0_24px_60px_-20px_rgba(48,35,79,.5)] backdrop-blur-xl sm:p-5">
      <p className="mb-3 px-1 text-sm font-semibold text-[#473a6d]">Ir a un módulo de esta ficha</p>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 sm:gap-3">
        {tabs.map((tab, index) => <button
          key={tab.value}
          type="button"
          data-state={activeTab === tab.value ? "active" : "inactive"}
          aria-current={activeTab === tab.value ? "page" : undefined}
          onClick={() => { setOpen(false); onSelect(tab.value); }}
          className="fx-clinical-tab fx-clinical-menu-tile relative flex min-h-[68px] items-center justify-center rounded-xl text-center text-[11px] font-bold leading-tight sm:min-h-20 sm:text-sm"
          style={{
            animationDelay: String(index * 28) + "ms",
            "--cube-x-mobile": String(((index % 3) - 1) * 280) + "px",
            "--cube-y-mobile": String((Math.floor(index / 3) - 1.5) * 170) + "px",
            "--cube-x-desktop": String(((index % 4) - 1.5) * 260) + "px",
            "--cube-y-desktop": String((Math.floor(index / 4) - 1) * 170) + "px",
            "--cube-turn": String(((index % 4) - 1.5) * 22) + "deg",
            "--cube-z": String(150 + (index % 3) * 35) + "px",
          } as CSSProperties}
        >
          <span className="fx-clinical-cube">
            <span className={"fx-clinical-face fx-clinical-front flex items-center justify-center rounded-xl border px-1.5 py-2 [overflow-wrap:anywhere] sm:px-3 " + tab.style}>{tab.label}</span>
            <span className="fx-clinical-face fx-clinical-back" aria-hidden="true"/>
            <span className="fx-clinical-face fx-clinical-left" aria-hidden="true"/>
            <span className="fx-clinical-face fx-clinical-right" aria-hidden="true"/>
            <span className="fx-clinical-face fx-clinical-top" aria-hidden="true"/>
            <span className="fx-clinical-face fx-clinical-bottom" aria-hidden="true"/>
          </span>
        </button>)}
      </div>
    </nav>}
  </div>;
}
