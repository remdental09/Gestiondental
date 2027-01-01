"use client";

import { useKeepAwake } from "@/components/use-keep-awake";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, HeartPulse, Loader2, Mic, Pill, Plus, Sparkles, Square, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Input } from "@/components/ui/input";
import { dialogChanged } from "@/lib/live-dialog-state";
import { Textarea } from "@/components/ui/textarea";
import { LivePreviewText, useLivePreview } from "@/components/live-preview-text";
import { createAudioTranscription, MAX_DICTATION_MS } from "@/lib/dictation/audio-transcription";
import type { InterviewResult, InterviewTurn } from "@/lib/anamnesis-interview";
import { anamnesisSummary, CONDITIONS, emptyAnamnesis, hasAnamnesis, mergeAnamnesis, withFollowUp, type Anamnesis, type ConditionId, type YesNo } from "@/lib/anamnesis";
import { clinicalAlerts } from "@/lib/clinical-alerts";
import { ClinicalGuidance, type AnswerFollowUp } from "@/components/clinical-guidance";
import { chileTodayIso } from "@/lib/dictation/voice-command";
import { canReceiveAnamnesisProposal } from "@/lib/live-specialists";

const req = async (url: string, init?: RequestInit) => {
  const r = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
  const data = await r.json().catch(() => ({})) as { anamnesis?: Anamnesis | null; error?: string };
  if (!r.ok) throw new Error(data.error || "No se pudo completar la acción.");
  return data.anamnesis ?? null;
};

/** Alertas de la anamnesis y, para fichas antiguas, de los campos «antecedentes» y «alergias» de la ficha. */
type Legacy = { history?: string; allergies?: string };
const guidanceFor = (anamnesis: Anamnesis | null, legacy: Legacy) => clinicalAlerts(anamnesis ?? emptyAnamnesis(), { history: legacy.history, allergies: legacy.allergies, today: chileTodayIso() });

