"use client";
/**
 * Botón «Dictar certificado médico»: graba, la IA ordena el dictado en los campos del documento y el clínico revisa y corrige.
 * Es un dictado aparte del de evoluciones: solo llena este documento y no toca la ficha, el odontograma ni la evolución.
 */
import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Mic, Square } from "lucide-react";
import { createAudioTranscription, MAX_DICTATION_MS } from "@/lib/dictation/audio-transcription";
import { filledKeys, type DictatableDocumentKind } from "@/lib/document-dictation";

const FIELD_NAME: Record<string, string> = { motivo: "motivo", observaciones: "observaciones", vigencia: "vigencia" };
const clock = (ms: number) => { const t = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };

export function DictateDocumentButton({ kind, label, onFill }: { kind: DictatableDocumentKind; label: string; onFill: (content: Record<string, string>) => void }) {
  const engine = useRef(createAudioTranscription());
  const latest = useRef("");
  const [status, setStatus] = useState<"idle" | "starting" | "recording" | "transcribing" | "error">("idle");
  const [organizing, setOrganizing] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => { const e = engine.current; return () => e.abort(); }, []);
  useEffect(() => {
    if (status !== "recording") return;
    const start = Date.now();
    const id = setInterval(() => setElapsed(Math.min(Date.now() - start, MAX_DICTATION_MS)), 250);
    return () => clearInterval(id);
  }, [status]);

  const organize = async (text: string) => {
    setOrganizing(true);
    try {
      const response = await fetch("/api/documentos/dictado", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, transcript: text }) });
      const data = await response.json() as { content?: Record<string, string>; warning?: string; error?: string };
      if (!response.ok || !data.content) throw new Error(data.error || "No se pudo ordenar el dictado.");
      const keys = filledKeys(data.content);
      if (!keys.length) { setError("No se entendió el dictado. Intenta de nuevo o escribe el certificado a mano."); return; }
      onFill(data.content);
      setMessage(data.warning ?? `Listo: la IA completó ${keys.map(key => FIELD_NAME[key] ?? key).join(", ")}. Revisa y corrige; nada se guarda hasta «Guardar borrador».`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo ordenar el dictado."); }
    finally { setOrganizing(false); }
  };

  const toggle = () => {
    setError(""); setMessage("");
    if (status === "recording") { engine.current.stop(); return; }
    if (!engine.current.isSupported()) { setError(engine.current.unsupportedMessage()); return; }
    latest.current = ""; setElapsed(0);
    engine.current.start("", {
      onTranscript: text => { latest.current = text; },
      onError: text => { setError(text); setStatus("error"); },
      onEnd: () => { setStatus("idle"); if (latest.current.trim().length >= 3) void organize(latest.current); },
      onStatus: setStatus,
    });
  };

  const busy = status === "starting" || status === "transcribing" || organizing;
  return <div className="rounded-xl border border-[#e0dcef] bg-[#f7f6fc] p-3" data-testid="document-dictation">
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={toggle} disabled={busy} aria-pressed={status === "recording"} data-testid="document-dictate" className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-semibold disabled:opacity-60 ${status === "recording" ? "bg-[#d62839] text-white hover:bg-[#b81f2f]" : "border border-[#473a6d] bg-white text-[#473a6d] hover:bg-[#f3f1f7]"}`}>
        {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : status === "recording" ? <Square className="size-4" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}
        {status === "recording" ? "Detener" : organizing ? "Ordenando…" : status === "transcribing" ? "Transcribiendo…" : label}
      </button>
      {status === "recording" && <span role="timer" aria-live="off" className="font-mono text-sm tabular-nums text-[#473a6d]"><span className="mr-1 inline-block size-2 animate-pulse rounded-full bg-[#d62839]" />{clock(elapsed)} / {clock(MAX_DICTATION_MS)}</span>}
    </div>
    <p className="mt-2 text-xs leading-5 text-[#615f73]">Dicta con tus palabras para qué es el certificado y lo que quieras dejar consignado. La IA ordena los campos y tú los revisas; este dictado solo llena el certificado.</p>
    {message && <p role="status" className="mt-2 text-xs font-medium text-[#1d6b4a]" data-testid="document-dictation-message">{message}</p>}
    {error && <p role="alert" className="mt-2 text-xs font-medium text-[#a43542]">{error}</p>}
  </div>;
}
