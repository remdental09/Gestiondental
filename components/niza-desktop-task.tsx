"use client";

import { Mic } from "lucide-react";

export function NizaDesktopTask({ start }: { start: () => void }) {
  return (
    <button type="button" data-testid="gpt-live-desktop-task" onClick={start}
      aria-label="Hablar con Niza en modo silencioso"
      title="Dile qué hacer. Solo hablará para aclarar o confirmar. Usa minutos de voz."
      className="flex items-center gap-2 rounded-full border border-[#d6c5b3] bg-white px-3 py-2 text-sm font-semibold text-[#473a6d] shadow-sm">
      <Mic className="size-4" aria-hidden="true" /> Niza · modo silencioso
    </button>
  );
}