/** Botón rojo destacado «Anamnesis» + resumen de alertas; abre el formulario dictable. */
export function AnamnesisButton({ patientId, patientName, legacyHistory, legacyAllergies }: { patientId: number; patientName: string; legacyHistory?: string; legacyAllergies?: string }) {
  const [open, setOpen] = useState(false);
  const [peek, setPeek] = useState(false);
  const [origin, setOrigin] = useState({ x: 0, y: 0 });
  const [touch, setTouch] = useState(false);
  const [saved, setSaved] = useState<Anamnesis | null>(null);
  const [voiceProposal, setVoiceProposal] = useState<{anamnesis: Anamnesis; doubtful: (keyof Anamnesis)[]; turns: InterviewTurn[]; warning?: string} | null>(null);
  useEffect(() => {
    const receive = (event: Event) => {
      const request = event as CustomEvent<{patientId:number; anamnesis:Anamnesis; doubtful?: (keyof Anamnesis)[]; turns?: InterviewTurn[]; warning?:string}>;
      if (!canReceiveAnamnesisProposal(request.detail?.patientId, patientId, open, request.detail?.anamnesis)) return;
      setVoiceProposal({anamnesis:request.detail.anamnesis,doubtful:request.detail.doubtful ?? [],turns:request.detail.turns ?? [],warning:request.detail.warning});
      setOpen(true);
      request.preventDefault();
    };
    window.addEventListener("gd-niza-anamnesis-proposal", receive);
    return () => window.removeEventListener("gd-niza-anamnesis-proposal", receive);
  }, [patientId, open]);
  const [loadedFor, setLoadedFor] = useState(0);
  useEffect(() => { let live = true; setSaved(null); setLoadedFor(0); req(`/api/anamnesis?patientId=${patientId}`).then(a => { if (live) { setSaved(a); setLoadedFor(patientId); } }).catch(() => undefined); return () => { live = false; }; }, [patientId]);
  const saveToSummary = (anamnesis: Anamnesis) => {
    setSaved(anamnesis);
    window.dispatchEvent(new CustomEvent("patient-anamnesis-saved", { detail: { patientId, anamnesis } }));
  };
  // Celular o tableta: no hay «pasar el mouse», así que un toque despliega el resumen y desde ahí se edita.
  useEffect(() => { const q = window.matchMedia("(hover: none)"); const sync = () => setTouch(q.matches); sync(); q.addEventListener("change", sync); return () => q.removeEventListener("change", sync); }, []);
  const legacy = { history: legacyHistory, allergies: legacyAllergies };
  // Hasta leer lo guardado no se muestran alertas: evita preguntar lo que ya está respondido.
  const guidance = loadedFor === patientId ? guidanceFor(saved, legacy) : { alerts: [], answered: [], others: [] };
  const count = guidance.alerts.length + guidance.others.length;
  const summary = saved ? anamnesisSummary(saved) : [];
  const answer: AnswerFollowUp = async (id, v, basis) => {
    const anamnesis = await req("/api/anamnesis", { method: "PATCH", body: JSON.stringify({ patientId, followUp: { id, v, basis } }) });
    if (anamnesis) saveToSummary(anamnesis);
  };
  const trigger = (onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void) => <Button type="button" onClick={onClick} data-testid="anamnesis-button" className="h-11 shrink-0 gap-2 rounded-xl bg-[#d62839] px-5 font-semibold text-white shadow-md hover:bg-[#b81f2f]">
    <HeartPulse className="size-5" />Anamnesis{count > 0 && <span className="rounded-full bg-white px-2 text-xs font-bold text-[#d62839]">{count}</span>}
  </Button>;
  const panelClass = "max-h-[70vh] w-96 max-w-[92vw] overflow-y-auto border-[#f0b7bd] bg-white";
  const panel = <>
    <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#b81f2f]"><HeartPulse className="size-4" />Anamnesis · {patientName}</p>
    {guidance.others.length > 0 && <ul className="mb-2 list-disc rounded-lg border border-[#d62839] bg-[#fff0f1] py-2 pl-6 pr-2 text-xs font-medium text-[#8f1a27]">{guidance.others.map(a => <li key={a}>{a}</li>)}</ul>}
    <div className="mb-2"><ClinicalGuidance result={guidance} onAnswer={answer}/></div>
    {summary.length ? <dl className="space-y-1.5 text-sm">{summary.map(([k, v]) => <div key={k}><dt className="text-[11px] font-semibold uppercase tracking-wide text-[#6e6b7b]">{k}</dt><dd className="text-[#37353e]">{v}</dd></div>)}</dl>
      : <p className="text-sm text-[#646072]">{hasAnamnesis(saved) ? "Sin datos registrados." : "Aún no hay anamnesis registrada."}</p>}
  </>;
  return <>
    {touch
      ? trigger(e => { const r = e.currentTarget.getBoundingClientRect(); setOrigin({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); setPeek(true); })
      : <HoverCard openDelay={80} closeDelay={120}>
          <HoverCardTrigger asChild>{trigger(() => setOpen(true))}</HoverCardTrigger>
          <HoverCardContent align="end" className={panelClass} data-testid="anamnesis-hover">
            {panel}
            <p className="mt-2 text-xs text-[#6e6b7b]">Haz clic para {summary.length ? "editar o dictar" : "registrarla o dictarla"}.</p>
          </HoverCardContent>
        </HoverCard>}
    {peek && <AnamnesisReveal patientName={patientName} saved={saved} guidance={guidance} onAnswer={answer} origin={origin} onClose={() => setPeek(false)} onAdd={() => { setPeek(false); setOpen(true); }} />}
    {open && <AnamnesisDialog patientId={patientId} patientName={patientName} initial={saved} proposal={voiceProposal} legacy={legacy} onClose={() => {setOpen(false);setVoiceProposal(null);}} onSaved={saveToSummary} />}
  </>;
}

const REVEAL_CSS = `
@keyframes anam-funnel{0%{opacity:0;transform:translate(var(--dx),var(--dy)) scale(.08,.03);border-radius:999px;filter:blur(10px)}
 55%{opacity:1;filter:blur(2px)}100%{opacity:1;transform:none;border-radius:28px;filter:none}}
@keyframes anam-fade{from{opacity:0}to{opacity:1}}
@keyframes anam-rise{from{opacity:0;transform:translateY(18px) scale(.97)}to{opacity:1;transform:none}}
.anam-back{animation:anam-fade .35s ease-out both}
.anam-panel{animation:anam-funnel .62s cubic-bezier(.16,1,.3,1) both}
.anam-item{animation:anam-rise .5s cubic-bezier(.16,1,.3,1) both;animation-delay:calc(.28s + var(--i) * 85ms)}
@media (prefers-reduced-motion:reduce){.anam-back,.anam-panel,.anam-item{animation:none}}`;

/** Al tocar en celular: el resumen «sale» del botón como en una presentación y destaca lo que más importa. */
function AnamnesisReveal({ patientName, saved, guidance, onAnswer, origin, onClose, onAdd }: { patientName: string; saved: Anamnesis | null; guidance: ReturnType<typeof guidanceFor>; onAnswer: AnswerFollowUp; origin: { x: number; y: number }; onClose: () => void; onAdd: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [vars, setVars] = useState<React.CSSProperties>({ opacity: 0 });
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setVars({ "--dx": `${origin.x - (r.left + r.width / 2)}px`, "--dy": `${origin.y - (r.top + r.height / 2)}px` } as React.CSSProperties);
  }, [origin]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("keydown", key); document.body.style.overflow = prev; };
  }, [onClose]);
  const alerts = guidance.others;
  const critical = alerts.length + guidance.alerts.length;
  const rest = (saved ? anamnesisSummary(saved) : []).filter(([k]) => k !== "Alergias" && k !== "Medicamentos");
  const meds = saved?.medications ?? "";
  const first = patientName.split(/\s+/)[0];
  let i = 0;
  const idx = () => ({ "--i": i++ }) as React.CSSProperties;
  if (typeof document === "undefined") return null;
  return createPortal(<div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-label="Resumen de anamnesis" data-testid="anamnesis-reveal">
    <style>{REVEAL_CSS}</style>
    <div className="anam-back absolute inset-0 bg-[#281f33]/60 backdrop-blur-md" onClick={onClose} />
    <div ref={ref} style={vars} className="anam-panel absolute inset-x-3 top-[7vh] mx-auto flex max-h-[86vh] max-w-lg flex-col overflow-hidden bg-white shadow-2xl ring-1 ring-black/5">
      <div className="flex items-start justify-between gap-3 bg-gradient-to-br from-[#d62839] to-[#8f1a27] px-5 pb-4 pt-5 text-white">
        <div style={idx()} className="anam-item"><p className="text-xs font-semibold uppercase tracking-widest text-white/75">Anamnesis</p>
          <h2 className="text-2xl font-semibold leading-tight">{critical ? `Lo que debes saber de ${first}` : `${first}: sin alertas críticas`}</h2></div>
        <button type="button" onClick={onClose} aria-label="Cerrar resumen de anamnesis" title="Cerrar resumen de anamnesis" className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border-2 border-white bg-white px-3 text-sm font-bold text-[#8f1a27] shadow-lg transition hover:bg-[#fff3f3] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/70"><X className="size-5" /><span>Cerrar</span></button>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
        {alerts.map(a => <div key={a} style={idx()} className="anam-item flex items-start gap-3 rounded-xl border border-[#f0b7bd] bg-[#fff0f1] p-4"><AlertTriangle className="mt-0.5 size-6 shrink-0 text-[#d62839]" /><p className="text-lg font-semibold leading-snug text-[#8f1a27]">{a}</p></div>)}
        {(guidance.alerts.length > 0 || guidance.answered.length > 0) && <div style={idx()} className="anam-item"><ClinicalGuidance result={guidance} onAnswer={onAnswer}/></div>}
        {!critical && <div style={idx()} className="anam-item rounded-xl border border-[#d9efe0] bg-[#f1fbf4] p-4 text-base font-medium text-[#1d6b3a]">{hasAnamnesis(saved) ? "No hay alergias ni condiciones de riesgo registradas." : "Aún no hay anamnesis registrada."}</div>}
        {meds && <div style={idx()} className="anam-item flex items-start gap-3 rounded-xl border border-[#e9e0d8] bg-[#fcf9f6] p-4"><Pill className="mt-0.5 size-5 shrink-0 text-[#594775]" /><div><p className="text-[11px] font-semibold uppercase tracking-wide text-[#6e6b7b]">Medicamentos</p><p className="text-base text-[#37353e]">{meds}</p></div></div>}
        {rest.map(([k, v]) => <div key={k} style={idx()} className="anam-item rounded-xl border border-[#f5ede6] px-4 py-3"><p className="text-[11px] font-semibold uppercase tracking-wide text-[#6e6b7b]">{k}</p><p className="text-base text-[#37353e]">{v}</p></div>)}
      </div>
      <div style={idx()} className="anam-item flex gap-2 border-t border-[#f5ede6] bg-white p-4">
        <Button type="button" onClick={onAdd} data-testid="anamnesis-edit" className="h-12 flex-1 gap-2 rounded-xl bg-[#d62839] text-base font-semibold text-white hover:bg-[#b81f2f]"><Plus className="size-5" />Agregar antecedentes</Button>
      </div>
    </div>
  </div>, document.body);
}

