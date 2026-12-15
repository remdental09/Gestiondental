"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, CircleHelp, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { searchTopics, topicsFor, type HelpGo, type HelpTopic } from "@/lib/help-guide";
import { HELP_DAILY_LIMIT } from "@/lib/help-quota";

type Entry = { question: string; answer: string; topics: string[]; notice?: string };

const BY_PLACE: Record<string, string[]> = {
  Evoluciones: ["dictar", "rectificar", "escribir-evolucion"], Odontograma: ["odontograma", "pieza", "dictar"], Periodontograma: ["periodontograma"],
  Presupuestos: ["presupuesto", "presupuesto-avance", "aranceles"], Pacientes: ["paciente-nuevo", "preingreso", "exportar-importar"], Agenda: ["agenda", "google-calendar", "controles"],
  Caja: ["caja"], "Documentación": ["documentos", "firma"], "Configuración": ["equipo", "exportar-importar"], Aranceles: ["aranceles"], Controles: ["controles"],
};
const COMMON = ["dictar", "rectificar", "odontograma", "presupuesto", "paciente-nuevo", "agenda"];

/** Botón flotante «Ayuda»: preguntas en lenguaje corriente, temas por pantalla y «Llévame ahí». */
export function HelpPanel({ role, place, onGo }: { role: string; place: string; onGo: (go: HelpGo) => void }) {
  const [open, setOpen] = useState(false), [question, setQuestion] = useState(""), [busy, setBusy] = useState(false);
  const [log, setLog] = useState<Entry[]>([]), [error, setError] = useState(""), [showAll, setShowAll] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const topics = topicsFor(role);
  const byId = (id: string) => topics.find(topic => topic.id === id);
  const found = (ids: string[]) => ids.map(byId).filter((topic): topic is HelpTopic => !!topic);
  const suggested = found([...new Set([...(BY_PLACE[place] ?? []), ...COMMON])]).slice(0, 6);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "nearest" }); }, [log, busy]);

  const go = (target: HelpGo) => { setOpen(false); onGo(target); };
  const showTopic = (topic: HelpTopic) => { setError(""); setLog(previous => [...previous, { question: topic.title, answer: "", topics: [topic.id] }]); };
  const ask = async () => {
    const asked = question.trim();
    if (asked.length < 3 || busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/ayuda", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: asked, role, place, history: log.filter(entry => entry.answer).slice(-3) }) });
      const data = await response.json() as { answer?: string; topics?: string[]; notice?: string; error?: string; remaining?: number };
      if (!response.ok) throw new Error(data.error || "No se pudo responder.");
      setLog(previous => [...previous, { question: asked, answer: data.answer ?? "", topics: data.topics ?? [], notice: data.notice }]);
      if (typeof data.remaining === "number") setRemaining(data.remaining);
      setQuestion("");
    } catch (failure) {
      const local = searchTopics(asked, topics);
      if (local.length) { setLog(previous => [...previous, { question: asked, answer: "", topics: local.map(topic => topic.id), notice: "No hubo conexión con la IA: estos temas de la guía pueden servirte." }]); setQuestion(""); }
      else setError(failure instanceof Error ? failure.message : "No se pudo responder.");
    } finally { setBusy(false); }
  };

  const chip = (topic: HelpTopic) => <button key={topic.id} type="button" onClick={() => showTopic(topic)} className="min-h-11 rounded-xl border border-[#e9e0d8] bg-white px-3 py-2 text-left text-sm font-medium text-[#594775] hover:border-[#a29cbb] hover:bg-[#fbf8f5]" data-testid="help-topic">{topic.title}</button>;
  const goButton = (topic: HelpTopic) => topic.go && <Button type="button" size="sm" variant="outline" className="mt-2 min-h-10 border-[#594775] bg-white text-[#594775]" onClick={() => go(topic.go!)} data-testid="help-go">Llévame a {"section" in topic.go ? topic.go.section : topic.go.label}<ArrowRight className="ml-2 size-4"/></Button>;

  return <>
    <button type="button" onClick={() => setOpen(true)} aria-label="Abrir Ayuda" title="Consulta la ayuda y las funciones de SpeakDent" className="fixed bottom-[max(16px,env(safe-area-inset-bottom))] right-4 z-30 flex size-9 items-center justify-center rounded-full bg-[#594775] text-white shadow-md hover:bg-[#4b3b62] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#473a6d] print:hidden" data-testid="help-open"><CircleHelp className="size-5" aria-hidden="true"/></button>
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent className="flex w-full flex-col gap-0 bg-[#fbf8f5] p-0 sm:max-w-md">
        <SheetHeader className="border-b border-[#e9e0d8] bg-white p-4 pr-12"><SheetTitle>Ayuda de SpeakDent</SheetTitle><SheetDescription>Pregunta cómo hacer algo. No escribas nombres ni datos de pacientes.</SheetDescription></SheetHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {log.map((entry, index) => <div key={index} className="space-y-2" data-testid="help-entry">
            <p className="ml-8 rounded-2xl rounded-br-sm bg-[#594775] px-3 py-2 text-sm text-white">{entry.question}</p>
            <div className="rounded-2xl rounded-bl-sm border border-[#e9e0d8] bg-white p-3 text-sm leading-6 text-[#37353e]">
              {entry.notice && <p className="mb-2 text-xs text-amber-800">{entry.notice}</p>}
              {entry.answer ? <><p className="whitespace-pre-wrap">{entry.answer}</p>{found(entry.topics).slice(0, 1).map(topic => <div key={topic.id}>{goButton(topic)}</div>)}</>
                : found(entry.topics).map(topic => <div key={topic.id} className="mb-3 last:mb-0"><p className="font-semibold">{topic.title}</p><ol className="mt-1 list-decimal space-y-1 pl-5">{topic.steps.map(step => <li key={step}>{step}</li>)}</ol>{goButton(topic)}</div>)}
              {!entry.answer && !found(entry.topics).length && <p>No encontré ese tema en la guía. Escríbenos por «Contáctanos».</p>}
            </div>
          </div>)}
          {busy && <p role="status" className="text-sm text-[#646072]">Buscando la respuesta…</p>}
          <div ref={endRef}/>
          <div><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#6e6b7b]">{showAll ? "Todos los temas" : "Preguntas frecuentes"}</p>
            <div className="grid gap-2">{(showAll ? topics : suggested).map(chip)}</div>
            <button type="button" className="mt-2 min-h-11 text-sm font-medium text-[#594775] underline" onClick={() => setShowAll(value => !value)} data-testid="help-all">{showAll ? "Ver menos" : "Ver todos los temas"}</button>
          </div>
        </div>
        <form className="border-t border-[#e9e0d8] bg-white p-3 pb-[max(12px,env(safe-area-inset-bottom))]" onSubmit={event => { event.preventDefault(); void ask(); }}>
          {error && <p role="alert" className="mb-2 text-sm text-[#a43542]">{error}</p>}
          <div className="flex gap-2">
            <input aria-label="Tu pregunta" value={question} maxLength={500} onChange={event => setQuestion(event.target.value)} placeholder="¿Cómo hago un presupuesto?" className="min-h-11 min-w-0 flex-1 rounded-lg border border-[#dfd8d2] px-3 text-base" data-testid="help-question"/>
            <Button type="submit" className="min-h-11 bg-[#594775] hover:bg-[#4b3b62]" disabled={busy || question.trim().length < 3} aria-label="Preguntar" data-testid="help-send"><Send className="size-4"/></Button>
          </div>
          <p className="mt-2 text-xs text-[#6e6b7b]" data-testid="help-quota">{remaining === null ? `Hasta ${HELP_DAILY_LIMIT} preguntas con IA al día.` : `Te quedan ${remaining} de ${HELP_DAILY_LIMIT} preguntas con IA hoy.`} Los temas de la guía no tienen límite.</p>
        </form>
      </SheetContent>
    </Sheet>
  </>;
}
