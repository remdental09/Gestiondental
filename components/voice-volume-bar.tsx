"use client";

import { useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { positionToVolume, VOICE_VOLUME_NORMAL, volumeToPosition } from "@/lib/live-voice-volume";

/**
 * Barra de volumen vertical de Niza manos libres (13-dic-2026, pedido de Luis: en Android los botones físicos no la
 * controlan). Se arrastra con el pulgar en el borde derecho; el 100 % queda en la mitad (volumen normal).
 */
export function VoiceVolumeBar({ percent, onChange }: { percent: number; onChange: (percent: number, dragging: boolean) => void }) {
  const track = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const position = volumeToPosition(percent);

  const fromPointer = (clientY: number) => {
    const box = track.current?.getBoundingClientRect();
    if (!box || box.height <= 0) return null;
    return positionToVolume(1 - (clientY - box.top) / box.height);
  };
  const move = (clientY: number, final: boolean) => {
    const next = fromPointer(clientY);
    if (next !== null) onChange(next, !final);
  };
  const step = (delta: number) => onChange(Math.min(300, Math.max(50, Math.round((percent + delta) / 5) * 5)), false);

  return (
    <div
      ref={track}
      role="slider"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label="Volumen de la voz de Niza"
      aria-valuemin={50}
      aria-valuemax={300}
      aria-valuenow={percent}
      aria-valuetext={percent + " %"}
      data-testid="niza-voice-volume"
      className="fixed right-2 top-[62%] z-[60] h-60 w-11 -translate-y-1/2 touch-none select-none overflow-hidden rounded-full border border-[#d6c5b3] bg-[#e9e4ee] shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#473a6d]"
      onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); setDragging(true); move(event.clientY, false); }}
      onPointerMove={event => { if (dragging) move(event.clientY, false); }}
      onPointerUp={event => { if (!dragging) return; setDragging(false); event.currentTarget.releasePointerCapture(event.pointerId); move(event.clientY, true); }}
      onPointerCancel={() => { setDragging(false); onChange(percent, false); }}
      onKeyDown={event => {
        if (event.key === "ArrowUp" || event.key === "ArrowRight") { event.preventDefault(); step(event.shiftKey ? 25 : 5); }
        else if (event.key === "ArrowDown" || event.key === "ArrowLeft") { event.preventDefault(); step(event.shiftKey ? -25 : -5); }
        else if (event.key === "Home") { event.preventDefault(); onChange(50, false); }
        else if (event.key === "End") { event.preventDefault(); onChange(300, false); }
        else if (event.key === "0") { event.preventDefault(); onChange(VOICE_VOLUME_NORMAL, false); }
      }}
    >
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#d9d2e6] to-[#f4f1f9] transition-[height] duration-100 motion-reduce:transition-none" style={{ height: position * 100 + "%" }} aria-hidden="true" />
      <div className="pointer-events-none absolute inset-x-3 top-1/2 h-px bg-[#8f86a6]/60" aria-hidden="true" />
      <span className="pointer-events-none absolute inset-x-0 top-2 text-center text-[11px] font-semibold tabular-nums text-[#473a6d]" aria-hidden="true">{percent} %</span>
      {percent <= 50
        ? <VolumeX className="pointer-events-none absolute bottom-3 left-1/2 size-5 -translate-x-1/2 text-[#473a6d]" aria-hidden="true" />
        : <Volume2 className="pointer-events-none absolute bottom-3 left-1/2 size-5 -translate-x-1/2 text-[#473a6d]" aria-hidden="true" />}
    </div>
  );
}
