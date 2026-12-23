"use client";
/**
 * Dicta lo hecho en esta etapa: graba, transcribe y la IA la redacta en lenguaje clínico
 * ordenado (el dictado suele salir desordenado). Se ve también la rectificación palabra por
 * palabra (tachado = como se dictó, verde = corregido) para revisar que se entendió bien.
 * El profesional elige qué versión agregar a la nota; nada se guarda sin su toque.
 */
import { useKeepAwake } from "@/components/use-keep-awake";
import { useEffect, useRef, useState } from "react";
import { Mic, MicOff } from "lucide-react";
import { AUDIO_DICTATION_NOTICE, createAudioTranscription } from "@/lib/dictation/audio-transcription";
import { useDentalNumbering } from "@/components/dental-numbering-settings";
import { dictationWithNumbering } from "@/lib/dental-numbering-preference";
import { useTextCorrection, WordDiffView } from "@/components/text-correction";

export function StageDictation({ onInsert, disabled }: { onInsert: (text: string) => void; disabled?: boolean }) {
  const engine = useRef(createAudioTranscription());
  const heard = useRef({ text: "", interim: "" });
  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  useKeepAwake(listening);
  const [transcript, setTranscript] = useState("");
  const [interim, setInterim] = useState("");
  const [error, setError] = useState("");
  const [retryable, setRetryable] = useState(false);
  const correction = useTextCorrection();
  const { numbering } = useDentalNumbering();
  const [supported, setSupported] = useState(true);
  useEffect(() => { setSupported(engine.current.isSupported()); }, []);

  if (!supported) return null;

  const afterDictation = () => {
    const text = heard.current.text.trim();
    if (text.length >= 3) void correction.correct(text);
  };

  const start = () => {
    setOpen(true);
    setError("");
    setRetryable(false);
    correction.reset();
    heard.current = { text: transcript, interim: "" };
    engine.current.start(transcript, {
      onStatus: (status) => { setTranscribing(status === "transcribing"); setListening(status === "starting" || status === "recording"); },
      onTranscript: (text, spoken) => { heard.current = { text, interim: spoken }; setTranscript(text); setInterim(spoken); },
      onError: (message) => { setError(message); setRetryable(!!engine.current.hasPendingAudio?.()); setListening(false); setInterim(""); },
      onEnd: () => { setListening(false); setInterim(""); afterDictation(); },
    });
  };
  const stop = () => { setTranscribing(true); setListening(false); engine.current.stop(); };

  const insert = (text: string) => {
    text = text.trim();
    if (text) onInsert(dictationWithNumbering(text, numbering));
    setOpen(false);
    setTranscript("");
    setInterim("");
    correction.reset();
  };
  const discard = () => { setOpen(false); setTranscript(""); setInterim(""); setError(""); correction.reset(); };

  return <div data-back={listening || transcribing || retryable ? "retener" : undefined} className="space-y-2" data-testid="stage-dictation">
    <button type="button" disabled={disabled || transcribing} onClick={listening ? stop : start}
      className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm font-semibold ${listening ? "border-[#a43542] bg-[#a43542] text-white" : "border-[#594775] bg-white text-[#594775] hover:bg-[#f9f4ef]"} disabled:opacity-50`}
      data-testid="stage-dictation-mic">
      {listening ? <><MicOff className="size-4" aria-hidden="true"/>Detener</> : <><Mic className="size-4" aria-hidden="true"/>Dictar esta etapa</>}
    </button>
    {open && <div className="space-y-2 rounded-xl border border-[#e9e0d8] bg-[#fbf8f5] p-3">
      {listening && <p role="status" className="text-sm font-medium text-[#594775]">Escuchando en español de Chile… di todo el procedimiento hecho.</p>}
      <p className="rounded-lg bg-sky-50 p-2 text-xs leading-5 text-sky-950" role="note">{AUDIO_DICTATION_NOTICE}</p>
      {transcribing && <p role="status" aria-live="polite" className="rounded-lg bg-sky-50 p-2 text-sm font-medium text-sky-950">Transcribiendo el audio…</p>}
      {error && <p role="alert" className="text-sm text-[#a43542]">{error}</p>}
      {retryable && <button type="button" className="text-sm font-semibold text-[#594775] underline" onClick={() => { setError(""); setRetryable(false); engine.current.retry?.(); }} data-testid="stage-dictation-retry">Reintentar la transcripción</button>}
      {(transcript || interim) && <p className="whitespace-pre-wrap rounded-lg border border-[#e6dcd3] bg-white p-2 text-sm" data-testid="stage-dictation-transcript">{interim ? `${transcript} ${interim}`.trim() : transcript}</p>}
      {correction.correcting && <div role="alert" aria-live="assertive" className="flex items-start gap-3 rounded-lg border-2 border-red-600 bg-red-600 p-3 text-white shadow-md" data-testid="stage-dictation-correcting">
        <span className="mt-0.5 size-5 shrink-0 animate-spin rounded-full border-2 border-white border-t-transparent motion-reduce:animate-none" aria-hidden="true"/>
        <div><p className="font-bold uppercase tracking-wide">La IA está rectificando</p><p className="mt-0.5 text-sm">Ordena el dictado en lenguaje clínico y corrige ortografía y términos dentales. Revisa antes de agregarlo.</p></div>
      </div>}
      {correction.error && <p role="alert" className="text-sm text-[#a43542]">{correction.error}</p>}
      {correction.result && !correction.correcting && <>
        <WordDiffView before={correction.result.source} after={correction.result.text} testId="stage-dictation-diff"/>
        {correction.result.redraftedNote && <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3" data-testid="stage-dictation-redrafted">
          <h4 className="text-sm font-semibold">Nota redactada</h4>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-6">{correction.result.redraftedNote}</p>
        </div>}
      </>}
      {!listening && !transcribing && transcript.trim().length >= 3 && <div className="flex flex-wrap gap-2">
        {correction.result?.redraftedNote
          ? <button type="button" disabled={disabled} className="min-h-11 flex-1 rounded-xl bg-[#594775] px-4 text-sm font-semibold text-white hover:bg-[#4b3b62] disabled:opacity-50" onClick={() => insert(correction.result!.redraftedNote!)} data-testid="stage-dictation-insert">Agregar nota redactada</button>
          : <button type="button" disabled={disabled} className="min-h-11 flex-1 rounded-xl bg-[#594775] px-4 text-sm font-semibold text-white hover:bg-[#4b3b62] disabled:opacity-50" onClick={() => insert(correction.result?.text || transcript)} data-testid="stage-dictation-insert">Agregar a la nota</button>}
        {correction.result?.redraftedNote && <button type="button" disabled={disabled} className="min-h-11 rounded-xl border border-[#594775] px-4 text-sm font-semibold text-[#594775]" onClick={() => insert(correction.result?.text || transcript)} data-testid="stage-dictation-insert-raw">Agregar transcripción corregida</button>}
        <button type="button" className="min-h-11 rounded-xl border border-[#594775] px-4 text-sm font-semibold text-[#594775]" onClick={discard} data-testid="stage-dictation-discard">Descartar</button>
      </div>}
    </div>}
  </div>;
}
