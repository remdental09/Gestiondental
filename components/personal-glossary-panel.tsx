"use client";

import { useEffect, useState } from "react";
import { styleLabels, type ExpressionHint } from "@/lib/dictation/expression";
import { BookA, Trash2 } from "lucide-react";

type Term = { id: number; heard: string; written: string; hits: number; active: boolean };
type State = { style?: { reinforceFidelity:boolean; samples:number; corrections:number; hints:ExpressionHint[] } | null; terms: Term[]; enabled: boolean; activateAt: number };

/**
 * «Mi glosario»: lo que el dictado de este usuario aprendió de sus propias correcciones. Cada usuario ve y borra solo lo suyo,
 * puede olvidarlo todo y apagar el aprendizaje (apagado, tampoco se aplica lo aprendido).
 */
export function PersonalGlossaryPanel() {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const response = await fetch("/api/dictation/glosario", { cache: "no-store" });
      const data = await response.json() as State & { error?: string };
      if (!response.ok) throw new Error(data.error || "No se pudo leer tu glosario.");
      setState(data); setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo leer tu glosario."); }
  };
  useEffect(() => { void load(); }, []);

  const send = async (method: "PUT" | "DELETE", body: unknown) => {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/dictation/glosario", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || "No se pudo guardar.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar."); }
    finally { setBusy(false); }
  };

  const active = state?.terms.filter((term) => term.active) ?? [];
  const learning = state?.terms.filter((term) => !term.active) ?? [];
  return <section className="space-y-3" data-testid="personal-glossary">
    <div className="flex items-start gap-2">
      <BookA className="mt-0.5 size-5 shrink-0 text-[#594775]" aria-hidden="true" />
      <div>
        <h3 className="text-lg font-semibold text-[#37353e]">Mi glosario del dictado</h3>
        <p className="mt-1 text-sm text-[#646072]">Cuando corriges a mano una palabra mal oída en el dictado {state ? `${state.activateAt} veces` : "dos veces"}, tu dictado la aprende y la corrige solo (la verás en «Texto corregido» como «tu glosario»). Es solo tuyo: no cambia el dictado de tus colegas. Se guardan solo palabras sueltas, nunca frases, cifras ni nombres de pacientes.</p>
      </div>
    </div>
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {!state ? (!error && <p className="text-sm text-[#646072]" role="status">Cargando tu glosario…</p>) : <>
      <label className="flex min-h-11 items-center gap-3 rounded-lg border border-[#dfd8d2] bg-[#fbf8f5] px-3 text-sm font-medium text-[#37353e]">
        <input type="checkbox" className="size-5" checked={state.enabled} disabled={busy} onChange={(event) => void send("PUT", { enabled: event.target.checked })} data-testid="personal-glossary-enabled" />
        Aprender de mis correcciones
      </label>
      {!state.enabled && <p className="text-xs text-[#6e6b7b]">Apagado: tu dictado no aprende nada nuevo ni aplica lo que ya aprendió. Lo guardado se conserva hasta que lo borres.</p>}
      <div className="space-y-2 rounded-lg border border-[#dfd8d2] p-3 text-sm text-[#494552]" data-testid="expression-profile">
        <h4 className="font-semibold text-[#37353e]">Mi forma de dictar</h4>
        <p>Al confirmar una evolución, SpeakDent compara el dictado, la propuesta y tu revisión. Para aprender tu estilo guarda indicadores sin copiar el texto. Las preferencias son tuyas en este espacio.</p>
        {!state.enabled ? <p>Aprendizaje y sugerencias en pausa.</p> : !state.style ? <p>No se pudo consultar tu estilo.</p> : <>
          <p>Últimos 30 días, hasta 40 evoluciones. Revisadas {state.style.samples} · Con correcciones {state.style.corrections}</p>
          {state.style.reinforceFidelity && <p>Revisión reforzada de cifras, piezas y sentido de lo dictado.</p>}
          {state.style.hints.length ? <ul className="list-disc pl-5">{state.style.hints.map(h=><li key={h}>{styleLabels[h]}</li>)}</ul>
            : <p>Una preferencia requiere tres correcciones coincidentes entre las últimas cuatro de redacción.</p>}
        </>}
        {(!state.enabled || !!state.style?.samples) && <button type="button" className="min-h-10 rounded-lg border border-[#dfd8d2] px-3 font-medium hover:bg-[#fbf8f5]" disabled={busy}
          onClick={()=>{ if (window.confirm("¿Olvidar tus preferencias de redacción en este espacio? Se conservan las evoluciones y las palabras del glosario.")) void send("DELETE",{style:true}); }}>Olvidar mi estilo</button>}
      </div>
      {state.terms.length === 0 ? <p className="rounded-lg border border-dashed border-[#e9e0d8] p-3 text-sm text-[#6e6b7b]">Todavía no ha aprendido ninguna palabra.</p> : <>
        {[["Ya se corrigen solas", active], ["Aprendiendo (corregidas una vez)", learning]].map(([title, list]) => (list as Term[]).length > 0 && <div key={title as string}>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#646072]">{title as string}</p>
          <ul className="mt-1 flex flex-wrap gap-2">{(list as Term[]).map((term) => <li key={term.id} className="inline-flex min-h-9 items-center gap-1 rounded-full border border-[#dfd8d2] bg-white pl-3 text-sm" data-testid="personal-glossary-term">
            <span className="text-rose-800 line-through">{term.heard}</span><span aria-hidden="true">→</span><span className="font-medium text-emerald-900">{term.written}</span>
            <button type="button" disabled={busy} onClick={() => void send("DELETE", { id: term.id })} aria-label={`Olvidar «${term.written}»`} className="rounded-full p-2 text-[#5b5769] hover:bg-[#f8f2ed]"><Trash2 className="size-4" /></button>
          </li>)}</ul>
        </div>)}
        <button type="button" disabled={busy} onClick={() => { if (window.confirm("¿Olvidar todas las palabras que aprendió tu dictado?")) void send("DELETE", { all: true }); }} className="min-h-10 rounded-lg border border-[#dfd8d2] px-3 text-sm font-medium text-[#5b5769] hover:bg-[#fbf8f5]" data-testid="personal-glossary-forget-all">Olvidar todas las palabras</button>
      </>}
    </>}
  </section>;
}
