"use client";
/** Nota de voz del chat de Niza: reproducir, pausar y mover, como en WhatsApp. Suena una a la vez. */
import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";

let playing: HTMLAudioElement | null = null;
export const chatNotePlaying = () => !!playing;
export const pauseChatNotes = () => { playing?.pause(); };
const clock = (ms: number) => { const t = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };

export type ChatNote = { src: string; ms: number; unsaved?: boolean };
export function NizaChatNote({ note }: { note: ChatNote }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [active, setActive] = useState(false);
  const [at, setAt] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const element = audio.current;
    return () => { element?.pause(); if (playing === element) playing = null; };
  }, []);
  const stopped = () => { setActive(false); if (playing === audio.current) playing = null; };
  const toggle = () => {
    const element = audio.current;
    if (!element) return;
    if (!element.paused) { element.pause(); return; }
    pauseChatNotes();
    setFailed(false); playing = element;
    void element.play().catch(cause => { stopped(); if (!(cause instanceof DOMException && cause.name === "AbortError")) setFailed(true); });
  };
  return <span className="my-1 block w-56 max-w-full" data-testid="niza-chat-note">
    <span className="flex items-center gap-2">
      <button type="button" onClick={toggle} aria-label={active ? "Pausar nota de voz" : "Escuchar nota de voz"} className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#473a6d] text-white">{active ? <Pause className="size-5" aria-hidden="true" /> : <Play className="size-5" aria-hidden="true" />}</button>
      {/* La duración sale de la grabación: el archivo de MediaRecorder no la trae. */}
      <input type="range" min={0} max={note.ms} step={100} value={Math.min(at, note.ms)} aria-label="Posición de la nota de voz" aria-valuetext={`${clock(at)} de ${clock(note.ms)}`} onChange={event => { const ms = Number(event.target.value); setAt(ms); if (audio.current) audio.current.currentTime = ms / 1000; }} className="min-w-0 flex-1 accent-[#473a6d]" />
      <span className="shrink-0 text-xs tabular-nums text-[#5d5a6e]">{clock(active || at ? at : note.ms)}</span>
    </span>
    <audio ref={audio} src={note.src} preload="none" onPlay={() => setActive(true)} onPause={stopped} onEnded={() => { stopped(); setAt(0); }} onTimeUpdate={event => setAt(event.currentTarget.currentTime * 1000)} />
    {failed && <span role="alert" className="block text-xs text-[#b42332]">No se pudo reproducir el audio. El texto sigue abajo.</span>}
    {note.unsaved && <span role="status" className="block text-xs text-[#5d5a6e]">El mensaje se envió, pero el audio no quedó guardado.</span>}
  </span>;
}
