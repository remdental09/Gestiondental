"use client";
import { useMemo, useState } from "react";
import type { DictationHandlers } from "@/lib/dictation/transcription";

type PreviewState = { text: string; status: "connecting" | "live" | "unavailable"; reason: string };
const EMPTY: PreviewState = { text: "", status: "connecting", reason: "" };

/**
 * Texto en vivo para los dictados que solo usan el texto final. Pasar `handlers` a `engine.start` y llamar
 * `reset` antes: el texto provisional queda aparte y nunca se confunde con la transcripción definitiva.
 */
export function useLivePreview() {
  const [state, setState] = useState<PreviewState>(EMPTY);
  const handlers = useMemo<Required<Pick<DictationHandlers, "onPreview" | "onPreviewStatus">>>(() => ({
    onPreview: text => setState(current => ({ ...current, text })),
    onPreviewStatus: (status, reason) => setState(current => ({ ...current, status, reason: status === "unavailable" ? reason ?? "" : "" })),
  }), []);
  const reset = useMemo(() => () => setState(EMPTY), []);
  return { ...state, handlers, reset };
}

/** `recording`: micrófono abierto; `transcribing`: esperando el texto definitivo (se mantiene lo ya visto). */
export function LivePreviewText({ preview, recording, transcribing = false }: { preview: PreviewState; recording: boolean; transcribing?: boolean }) {
  if (recording || (transcribing && preview.text)) return <div data-testid="live-preview" className="mt-2 rounded-lg border border-[#e6dcd3] bg-[#fcf9f7] p-3">
    <p role="status" className="text-xs font-semibold text-[#594775]">{transcribing ? "Afinando el texto…" : preview.status === "live" ? "Texto en vivo" : preview.status === "unavailable" ? "El texto aparecerá al detener" : "Conectando texto en vivo…"}</p>
    {preview.text && <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-base leading-relaxed text-[#2d243d]">{preview.text}</p>}
  </div>;
  if (preview.reason) return <p role="status" data-testid="preview-problem" className="mt-2 text-xs text-[#646072]">El texto en vivo no funcionó en este dictado (código: {preview.reason}). El texto final sale del audio completo.</p>;
  return null;
}
