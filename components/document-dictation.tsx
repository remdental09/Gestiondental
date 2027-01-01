"use client";
/**
 * Botón de dictado de documentos: graba, la IA ordena lo dictado en sus campos y el clínico revisa y corrige.
 * Es un dictado aparte del de evoluciones: solo llena este documento y no toca la ficha, el odontograma ni la evolución.
 */
import { useKeepAwake } from "@/components/use-keep-awake";
import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Mic, Sparkles, Square, Undo2 } from "lucide-react";
import { LivePreviewText, useLivePreview } from "@/components/live-preview-text";
import { createAudioTranscription, MAX_DICTATION_MS } from "@/lib/dictation/audio-transcription";
import { canRewriteDocument, filledKeys, mergeRewrite, writtenDocumentText, type DictatableDocumentKind } from "@/lib/document-dictation";

const FIELD_NAME: Record<string, string> = {
  motivo: "motivo", observaciones: "observaciones", vigencia: "vigencia",
  medicamentos: "medicamentos", prescripcion: "prescripción libre", instrucciones: "instrucciones",
};
const clock = (ms: number) => { const t = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };

export function DictateDocumentButton({ kind, label, onFill }: { kind: DictatableDocumentKind; label: string; onFill: (content: Record<string, string>) => void }) {
  const engine = useRef(createAudioTranscription());
  const livePreview = useLivePreview();
  const latest = useRef("");
  const [status, setStatus] = useState<"idle" | "starting" | "recording" | "transcribing" | "error">("idle");
  useKeepAwake(status === "starting" || status === "recording");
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
      if (!keys.length) { setError(kind === "receta" ? "No se entendió el dictado. Intenta de nuevo o completa la receta a mano." : "No se entendió el dictado. Intenta de nuevo o escribe el certificado a mano."); return; }
      onFill(data.content);
      setMessage(data.warning ?? `Listo: la IA completó ${keys.map(key => FIELD_NAME[key] ?? key).join(", ")}. Revisa y corrige; nada se guarda hasta «Guardar borrador».`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo ordenar el dictado."); }
    finally { setOrganizing(false); }
  };

  const toggle = () => {
    setError(""); setMessage("");
    if (status === "recording") { engine.current.stop(); return; }
    if (!engine.current.isSupported()) { setError(engine.current.unsupportedMessage()); return; }
    latest.current = ""; setElapsed(0); livePreview.reset();
    engine.current.start("", {
      ...livePreview.handlers,
      onTranscript: text => { latest.current = text; },
      onError: text => { setError(text); setStatus("error"); },
      onEnd: () => { setStatus("idle"); if (latest.current.trim().length >= 3) void organize(latest.current); },
      onStatus: setStatus,
    });
  };

  const busy = status === "starting" || status === "transcribing" || organizing;
  return <div data-back={status === "starting" || status === "recording" || status === "transcribing" ? "retener" : undefined} className="rounded-xl border border-[#ede5de] bg-[#fcf9f6] p-3" data-testid="document-dictation">
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={toggle} disabled={busy} aria-pressed={status === "recording"} data-testid="document-dictate" className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-semibold disabled:opacity-60 ${status === "recording" ? "bg-[#d62839] text-white hover:bg-[#b81f2f]" : "border border-[#594775] bg-white text-[#594775] hover:bg-[#f9f4ef]"}`}>
        {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : status === "recording" ? <Square className="size-4" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}
        {status === "recording" ? "Detener" : organizing ? "Ordenando…" : status === "transcribing" ? "Transcribiendo…" : label}
      </button>
      {status === "recording" && <span role="timer" aria-live="off" className="font-mono text-sm tabular-nums text-[#594775]"><span className="mr-1 inline-block size-2 animate-pulse rounded-full bg-[#d62839]" />{clock(elapsed)} / {clock(MAX_DICTATION_MS)}</span>}
    </div>
    <p className="mt-2 text-xs leading-5 text-[#646072]">{kind === "receta"
      ? "Dicta cada medicamento y solo las dosis, frecuencias, duración, vía e instrucciones que indiques. La IA los ordena en las cajas; revisa cada dato antes de guardar."
      : "Dicta con tus palabras para qué es el certificado y lo que quieras dejar consignado. La IA ordena los campos y tú los revisas; este dictado solo llena el certificado."}</p>
    <LivePreviewText preview={livePreview} recording={status === "recording"} transcribing={status === "transcribing"} />
    {message && <p role="status" className="mt-2 text-xs font-medium text-[#1d6b4a]" data-testid="document-dictation-message">{message}</p>}
    {error && <p role="alert" className="mt-2 text-xs font-medium text-[#a43542]">{error}</p>}
  </div>;
}

/**
 * Botón «Mejorar redacción con IA», opcional, para el certificado escrito a mano (o ya dictado y corregido).
 * No guarda nada y deja volver al texto original. Si se escribe mientras la IA responde, no se pisa lo nuevo.
 */
export function RewriteDocumentButton({ kind, content, onApply }: { kind: DictatableDocumentKind; content: Record<string, string>; onApply: (content: Record<string, string>) => void }) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [change, setChange] = useState<{ before: Record<string, string>; after: Record<string, string> } | null>(null);
  const current = useRef(content);
  const alive = useRef(true);
  useEffect(() => { current.current = content; }, [content]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  // «Volver a mi texto» solo mientras los campos sigan como los dejó la IA: así no borra correcciones posteriores.
  const applied = change !== null && Object.entries(change.after).every(([key, value]) => (content[key] ?? "") === value);

  const rewrite = async () => {
    const sent = writtenDocumentText(kind, current.current);
    setError(""); setChange(null); setWorking(true);
    try {
      const response = await fetch("/api/documentos/dictado", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, transcript: sent, written: true }) });
      const data = await response.json() as { content?: Record<string, string>; error?: string };
      if (!response.ok || !data.content || !filledKeys(data.content).length) throw new Error(data.error || "No se pudo mejorar la redacción. Tu texto no se cambió.");
      if (!alive.current) return;
      if (writtenDocumentText(kind, current.current) !== sent) { setError("Cambiaste el texto mientras la IA respondía: no se aplicó. Toca el botón otra vez."); return; }
      const before = mergeRewrite(kind, current.current, {});
      const after = mergeRewrite(kind, before, data.content);
      onApply(after);
      setChange({ before, after });
    } catch (reason) { if (alive.current) setError(reason instanceof Error ? reason.message : "No se pudo mejorar la redacción. Tu texto no se cambió."); }
    finally { if (alive.current) setWorking(false); }
  };

  return <div className="mt-4" data-testid="document-rewrite">
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={() => void rewrite()} disabled={working || !canRewriteDocument(content)} data-testid="document-rewrite-button" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#594775] bg-white px-4 text-sm font-semibold text-[#594775] hover:bg-[#f9f4ef] disabled:cursor-not-allowed disabled:opacity-50">
        {working ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Sparkles className="size-4" aria-hidden="true" />}
        {working ? "Redactando…" : "Mejorar redacción con IA"}
      </button>
      {applied && <button type="button" onClick={() => { onApply(change.before); setChange(null); }} data-testid="document-rewrite-undo" className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-[#594775] underline"><Undo2 className="size-4" aria-hidden="true" />Volver a mi texto</button>}
    </div>
    <p className="mt-2 text-xs leading-5 text-[#646072]">Opcional: la IA redacta en lenguaje formal lo que escribiste. Revisa antes de guardar.</p>
    {applied && <p role="status" className="mt-1 text-xs font-medium text-[#1d6b4a]">Redacción aplicada. Compruébala; nada se guarda hasta «Guardar borrador».</p>}
    {error && <p role="alert" className="mt-1 text-xs font-medium text-[#a43542]">{error}</p>}
  </div>;
}
