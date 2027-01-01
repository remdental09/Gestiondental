"use client";
import {mobilePerioDirect,directPerioHint,perioGate} from "@/lib/perio-handoff";
import {takePeriodontalVoice} from "@/lib/clinical-voice-owner";
import { useKeepAwake } from "@/components/use-keep-awake";
import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDentalNumbering } from "@/components/dental-numbering-settings";
import { formatFdi } from "@/app/clinical-data";
import { LivePreviewText, useLivePreview } from "@/components/live-preview-text";
import { createAudioTranscription } from "@/lib/dictation/audio-transcription";
import { describePerioDictation, parsePerioDictation, type PerioDictationResult } from "@/lib/dictation/perio-dictation";

type Phase = "idle" | "starting" | "recording" | "transcribing" | "review";

/**
 * Dictado exclusivo del periodontograma: graba, transcribe y propone las medidas por pieza y sitio.
 * No escribe en la evolución ni guarda nada: el profesional revisa y aplica al examen en curso.
 */
export function PerioDictation({ chileOf, onApply }: { chileOf: (fdi: number) => number; onApply: (result: PerioDictationResult) => void }) {
  const engine = useRef<ReturnType<typeof createAudioTranscription> | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  useKeepAwake(phase === "starting" || phase === "recording");
  const livePreview = useLivePreview();
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const { numbering } = useDentalNumbering();
  const [help, setHelp] = useState(false);
  const release=useRef<(()=>void)|undefined>(undefined);
  useEffect(() => () => {engine.current?.abort();release.current?.();}, []);
  const result = phase === "review" ? parsePerioDictation(text, numbering) : null;

  const start = () => {
    if(mobilePerioDirect()){setError(directPerioHint);return;}
    engine.current ??= createAudioTranscription();
    setError("");
    if (!engine.current.isSupported()) { setError(engine.current.unsupportedMessage()); setPhase("review"); return; }
    const giveBack=takePeriodontalVoice();
    if(!giveBack){setError("Termina primero el dictado guiado.");return;}
    if(perioGate(true)==="overlap"){giveBack();setError("Niza sigue con audio activo. No se inició el dictado.");return;}
    release.current=giveBack;
    setPhase("starting");
    livePreview.reset();
    engine.current.start(phase === "review" ? text : "", {
      onStatus: status => { if (status === "recording") setPhase("recording"); if (status === "transcribing") setPhase("transcribing"); },
      ...livePreview.handlers,
      onTranscript: heard => setText(heard),
      onError: message => { giveBack(); setError(message); setPhase("review"); },
      onEnd: () => {giveBack();setPhase("review");},
    });
  };
  const stop = () => { setPhase("transcribing"); engine.current?.stop(); };
  const discard = () => { engine.current?.abort();release.current?.(); setText(""); setError(""); setPhase("idle"); };
  const busy = phase === "starting" || phase === "transcribing";

  return <div data-back={phase === "starting" || phase === "recording" || phase === "transcribing" ? "retener" : undefined} className="mb-3 rounded-lg border border-[#e8ded6] bg-white p-2.5">
    <div className="flex flex-wrap items-center gap-2">
      {phase === "recording"
        ? <Button type="button" onClick={stop} className="bg-rose-700 hover:bg-rose-800"><Square className="size-4" /> Detener y revisar</Button>
        : <Button type="button" variant="outline" onClick={start} disabled={busy}><Mic className="size-4" /> {phase === "review" ? "Seguir dictando" : "Dictado libre"}</Button>}
      <span role="status" className="text-xs text-[#646072]">{phase === "starting" ? "Preparando el micrófono…" : phase === "recording" ? "Grabando. Di pieza, cara y los tres números de mesial a distal." : phase === "transcribing" ? "Transcribiendo…" : phase === "idle" ? "Sin guía: dictas pieza, cara y valores de corrido." : ""}</span>
      <button type="button" className="ml-auto text-xs font-medium text-[#594775] underline" aria-expanded={help} onClick={() => setHelp(value => !value)}>Cómo dictar</button>
    </div>
    {help && <div className="mt-2 space-y-1 rounded-md bg-[#fbf8f5] p-2 text-xs leading-5 text-[#4b3f5e]">
      <p><strong>Pieza, cara y tres números de mesial a distal:</strong> «uno seis vestibular tres dos cuatro, palatino cinco seis cinco».</p>
      <p><strong>Margen:</strong> «margen cero uno uno», «recesión dos dos uno», «margen menos uno» si la encía cubre la UAC.</p>
      <p><strong>Sangrado y supuración:</strong> «sangrado mesial y distal», «sangrado» solo marca los tres sitios de la cara, «supuración distal».</p>
      <p><strong>Un sitio suelto:</strong> «mesiovestibular siete», «distolingual seis». <strong>Otros:</strong> «movilidad dos», «furca uno».</p>
      <p>«Uno seis» o «1.6» es FDI; {numbering === "chile" ? "«pieza 14» sin más es la 14 chilena" : numbering === "fdi" ? "«pieza 14» sin más es la 1.4" : "di el punto, porque no se pudo leer tu nomenclatura"}, según tu Configuración. El audio se envía a OpenAI solo para transcribirlo.</p>
    </div>}
    <LivePreviewText preview={livePreview} recording={phase === "recording"} transcribing={phase === "transcribing"} />
    {error && <p role="alert" className="mt-2 rounded-md bg-rose-50 p-2 text-xs text-rose-900">{error}</p>}
    {phase === "review" && <div className="mt-2 space-y-2">
      <label className="block text-xs font-medium text-[#4b3f5e]">Lo dictado (puedes corregirlo o escribirlo)
        <textarea value={text} onChange={event => setText(event.target.value)} rows={2} className="mt-1 block w-full rounded-md border border-[#e9e0d8] p-2 text-sm" placeholder="uno seis vestibular tres dos cuatro…" />
      </label>
      {result && result.teeth.length > 0 ? <ul className="space-y-1 text-xs text-[#38304a]">
        {result.teeth.map(item => <li key={item.tooth} className="rounded-md bg-[#fbf8f5] p-2"><strong>Pieza FDI {formatFdi(item.tooth)}</strong> <span className="text-[#646072]">· chilena {chileOf(item.tooth)}</span>{describePerioDictation(item).map(line => <span key={line} className="block">{line}</span>)}</li>)}
      </ul> : <p className="text-xs text-[#646072]">{text.trim() ? "No se reconoció ninguna medida. Revisa el texto o mira «Cómo dictar»." : "Aún no hay texto."}</p>}
      {result && result.ignored.length > 0 && <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-950">No se entendió y no se aplicará: {result.ignored.join(", ")}.</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={!result?.teeth.length} onClick={() => { if (result) { onApply(result); setText(""); setError(""); setPhase("idle"); } }} className="bg-[#594775] hover:bg-[#4b3b62]">Aplicar al examen</Button>
        <Button type="button" variant="outline" onClick={discard}>Descartar</Button>
      </div>
    </div>}
  </div>;
}
