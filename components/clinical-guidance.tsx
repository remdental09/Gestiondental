"use client";

import { useState } from "react";
import { ChevronDown, X } from "lucide-react";
import type { ClinicalResult } from "@/lib/clinical-alerts";

export type AnswerFollowUp = (id: string, v: string, basis: string) => Promise<void> | void;

const STYLE = {
  rojo: { box: "border-[#d62839] bg-[#fff0f1]", dot: "bg-[#d62839]", title: "text-[#8f1a27]", name: "Atención" },
  ambar: { box: "border-[#e0a100] bg-[#fff8e1]", dot: "bg-[#e0a100]", title: "text-[#5f4000]", name: "Revisar" },
} as const;

/**
 * Alertas clínicas en una línea cada una: rojo cambia lo que se hace hoy, ámbar pide un dato o una confirmación.
 * Un toque abre la conducta y su fuente; las preguntas se responden con un botón. No bloquea nada.
 */
export function ClinicalGuidance({ result, onAnswer }: { result: ClinicalResult; onAnswer: AnswerFollowUp }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const answer: AnswerFollowUp = async (id, v, basis) => {
    setBusy(id); setError("");
    try { await onAnswer(id, v, basis); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar la respuesta."); }
    finally { setBusy(""); }
  };
  if (!result.alerts.length && !result.answered.length) return null;
  return <div className="space-y-1.5" data-testid="clinical-guidance">
    {result.alerts.map(alert => {
      const style = STYLE[alert.level], question = alert.question;
      return <div key={alert.id} className={`rounded-lg border ${style.box}`} data-testid={`clinical-alert-${alert.id}`} data-level={alert.level}>
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 py-2 [&::-webkit-details-marker]:hidden">
            <span className={`size-2.5 shrink-0 rounded-full ${style.dot}`} role="img" aria-label={style.name}/>
            <span className={`flex-1 text-sm font-semibold leading-snug ${style.title}`}>{alert.title}</span>
            <ChevronDown className="size-4 shrink-0 text-[#6b6a7c] transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true"/>
          </summary>
          <div className="space-y-1.5 px-3 pb-2.5 text-sm text-[#35343f]">
            <p className="text-xs text-[#6b6a7c]">{alert.because}</p>
            <ul className="list-disc space-y-1 pl-4">{alert.actions.map(action => <li key={action}>{action}</li>)}</ul>
            {alert.sources.length > 0 && <p className="text-xs text-[#6b6a7c]">Fuente: {alert.sources.map((source, i) => <span key={source.url}>{i > 0 && " · "}<a href={source.url} target="_blank" rel="noopener noreferrer" className="underline">{source.label}</a></span>)}</p>}
          </div>
        </details>
        {question && <div className="px-3 pb-2.5">
          <p className="mb-1 text-xs font-medium text-[#35343f]">{question.text}</p>
          <div className="flex flex-wrap gap-1.5">{question.options.map(([value, label]) => <button key={value} type="button" disabled={!!busy} onClick={() => void answer(question.id, value, question.basis)}
            className="min-h-9 rounded-md border border-[#c9c7d6] bg-white px-2.5 text-xs font-semibold text-[#3b3355] disabled:opacity-50">{label}</button>)}</div>
        </div>}
      </div>;
    })}
    {result.answered.length > 0 && <ul className="flex flex-wrap gap-1.5" aria-label="Respuestas registradas">{result.answered.map(item => <li key={item.id}>
      <button type="button" disabled={!!busy} onClick={() => void answer(item.id, "", "")} title={`${item.text} Toca para cambiar la respuesta.`} aria-label={`Cambiar respuesta: ${item.text} ${item.answer}`}
        className="inline-flex min-h-7 items-center gap-1 rounded-full border border-[#dddbe6] bg-white px-2 text-xs text-[#6b6a7c]">{item.text} <strong>{item.answer}</strong><X className="size-3" aria-hidden="true"/></button>
    </li>)}</ul>}
    {error && <p role="alert" className="text-xs text-rose-800">{error}</p>}
  </div>;
}
