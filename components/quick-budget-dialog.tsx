"use client";

import { useDentalNumbering } from "@/components/dental-numbering-settings";
import { useKeepAwake } from "@/components/use-keep-awake";
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { Mic, MicOff, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { arancelFor } from "@/components/budget-plan";
import { LivePreviewText, useLivePreview } from "@/components/live-preview-text";
import { createAudioTranscription, AUDIO_DICTATION_NOTICE } from "@/lib/dictation/audio-transcription";
import { parseQuickBudget, quickRowToItem, QUICK_BUDGET_EXAMPLE, type QuickRow } from "@/lib/quick-budget";
import { prestacionByCode, prestacionLabel } from "@/lib/prestaciones-catalog";
import { zoneSummary } from "@/lib/treatment-zones";
import { formatFdiTooth, fdiToChile, type ToothNumbering } from "@/lib/tooth-numbering";
import type { BudgetItem } from "@/lib/budget-plans";

type Own = { id: number; name: string; price: number | null };
const money = (amount: number) => "$" + amount.toLocaleString("es-CL");
const whereOf = (row: QuickRow) => row.zone ? zoneSummary(row.zone) : row.teeth.length ? `FDI ${row.teeth.map(formatFdiTooth).join(", ")} · Ch. ${row.teeth.map(fdiToChile).join(", ")}` : "General";

export function QuickBudgetDialog({ open, onOpenChange, onCreate, originMismatch=false }: { open: boolean; onOpenChange: (open: boolean) => void; onCreate: (title: string, items: BudgetItem[]) => Promise<void>; originMismatch?: boolean }) {
  const busy = useRef(false);
  return <Dialog open={open} onOpenChange={next => { if (!next && busy.current) return; onOpenChange(next); }}>{open && <QuickBudgetBody busy={busy} onClose={() => onOpenChange(false)} onCreate={onCreate} originMismatch={originMismatch} />}</Dialog>;
}

function QuickBudgetBody({ busy, onClose, onCreate, originMismatch }: { busy: MutableRefObject<boolean>; onClose: () => void; onCreate: (title: string, items: BudgetItem[]) => Promise<void>; originMismatch: boolean }) {
  const engine = useRef(createAudioTranscription());
  const livePreview = useLivePreview();
  const [text, setText] = useState("");
  const { numbering: preferredNumbering } = useDentalNumbering();
  const [chosenNumbering, setNumbering] = useState<ToothNumbering | null>(null);
  const numbering = chosenNumbering ?? preferredNumbering ?? "fdi";
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  useKeepAwake(listening);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [customs, setCustoms] = useState<Own[]>([]);
  const [personalOnly, setPersonalOnly] = useState(true);
  const [pricesState, setPricesState] = useState<"loading" | "ready" | "failed">("loading");
  // Cambios del profesional sobre lo entendido: prestación elegida y filas quitadas.
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  useEffect(() => {
    let cancelled = false;
    const live = engine.current;
    Promise.all([
      fetch("/api/aranceles").then(r => r.ok ? r.json() as Promise<{ personalOnly?: boolean; prices?: Record<string, number> }> : Promise.reject(new Error("aranceles"))),
      fetch("/api/aranceles/custom").then(r => r.ok ? r.json() as Promise<{ items?: Own[] }> : Promise.reject(new Error("aranceles"))),
    ]).then(([own, custom]) => { if (cancelled) return; setPersonalOnly(own.personalOnly === true); setPrices(own.prices ?? {}); setCustoms(custom.items ?? []); setPricesState("ready"); }).catch(() => { if (!cancelled) setPricesState("failed"); });
    return () => { cancelled = true; live.abort(); };
  }, []);

  const parsed = useMemo(() => parseQuickBudget(text, numbering, personalOnly), [text, numbering, personalOnly]);
  const rows = useMemo(() => parsed.rows.filter(row => !removed.has(row.id)).map(row => {
    if (personalOnly) {
      const fold = (s:string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
      const exact = customs.filter(item => fold(item.name) === fold(row.label));
      const selected = picked[row.id] ? customs.find(item => String(item.id) === picked[row.id]) : exact.length === 1 ? exact[0] : undefined;
      return {...row, customTariffId:selected?.id, label:selected?.name ?? row.label, needsChoice:!selected && customs.length > 0,
        options:customs.filter(item => item !== selected).map(item => ({code:String(item.id),name:item.name}))};
    }
    const code = picked[row.id] ?? row.code;
    const found = code ? prestacionByCode(code) : undefined;
    return { ...row, customTariffId:undefined, code: found ? found.code : null, label: found ? prestacionLabel(found.name) : row.label, needsChoice: !found };
  }), [parsed, picked, removed, personalOnly, customs]);
  const items = rows.map(row => { const base = {...quickRowToItem(row, 0), ...(row.customTariffId ? {customTariffId:row.customTariffId} : {})}; return { ...base, amount: arancelFor(base, prices, customs) ?? 0 }; });
  const total = items.reduce((sum, item) => sum + item.amount, 0);
  const undefinedCount = items.filter(item => item.amount === 0).length;

  const changeText = (value: string) => { setText(value); setPicked({}); setRemoved(new Set()); };
  const start = () => {
    setError("");
    if (!engine.current.isSupported()) { setError(engine.current.unsupportedMessage()); return; }
    setListening(true);
    livePreview.reset();
    engine.current.start(text, {
      onStatus: status => { setTranscribing(status === "transcribing"); setListening(status === "starting" || status === "recording"); },
      ...livePreview.handlers,
      onTranscript: value => changeText(value),
      onError: message => { setError(message); setListening(false); setTranscribing(false); },
      onEnd: () => { setListening(false); setTranscribing(false); },
    });
  };
  const stop = () => { setTranscribing(true); setListening(false); engine.current.stop(); };

  const create = async () => {
    if (busy.current) return;
    if (!items.length) { setError("Dicta al menos una pieza con su tratamiento."); return; }
    if (items.length > 30) { setError("Un plan admite hasta 30 prestaciones: divide el dictado en dos presupuestos."); return; }
    busy.current = true; setSaving(true); setError("");
    try {
      const date = new Intl.DateTimeFormat("es-CL", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Santiago" }).format(new Date());
      await onCreate(`Presupuesto rápido · ${date}`, items);
      busy.current = false;
      onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo crear el presupuesto."); setSaving(false); busy.current = false; }
  };

  if(originMismatch)return <DialogContent><DialogHeader><DialogTitle>Borrador de otra ficha o espacio</DialogTitle><DialogDescription>El dictado permanece en su ficha original y no se guardará aquí. Puedes volver a la ficha original mediante navegación o descartar este borrador.</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" disabled={saving} onClick={onClose}>Descartar borrador rápido</Button></DialogFooter></DialogContent>;
  return <DialogContent data-back={listening || transcribing ? "retener" : undefined} className="max-h-[92vh] overflow-y-auto sm:max-w-7xl">
    <DialogHeader>
      <DialogTitle>Presupuesto rápido por dictado</DialogTitle>
      <DialogDescription>Di dónde y qué, tramo a tramo: «{QUICK_BUDGET_EXAMPLE}». Puedes saltarte piezas. Los valores salen de tus aranceles; si falta uno queda «por definir».</DialogDescription>
    </DialogHeader>
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="lg" className={`min-h-12 ${listening ? "fx-mic-live bg-[#a43542] hover:bg-[#8a2c37]" : "bg-[#594775] hover:bg-[#4b3b62]"}`} disabled={transcribing || saving} onClick={listening ? stop : start}>
          {listening ? <MicOff className="mr-2 size-5" /> : <Mic className="mr-2 size-5" />}{listening ? "Detener" : text ? "Seguir dictando" : "Empezar a dictar"}
        </Button>
        <div role="radiogroup" aria-label="Numeración de las piezas" className="flex overflow-hidden rounded-lg border border-[#e9e0d8]">
          {([["fdi", "FDI"], ["chile", "Chilena"]] as const).map(([value, label]) => <button key={value} type="button" role="radio" aria-checked={parsed.numbering === value} onClick={() => setNumbering(value)} className={"min-h-12 px-3 " + (parsed.numbering === value ? "bg-[#594775] text-white" : "bg-white")}>{label}</button>)}
        </div>
      </div>
      {transcribing && <p role="status" className="rounded-lg bg-sky-50 p-3 font-medium text-sky-950">Transcribiendo el audio…</p>}
      {listening && <p role="status" className="font-medium text-[#594775]">Escuchando… di «36 exodoncia», «14 15 resina dos caras»; con puntos (3.6) siempre es FDI.</p>}
      <LivePreviewText preview={livePreview} recording={listening} transcribing={transcribing} />
      <p className="rounded-lg bg-sky-50 p-3 text-xs leading-5 text-sky-950">{AUDIO_DICTATION_NOTICE}</p>
      <label className="block space-y-1.5 font-medium">Lo dictado (editable)
        <Textarea rows={4} lang="es-CL" spellCheck={false} className="field-sizing-fixed text-base sm:text-sm" value={text} onChange={event => changeText(event.target.value)} placeholder={QUICK_BUDGET_EXAMPLE} />
      </label>
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-950">{error}</p>}
      {parsed.leftovers.length > 0 && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-950">Corrige el dictado para poder crear el presupuesto: {parsed.leftovers.join("; ")}.</p>}
      {pricesState === "failed" && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-950">No se pudo leer tu arancel: los valores quedarán «por definir».</p>}
      {rows.length > 0 && <ul className="space-y-2" aria-label="Prestaciones entendidas">
        {rows.map((row, index) => {
          const options = row.options.filter(option => option.code !== row.code);
          return <li key={row.id} className="rounded-xl border border-[#e9e0d8] bg-white p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0"><p className="text-xs text-[#6e6b7b]">{whereOf(row)}</p><p className="font-medium">{row.needsChoice ? <span className="text-[#a43542]">Elige la prestación: «{row.label}»</span> : row.label}</p></div>
              <div className="flex shrink-0 items-center gap-2"><span className={items[index].amount ? "font-semibold" : "text-xs text-[#6e6b7b]"}>{items[index].amount ? money(items[index].amount) : "Por definir"}</span>
                <button type="button" aria-label={`Quitar ${row.label}`} className="rounded p-1 text-[#6e6b7b] hover:bg-[#f8f2ed]" onClick={() => setRemoved(previous => new Set(previous).add(row.id))}><Trash2 className="size-4" /></button></div>
            </div>
            {options.length > 0 && <label className="mt-2 block text-xs text-[#6e6b7b]">{row.needsChoice ? "Prestación del arancel" : "Cambiar por otra"}
              <select className="mt-1 w-full rounded-lg border border-[#e9e0d8] bg-white p-2 text-sm text-[#37353e]" value="" onChange={event => { if (event.target.value) setPicked(previous => ({ ...previous, [row.id]: event.target.value })); }}>
                <option value="">{row.needsChoice ? "Elegir…" : "Mantener"}</option>
                {options.map(option => <option key={option.code} value={option.code}>{option.name}</option>)}
              </select></label>}
          </li>;
        })}
      </ul>}
      {rows.length > 0 && <p className="text-right font-semibold">Total: {money(total)}{undefinedCount ? <span className="ml-2 text-xs font-normal text-[#6e6b7b]">({undefinedCount} por definir)</span> : null}</p>}
    </div>
    <DialogFooter>
      <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
      <Button type="button" className="bg-[#594775] hover:bg-[#4b3b62]" disabled={saving || listening || transcribing || pricesState === "loading" || !rows.length || rows.some(row => row.needsChoice) || parsed.leftovers.length > 0 || items.length > 30} onClick={() => void create()}>{saving ? "Creando…" : "Crear presupuesto"}</Button>
    </DialogFooter>
  </DialogContent>;
}
