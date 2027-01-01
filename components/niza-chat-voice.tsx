"use client";
/**
 * Hablarle al chat escrito de Niza (Luis, 30-dic-2026: «igual como se le habla a un WhatsApp»). Se graba, se transcribe con el
 * mismo motor del dictado y las palabras entran como un mensaje de texto; con «Enviar» va además el audio. No abre la conversación de voz ni gasta sus minutos.
 * Solo «Enviar» manda el mensaje: si la grabación termina de otra forma (4 minutos, llamada entrante), queda en la caja.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { LoaderCircle, Mic, X } from "lucide-react";
import { LivePreviewText, useLivePreview } from "@/components/live-preview-text";
import { pauseChatNotes } from "@/components/niza-chat-note";
import { useKeepAwake } from "@/components/use-keep-awake";
import { createAudioTranscription, MAX_DICTATION_MS } from "@/lib/dictation/audio-transcription";

type Status = "idle" | "starting" | "recording" | "transcribing" | "error";
const clock = (ms: number) => { const t = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
const plain = "min-h-11 shrink-0 rounded-full border border-[#d9d5e4] bg-white px-3 text-sm font-semibold text-[#473a6d] disabled:opacity-50";
const strong = "min-h-11 shrink-0 rounded-full bg-[#473a6d] px-4 text-sm font-semibold text-white disabled:opacity-50";

export function NizaChatVoice({ draft, conversation, disabled, onText, onActivity, children }: {
  /** Lo ya escrito en la caja: lo hablado se agrega a continuación de lo que haya al llegar la transcripción. */
  draft: string;
  conversation: string | null;
  disabled: boolean;
  onText: (text: string, send: boolean, audio: { blob: Blob; ms: number } | null) => void;
  onActivity: () => void;
  /** Caja de texto y botón Enviar, visibles cuando no se está grabando. */
  children: ReactNode;
}) {
  const engine = useRef(createAudioTranscription());
  const preview = useLivePreview();
  const heard = useRef("");
  const audio = useRef<{ blob: Blob; ms: number } | null>(null);
  const send = useRef(false);
  const startedWith = useRef("");
  // La transcripción llega varios renders después de empezar: se usa siempre la función vigente.
  const latest = useRef({ draft, onText, onActivity });
  useEffect(() => { latest.current = { draft, onText, onActivity }; });
  const [status, setStatus] = useState<Status>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  useKeepAwake(status === "starting" || status === "recording");

  const discard = () => { engine.current.abort(); send.current = false; setStatus("idle"); setError(""); setPending(false); };
  // Lo grabado pertenece a la conversación en que se habló: al cambiarla o cerrar el chat se descarta.
  useEffect(() => {
    const active = engine.current;
    return () => { active.abort(); send.current = false; setStatus("idle"); setError(""); setPending(false); };
  }, [conversation]);
  useEffect(() => {
    if (status !== "recording") return;
    const start = Date.now();
    const id = setInterval(() => { setElapsed(Math.min(Date.now() - start, MAX_DICTATION_MS)); latest.current.onActivity(); }, 250);
    return () => clearInterval(id);
  }, [status]);

  const start = () => {
    setError(""); setPending(false);
    if (!engine.current.isSupported()) { setError(engine.current.unsupportedMessage()); return; }
    pauseChatNotes(); heard.current = ""; audio.current = null; send.current = false; setElapsed(0); preview.reset(); startedWith.current = draft;
    engine.current.start("", {
      ...preview.handlers,
      onAudio: (blob, ms) => { audio.current = { blob, ms }; },
      onTranscript: text => { heard.current = text; },
      onError: message => { setError(message); setPending(engine.current.hasPendingAudio?.() ?? false); setStatus("error"); },
      onEnd: () => {
        // Tras una falla se puede corregir o enviar lo escrito antes de reintentar: entonces el audio solo se agrega, no se envía.
        const written = latest.current.draft, now = send.current && written === startedWith.current;
        send.current = false; setStatus("idle");
        if (heard.current.trim()) latest.current.onText([written.trim(), heard.current.trim()].filter(Boolean).join(" "), now, audio.current);
        audio.current = null;
      },
      onStatus: setStatus,
    });
  };
  const finish = (now: boolean) => { send.current = now; engine.current.stop(); };

  const active = status === "starting" || status === "recording" || status === "transcribing";
  return <div className="min-w-0 flex-1" data-back={active || pending ? "retener" : undefined} data-testid="niza-chat-voice">
    {active && <div className="mb-2 [&>div]:mt-0"><LivePreviewText preview={preview} recording={status === "recording"} transcribing={status === "transcribing"} /></div>}
    {error && <div role="alert" className="mb-2 text-sm text-[#b42332]">
      <p>{error}</p>
      {pending && <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={strong} onClick={() => { setError(""); setPending(false); engine.current.retry?.(); }}>Reintentar</button>
        <button type="button" className={plain} onClick={discard}>Descartar audio</button>
      </div>}
    </div>}
    {active ? <div className="flex items-center gap-2">
      <button type="button" onClick={discard} aria-label="Cancelar mensaje de voz" title="Cancelar" className="flex size-11 shrink-0 items-center justify-center rounded-full border border-[#d9d5e4] bg-white text-[#b42332]" data-testid="niza-chat-voice-cancel"><X className="size-5" aria-hidden="true" /></button>
      {status === "recording" ? <>
        <span role="timer" aria-live="off" className="min-w-0 flex-1 text-sm tabular-nums text-[#473a6d]"><span aria-hidden="true" className="mr-1.5 inline-block size-2.5 rounded-full bg-[#d62839] motion-safe:animate-pulse" />{clock(elapsed)}</span>
        <button type="button" onClick={() => finish(false)} className={plain} title="Detener y dejar el texto en la caja para corregirlo" data-testid="niza-chat-voice-review">Revisar</button>
        <button type="button" onClick={() => finish(true)} className={strong} data-testid="niza-chat-voice-send">Enviar</button>
      </> : <span role="status" className="flex min-w-0 flex-1 items-center gap-2 text-sm text-[#473a6d]"><LoaderCircle className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />{status === "starting" ? "Abriendo el micrófono…" : "Pasando tu voz a texto…"}</span>}
    </div> : <div className="flex items-end gap-2">
      <button type="button" disabled={disabled || pending} onClick={start} aria-label="Hablar el mensaje" title="Hablar el mensaje" className="flex size-11 shrink-0 items-center justify-center rounded-full border border-[#d9d5e4] bg-[#e6ddf4] text-[#473a6d] disabled:opacity-50" data-testid="niza-chat-voice-start"><Mic className="size-5" aria-hidden="true" /></button>
      {children}
    </div>}
  </div>;
}