const DOUBT = <span className="ml-2 rounded bg-[#fde8b0] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#7a5200]">Revisar</span>;
function Yn({ label, value, onChange, doubt }: { label: string; value: YesNo; onChange: (v: YesNo) => void; doubt?: boolean }) {
  return <div data-doubtful={doubt || undefined} className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 ${doubt ? "border-[#e0a100] bg-[#fff8e1]" : "border-[#e9e0d8] bg-white"}`}><span className="text-sm">{label}{doubt && DOUBT}</span>
    <div className="flex gap-1">{(["si", "no"] as const).map(v => <button key={v} type="button" onClick={() => onChange(value === v ? "" : v)} aria-pressed={value === v}
      className={`rounded-md border px-3 py-1 text-xs font-semibold ${value === v ? (v === "si" ? "border-[#d62839] bg-[#d62839] text-white" : "border-[#594775] bg-[#594775] text-white") : "border-[#e9e0d8] bg-white text-[#4b3f5e]"}`}>{v === "si" ? "Sí" : "No"}</button>)}</div></div>;
}
const L = ({ label, children, doubt }: { label: string; children: React.ReactNode; doubt?: boolean }) => <label data-doubtful={doubt || undefined} className={`block space-y-1 ${doubt ? "rounded-lg bg-[#fff8e1] p-1.5 ring-2 ring-[#e0a100]" : ""}`}><span className="text-sm font-medium text-[#4b3f5e]">{label}{doubt && DOUBT}</span>{children}</label>;
const clock = (ms: number) => { const t = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };

function AnamnesisDialog({ patientId, patientName, initial, proposal, legacy, onClose, onSaved }: { patientId: number; patientName: string; initial: Anamnesis | null; proposal?: {anamnesis:Anamnesis;doubtful:(keyof Anamnesis)[];turns:InterviewTurn[];warning?:string} | null; legacy: Legacy; onClose: () => void; onSaved: (a: Anamnesis) => void }) {
  const [form, setForm] = useState<Anamnesis>(() => proposal ? mergeAnamnesis(initial ?? emptyAnamnesis(),proposal.anamnesis) : initial ?? emptyAnamnesis());
  const [savedForm, setSavedForm] = useState(() => initial ?? emptyAnamnesis());
  const [transcript, setTranscript] = useState("");
  const [orderedText, setOrderedText] = useState("");
  const [savedText, setSavedText] = useState("");
  const livePreview = useLivePreview();
  const [status, setStatus] = useState<"idle" | "starting" | "recording" | "transcribing" | "error">("idle");
  useKeepAwake(status === "starting" || status === "recording");
  const [organizing, setOrganizing] = useState(false);
  const [fromNotes, setFromNotes] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(proposal?.warning ?? ""), [notice, setNotice] = useState(proposal ? "Niza dejó la propuesta del motor de anamnesis en el formulario. Revisa los datos y pulsa Guardar." : "");
  const [mode, setMode] = useState<"dictate" | "interview">("dictate");
  const [consent, setConsent] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [doubtful, setDoubtful] = useState<Set<keyof Anamnesis>>(new Set(proposal?.doubtful ?? []));
  const [turns, setTurns] = useState<InterviewTurn[]>(proposal?.turns ?? []);
  const latest = useRef("");
  const engine = useRef(createAudioTranscription());
  useEffect(() => { const e = engine.current; return () => e.abort(); }, []);
  // Contador visible; el motor corta solo a los 4:00.
  useEffect(() => {
    if (status !== "recording") return;
    const start = Date.now();
    const id = setInterval(() => setElapsed(Math.min(Date.now() - start, MAX_DICTATION_MS)), 250);
    return () => clearInterval(id);
  }, [status]);
  const set = <K extends keyof Anamnesis>(key: K, value: Anamnesis[K]) => { setForm(f => ({ ...f, [key]: value })); setDoubtful(d => { if (!d.has(key)) return d; const n = new Set(d); n.delete(key); return n; }); };
  const doubt = (key: keyof Anamnesis) => doubtful.has(key);
  const toggle = (id: ConditionId) => { setForm(f => ({ ...f, conditions: f.conditions.includes(id) ? f.conditions.filter(c => c !== id) : [...f.conditions, id] })); setDoubtful(d => { const n = new Set(d); n.delete("conditions"); return n; }); };

  const record = () => {
    setError(""); setNotice("");
    if (status === "recording") { engine.current.stop(); return; }
    if (mode === "interview" && !consent) { setError("Marca que el paciente autorizó la grabación antes de escuchar la entrevista."); return; }
    if (!engine.current.isSupported()) { setError(engine.current.unsupportedMessage()); return; }
    const interview = mode === "interview";
    latest.current = transcript;
    livePreview.reset();
    setElapsed(0);
    engine.current.start(transcript, {
      ...livePreview.handlers,
      onTranscript: text => { latest.current = text; setTranscript(text); }, onError: message => { setError(message); setStatus("error"); },
      // En modo entrevista, apenas llega la transcripción se ordena sola en el formulario (no se guarda).
      onEnd: () => { setStatus("idle"); if (interview && latest.current.trim().length >= 3) void organize(latest.current, "interview"); }, onStatus: setStatus,
    });
  };
  const organize = useCallback(async (text?: string, as?: "dictate" | "interview") => {
    const source = (text ?? transcript).trim();
    const kind = as ?? mode;
    setError(""); setNotice(""); setOrganizing(true);
    try {
      if (kind === "interview") {
        const r = await fetch("/api/anamnesis", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ transcript: source, mode: "interview" }) });
        const data = await r.json().catch(() => ({})) as Partial<InterviewResult> & { error?: string; warning?: string };
        if (!r.ok || !data.anamnesis) throw new Error(data.error || "No se pudo ordenar la entrevista.");
        const patch = data.anamnesis;
        setForm(f => mergeAnamnesis(f, patch));
        setDoubtful(new Set(data.doubtful ?? []));
        setTurns(data.turns ?? []);
        setOrderedText(source);
        if (data.warning) setError(data.warning);
        setNotice(`Entrevista ordenada en el formulario${data.doubtful?.length ? `; ${data.doubtful.length} dato(s) en ámbar por revisar` : ""}. Lo que no se conversó quedó vacío. Revisa y pulsa Guardar.`);
      } else {
        const patch = await req("/api/anamnesis", { method: "POST", body: JSON.stringify({ transcript: source }) });
        if (patch) { setOrderedText(source); setForm(f => mergeAnamnesis(f, patch)); setNotice("Dictado ordenado en el formulario. Revísalo y pulsa Guardar."); }
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo ordenar el dictado."); }
    finally { setOrganizing(false); }
  }, [transcript, mode]);
  const buildFromNotes = async () => {
    setError(""); setNotice(""); setFromNotes(true);
    try {
      const r = await fetch("/api/anamnesis", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ patientId, fromEvolutions: true }) });
      const data = await r.json().catch(() => ({})) as { anamnesis?: Anamnesis; used?: number; total?: number; error?: string };
      if (!r.ok || !data.anamnesis) throw new Error(data.error || "No se pudo armar la anamnesis.");
      const patch = data.anamnesis;
      setForm(f => mergeAnamnesis(f, patch));
      setNotice(`Propuesta armada con ${data.used} de ${data.total} evoluciones. Lo que no aparece en ellas quedó vacío: revísala, complétala y pulsa Guardar.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo armar la anamnesis."); }
    finally { setFromNotes(false); }
  };
  const save = async () => {
    setError(""); setNotice(""); setSaving(true);
    try { const a = await req("/api/anamnesis", { method: "PUT", body: JSON.stringify({ patientId, anamnesis: form }) }); if (a) { setSavedForm(form); setSavedText(orderedText); onSaved(a); setDoubtful(new Set()); setNotice("Anamnesis guardada."); } }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar."); }
    finally { setSaving(false); }
  };
  // En el formulario las alertas se calculan sobre lo que se está escribiendo; las respuestas se guardan con «Guardar».
  const guidance = guidanceFor(form, legacy);
  const alerts = guidance.others;
  const busy = status === "starting" || status === "transcribing";

  return <Dialog open onOpenChange={v => { if (!v) { engine.current.abort(); onClose(); } }}>
    <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-7xl" data-testid="anamnesis-dialog"
      data-live-dirty={dialogChanged(savedForm, form, transcript.trim() === savedText ? "" : transcript, busy || status === "recording" || saving || organizing || fromNotes)}
      data-live-busy={busy || status === "recording" || saving || organizing || fromNotes} data-back={status === "starting" || status === "recording" || status === "transcribing" ? "retener" : undefined}>
      <DialogHeader className="text-left"><DialogTitle className="flex items-center gap-2 text-left text-[#b81f2f]"><HeartPulse className="size-5" />Anamnesis médico-odontológica</DialogTitle>
        <DialogDescription>Paciente: <strong>{patientName}</strong>{form.updatedAt ? ` · última actualización ${new Date(form.updatedAt).toLocaleDateString("es-CL")}` : " · aún sin registrar"}</DialogDescription></DialogHeader>

      <div className="flex flex-col gap-3 rounded-xl border border-[#f0b7bd] bg-[#fff5f6] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-3" data-testid="anamnesis-from-notes-card">
        <p className="min-w-0 flex-1 text-sm leading-snug text-[#646072] sm:text-xs"><span className="mb-1 block text-base font-semibold text-[#b81f2f] sm:mb-0 sm:text-sm">Armar desde las evoluciones</span>Lee las evoluciones de este paciente y propone solo los antecedentes que están escritos. No guarda: tú revisas.</p>
        <Button type="button" variant="outline" className="h-11 w-full sm:h-9 sm:w-auto" onClick={() => void buildFromNotes()} disabled={fromNotes || organizing || saving} data-testid="anamnesis-from-notes">
          {fromNotes ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Sparkles className="mr-2 size-4" />}{fromNotes ? "Leyendo evoluciones…" : "Armar desde evoluciones"}
        </Button>
      </div>

      <div className="space-y-3 rounded-xl border border-[#f0b7bd] bg-[#fff5f6] p-4 sm:space-y-2 sm:p-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <p className="text-base font-semibold text-[#b81f2f] sm:text-sm">{mode === "interview" ? "Comenzar entrevista" : "Dictar anamnesis"}</p>
          <div role="radiogroup" aria-label="Modo de grabación" className="grid grid-cols-2 rounded-lg border border-[#f0b7bd] bg-white p-0.5 text-sm font-semibold sm:inline-flex sm:text-xs">
            {([["dictate", "Dictar"], ["interview", "Comenzar entrevista"]] as const).map(([m, label]) => <button key={m} type="button" role="radio" aria-checked={mode === m} data-testid={`anamnesis-mode-${m}`}
              disabled={status === "recording" || busy} onClick={() => { setMode(m); setError(""); }}
              className={`min-h-10 rounded-md px-3 py-1.5 text-center ${mode === m ? "bg-[#d62839] text-white" : "text-[#8f1a27]"}`}>{label}</button>)}
          </div>
        </div>
        <p className="text-sm leading-snug text-[#646072] sm:text-xs">{mode === "interview"
          ? "Deja el teléfono entre tú y el paciente y conversa normalmente (máximo 4 minutos). La IA distingue tu voz de la del paciente, toma solo lo que el paciente dice o confirma y llena el formulario. Nada se guarda hasta que revises y pulses Guardar."
          : "Pulsa el micrófono y cuenta alergias, enfermedades, medicamentos, cirugías, hábitos y antecedentes dentales (máximo 4 minutos). Luego «Ordenar en el formulario»."}</p>
        {mode === "interview" && <label className="flex items-start gap-2 rounded-lg border border-[#e9e0d8] bg-white px-3 py-2 text-sm">
          <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} disabled={status === "recording"} className="mt-0.5 size-4 accent-[#d62839]" data-testid="anamnesis-consent" />
          <span>El paciente autorizó la grabación de la entrevista (el audio no se guarda)</span></label>}
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <Button type="button" onClick={record} disabled={busy || organizing || (mode === "interview" && !consent && status !== "recording")} data-testid="anamnesis-dictate" className={`h-12 w-full text-base sm:h-9 sm:w-auto sm:text-sm ${status === "recording" ? "bg-[#d62839] text-white hover:bg-[#b81f2f]" : ""}`} variant={status === "recording" ? "default" : "outline"}>
            {status === "recording" ? <><Square className="mr-2 size-4" />Detener</> : busy ? <><Loader2 className="mr-2 size-4 animate-spin" />{status === "transcribing" ? "Transcribiendo…" : "Preparando…"}</>
              : mode === "interview" ? <><Users className="mr-2 size-4" />Comenzar entrevista</> : <><Mic className="mr-2 size-4" />Dictar</>}
          </Button>
          {status === "recording" && <span role="timer" aria-live="off" data-testid="anamnesis-timer" className={`self-center rounded-md px-2 py-1 font-mono text-sm tabular-nums ${MAX_DICTATION_MS - elapsed <= 30_000 ? "bg-[#fde8b0] text-[#7a5200]" : "bg-white text-[#4b3f5e]"}`}>
            <span className="mr-1 inline-block size-2 animate-pulse rounded-full bg-[#d62839]" />{clock(elapsed)} / {clock(MAX_DICTATION_MS)}</span>}
          <Button type="button" variant="outline" className="h-12 w-full text-base sm:h-9 sm:w-auto sm:text-sm" onClick={() => void organize()} disabled={organizing || busy || status === "recording" || transcript.trim().length < 3} data-testid="anamnesis-organize">
            {organizing ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Sparkles className="mr-2 size-4" />}{organizing ? (mode === "interview" ? "Analizando entrevista…" : "Ordenando…") : "Ordenar en el formulario"}
          </Button>
        </div>
        <LivePreviewText preview={livePreview} recording={status === "recording"} transcribing={status === "transcribing"} />
        <Textarea value={transcript} onChange={e => setTranscript(e.target.value)} rows={3} placeholder={mode === "interview" ? "Aquí aparece la transcripción de la entrevista." : "Aquí aparece lo dictado; también puedes escribirlo."} aria-label="Texto dictado de la anamnesis" />
        {turns.length > 0 && <details className="rounded-lg border border-[#e9e0d8] bg-white p-2 text-sm" data-testid="anamnesis-turns">
          <summary className="cursor-pointer text-xs font-semibold text-[#646072]">Conversación separada por la IA ({turns.length} turnos)</summary>
          <ol className="mt-2 max-h-56 space-y-1 overflow-y-auto">{turns.map((t, i) => <li key={i}><span className={`mr-1 text-[11px] font-semibold uppercase ${t.speaker === "paciente" ? "text-[#b81f2f]" : "text-[#594775]"}`}>{t.speaker === "paciente" ? "Paciente" : "Dentista"}:</span>{t.text}</li>)}</ol>
        </details>}
      </div>

      {alerts.length > 0 && <div role="status" className="rounded-xl border border-[#d62839] bg-[#fff0f1] p-3 text-sm text-[#8f1a27]"><p className="font-semibold">Ten presente <span className="font-normal">· al guardar se muestra en «Alertas médicas», arriba en la ficha</span></p><ul className="list-disc pl-5">{alerts.map(a => <li key={a}>{a}</li>)}</ul></div>}
      <ClinicalGuidance result={guidance} onAnswer={(id, v, basis) => setForm(f => withFollowUp(f, id, v, basis, chileTodayIso()))}/>

      <div className="grid gap-4 sm:grid-cols-2">
        <L label="Alergias (fármacos, látex, anestesia, alimentos)" doubt={doubt("allergies")}><Textarea rows={2} value={form.allergies} onChange={e => set("allergies", e.target.value)} placeholder="Ej. Penicilina; niega otras" /></L>
        <L label="Medicamentos de uso habitual" doubt={doubt("medications")}><Textarea rows={2} value={form.medications} onChange={e => set("medications", e.target.value)} placeholder="Ej. Losartán 50 mg c/12 h" /></L>
      </div>
      <Yn label="¿Usa anticoagulantes / antiagregantes?" doubt={doubt("anticoagulants")} value={form.anticoagulants} onChange={v => set("anticoagulants", v)} />

      <fieldset data-doubtful={doubt("conditions") || undefined} className={`space-y-2 ${doubt("conditions") ? "rounded-lg bg-[#fff8e1] p-1.5 ring-2 ring-[#e0a100]" : ""}`}><legend className="text-sm font-medium text-[#4b3f5e]">Enfermedades y patologías{doubt("conditions") && DOUBT}</legend>
        <div className="grid gap-2 sm:grid-cols-2">{CONDITIONS.map(([id, label]) => <label key={id} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${form.conditions.includes(id) ? "border-[#d62839] bg-[#fff0f1] font-medium" : "border-[#e9e0d8] bg-white"}`}>
          <input type="checkbox" checked={form.conditions.includes(id)} onChange={() => toggle(id)} className="size-4 accent-[#d62839]" />{label}</label>)}</div>
      </fieldset>
      <L label="Otras enfermedades" doubt={doubt("otherConditions")}><Textarea rows={2} value={form.otherConditions} onChange={e => set("otherConditions", e.target.value)} /></L>

      <div className="grid gap-4 sm:grid-cols-2">
        <L label="Cirugías previas" doubt={doubt("surgeries")}><Textarea rows={2} value={form.surgeries} onChange={e => set("surgeries", e.target.value)} placeholder="Ej. Apendicectomía 2015" /></L>
        <L label="Hospitalizaciones" doubt={doubt("hospitalizations")}><Textarea rows={2} value={form.hospitalizations} onChange={e => set("hospitalizations", e.target.value)} /></L>
      </div>
      <L label="Reacciones previas a anestesia" doubt={doubt("anesthesiaReactions")}><Input value={form.anesthesiaReactions} onChange={e => set("anesthesiaReactions", e.target.value)} maxLength={300} /></L>

      <div className="grid gap-4 sm:grid-cols-3">
        <L label="Embarazo / lactancia" doubt={doubt("pregnancy")}><select value={form.pregnancy} onChange={e => set("pregnancy", e.target.value as Anamnesis["pregnancy"])} className="h-9 w-full rounded-md border border-[#e9e0d8] bg-white px-2 text-sm">
          <option value="">Sin registrar</option><option value="no">No</option><option value="embarazada">Embarazada</option><option value="lactancia">En lactancia</option><option value="no-aplica">No aplica</option></select></L>
        <L label="Tabaco" doubt={doubt("smoking")}><Input value={form.smoking} onChange={e => set("smoking", e.target.value)} placeholder="Ej. 5 cigarrillos/día" maxLength={300} /></L>
        <L label="Alcohol" doubt={doubt("alcohol")}><Input value={form.alcohol} onChange={e => set("alcohol", e.target.value)} placeholder="Ej. social" maxLength={300} /></L>
      </div>

      <div className="grid gap-2 sm:grid-cols-2"><Yn label="Bruxismo / aprieta los dientes" doubt={doubt("bruxism")} value={form.bruxism} onChange={v => set("bruxism", v)} /><Yn label="Sangrado de encías" doubt={doubt("gumBleeding")} value={form.gumBleeding} onChange={v => set("gumBleeding", v)} /></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <L label="Última visita al dentista" doubt={doubt("lastDentalVisit")}><Input value={form.lastDentalVisit} onChange={e => set("lastDentalVisit", e.target.value)} placeholder="Ej. hace 1 año" maxLength={300} /></L>
        <L label="Antecedentes odontológicos" doubt={doubt("dentalHistory")}><Textarea rows={2} value={form.dentalHistory} onChange={e => set("dentalHistory", e.target.value)} placeholder="Trauma, ortodoncia, cirugías orales, sensibilidad…" /></L>
      </div>
      <L label="Observaciones" doubt={doubt("observations")}><Textarea rows={2} value={form.observations} onChange={e => set("observations", e.target.value)} /></L>

      {error && <p role="alert" className="rounded-lg border border-[#e4a0a7] bg-[#fff5f5] p-2 text-sm text-[#922f3a]">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-[#b7dfc4] bg-[#f1fbf4] p-2 text-sm text-[#1d6b3a]">{notice}</p>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button type="button" variant="outline" className="h-11 w-full sm:h-9 sm:w-auto" onClick={() => { engine.current.abort(); onClose(); }}>Cerrar</Button>
        <Button type="button" onClick={save} disabled={saving || status === "recording"} data-testid="anamnesis-save" className="h-12 w-full bg-[#d62839] text-base text-white hover:bg-[#b81f2f] sm:h-9 sm:w-auto sm:text-sm">{saving ? "Guardando…" : "Guardar anamnesis"}</Button></div>
    </DialogContent>
  </Dialog>;
}
