"use client";

import { useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { positionToVolume, VOICE_VOLUME_NORMAL, volumeToPosition } from "@/lib/live-voice-volume";

/**
 * Barra de volumen vertical de Niza manos libres (13-dic-2026, pedido de Luis: en Android los botones físicos no la
 * controlan). Se arrastra con el pulgar en el borde derecho; el 100 % queda en la mitad (volumen normal).
 */
export function VoiceVolumeBar({ percent, onChange, media = false }: { percent: number; onChange: (percent: number, dragging: boolean) => void; media?: boolean }) {
  const track = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const min = media ? 0 : 50, max = media ? 100 : 300;
  const position = media ? percent / 100 : volumeToPosition(percent);

  const fromPointer = (clientY: number) => {
    const box = track.current?.getBoundingClientRect();
    if (!box || box.height <= 0) return null;
    const position = 1 - (clientY - box.top) / box.height;
    return media ? Math.round(Math.max(0, Math.min(1, position)) * 100) : positionToVolume(position);
  };
  const move = (clientY: number, final: boolean) => {
    const next = fromPointer(clientY);
    if (next !== null) onChange(next, !final);
  };
  const step = (delta: number) => onChange(Math.min(max, Math.max(min, Math.round((percent + delta) / 5) * 5)), false);

  return (
    <div
      ref={track}
      role="slider"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={media ? "Volumen multimedia de Android" : "Volumen de la voz de Niza"}
      title={media ? "Volumen multimedia de Android" : "Amplificación de voz; no cambia el volumen multimedia del teléfono"}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={percent}
      aria-valuetext={percent + " %"}
      data-testid="niza-voice-volume"
      style={{ left: "min(calc(50vw + 72px), calc(100% + 24px))" }}
      className="absolute top-1/2 z-20 h-44 w-10 -translate-y-1/2 touch-none select-none overflow-hidden rounded-full border border-[#d6c5b3] bg-gradient-to-br from-[#fbf7f2] via-[#f3eae0] to-[#e9dccd] shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#473a6d]"
      onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); setDragging(true); move(event.clientY, false); }}
      onPointerMove={event => { if (dragging) move(event.clientY, false); }}
      onPointerUp={event => { if (!dragging) return; setDragging(false); event.currentTarget.releasePointerCapture(event.pointerId); move(event.clientY, true); }}
      onPointerCancel={() => { setDragging(false); onChange(percent, false); }}
      onKeyDown={event => {
        if (event.key === "ArrowUp" || event.key === "ArrowRight") { event.preventDefault(); step(event.shiftKey ? 25 : 5); }
        else if (event.key === "ArrowDown" || event.key === "ArrowLeft") { event.preventDefault(); step(event.shiftKey ? -25 : -5); }
        else if (event.key === "Home") { event.preventDefault(); onChange(min, false); }
        else if (event.key === "End") { event.preventDefault(); onChange(max, false); }
        else if (event.key === "0") { event.preventDefault(); onChange(VOICE_VOLUME_NORMAL, false); }
      }}
    >
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#d9c3a8] to-[#ecdcc7] transition-[height] duration-100 motion-reduce:transition-none" style={{ height: position * 100 + "%" }} aria-hidden="true" />
      {!media && <div className="pointer-events-none absolute inset-x-3 top-1/2 h-px bg-[#473a6d]/40" aria-hidden="true" />}
      <span className="pointer-events-none absolute inset-x-0 top-1.5 text-center text-[10px] font-semibold tabular-nums text-[#473a6d]" aria-hidden="true">{percent} %</span>
      {percent <= min
        ? <VolumeX className="pointer-events-none absolute bottom-2 left-1/2 size-5 -translate-x-1/2 text-[#473a6d]" aria-hidden="true" />
        : <Volume2 className="pointer-events-none absolute bottom-2 left-1/2 size-5 -translate-x-1/2 text-[#473a6d]" aria-hidden="true" />}
    </div>
  );
}
