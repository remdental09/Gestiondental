"use client";

import { useRef, type ReactNode } from "react";
import { Volume2, Volume1 } from "lucide-react";
import { positionToVolume, VOICE_VOLUME_NORMAL, volumeToPosition } from "@/lib/live-voice-volume";

/** Reserva espacio para la barra dentro del ancho útil; nunca fuera del halo o de la pantalla. */
export function NizaHandsFreeControls({ children, volume }: { children: ReactNode; volume: ReactNode }) {
  return <div className="grid w-full max-w-[336px] shrink-0 grid-cols-[40px_minmax(0,1fr)_40px] items-center gap-2" data-testid="niza-hands-free-controls">
    <div aria-hidden="true" />
    {children}
    {volume}
  </div>;
}

/**
 * Barra de volumen vertical de Niza manos libres (13-dic-2026, pedido de Luis: en Android los botones físicos no la
 * controlan). Se arrastra con el pulgar en el borde derecho; el 100 % queda en la mitad (volumen normal).
 */
export function VoiceVolumeBar({ percent, onChange }: { percent: number; onChange: (percent: number, dragging: boolean) => void }) {
  const track = useRef<HTMLDivElement | null>(null);
  const pointer = useRef<number | null>(null);
  const min = 50, max = 300;
  const position = volumeToPosition(percent);

  const fromPointer = (clientY: number) => {
    const box = track.current?.getBoundingClientRect();
    if (!box || box.height <= 0) return null;
    const position = 1 - (clientY - box.top) / box.height;
    return positionToVolume(position);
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
      aria-label="Volumen de la voz de Niza"
      title="Solo voz de Niza; no cambia el volumen del teléfono ni el micrófono"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={percent}
      aria-valuetext={percent + " %"}
      data-testid="niza-voice-volume"
      className="relative z-20 h-[min(11rem,25dvh)] w-10 shrink-0 touch-none select-none overflow-hidden rounded-full border border-[#d6c5b3] bg-gradient-to-br from-[#fbf7f2] via-[#f3eae0] to-[#e9dccd] shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#473a6d]"
      onPointerDown={event => { if (pointer.current !== null) return; pointer.current = event.pointerId; event.currentTarget.setPointerCapture(event.pointerId); move(event.clientY, false); }}
      onPointerMove={event => { if (pointer.current === event.pointerId) move(event.clientY, false); }}
      onPointerUp={event => { if (pointer.current !== event.pointerId) return; pointer.current = null; move(event.clientY, true); if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
      onPointerCancel={event => { if (pointer.current !== event.pointerId) return; pointer.current = null; onChange(percent, false); }}
      onLostPointerCapture={event => { if (pointer.current === event.pointerId) { pointer.current = null; onChange(percent, false); } }}
      onKeyDown={event => {
        if (event.key === "ArrowUp" || event.key === "ArrowRight") { event.preventDefault(); step(event.shiftKey ? 25 : 5); }
        else if (event.key === "ArrowDown" || event.key === "ArrowLeft") { event.preventDefault(); step(event.shiftKey ? -25 : -5); }
        else if (event.key === "Home") { event.preventDefault(); onChange(min, false); }
        else if (event.key === "End") { event.preventDefault(); onChange(max, false); }
        else if (event.key === "0") { event.preventDefault(); onChange(VOICE_VOLUME_NORMAL, false); }
      }}
    >
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#d9c3a8] to-[#ecdcc7] transition-[height] duration-100 motion-reduce:transition-none" style={{ height: position * 100 + "%" }} aria-hidden="true" />
      <div className="pointer-events-none absolute inset-x-3 top-1/2 h-px bg-[#473a6d]/40" aria-hidden="true" />
      <span className="pointer-events-none absolute inset-x-0 top-1.5 text-center text-[10px] font-semibold tabular-nums text-[#473a6d]" aria-hidden="true">{percent} %</span>
      {percent <= min
        ? <Volume1 className="pointer-events-none absolute bottom-2 left-1/2 size-5 -translate-x-1/2 text-[#473a6d]" aria-hidden="true" />
        : <Volume2 className="pointer-events-none absolute bottom-2 left-1/2 size-5 -translate-x-1/2 text-[#473a6d]" aria-hidden="true" />}
    </div>
  );
}
