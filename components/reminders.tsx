"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { POSTIT_DURATION_MS, POSTIT_MAX_VISIBLE, POSTIT_MAX_VISIBLE_MOBILE, postItColumns, postItDelay, postItPalette, visiblePostIts, type PostItPalette } from "@/lib/postit-display";
import { BellRing, Check, Info, Mic, MicOff, Pencil, Plus, Trash2, Volume2, VolumeX, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LivePreviewText, useLivePreview } from "@/components/live-preview-text";
import { createAudioTranscription } from "@/lib/dictation/audio-transcription";
import { parseSpokenReminder } from "@/lib/reminder-dictation";
import { Input } from "@/components/ui/input";
import { playIntakeChime } from "@/lib/intake-alert";
import { currentNizaMode, NIZA_MODE_EVENT } from "@/lib/install-app";
import { REMINDERS_UPDATED_EVENT } from "@/lib/live-reminders";
import {
  addDays, chileParts, countdown, dayLabel, DEFAULT_REMINDER_TIME, dueReminders, MAX_REMINDER_DAYS, MAX_REMINDER_REPEAT_DAYS, MAX_REMINDER_REPEAT_HOURS,
  quietOnOpen, reminderAlertKey, EVENT_REPEAT_CHOICES, eventRepeatLabel, type EventRepeat, MAX_REMINDER_TEXT, REMINDER_DAY_CHOICES, REMINDER_REPEAT_CHOICES, REMINDER_SNOOZE_CHOICES, reminderSpeech, reminderState, reminderSummary, repeatLabel, type Reminder,
} from "@/lib/reminders";

/** Lo que explica «Solo nota»: es verdad mientras la nota se cierre solo con «Hecho» o «Eliminar» (lib/reminders.ts, estado «nota»). */
export const NOTE_ONLY_HINT = "La nota no se borra sola ni vence: queda en tus recordatorios hasta que cumplas lo que dice y la marques como «Hecho».";

/** Casilla «Solo nota» con su explicación: aparece al pasar el mouse, al llegar con el teclado o al tocar la «i» en el celular. */
function NoteOnlyOption({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  // open: abierta con la «i» (celular). dismissed: cerrada a mano con Esc o la «i»; manda sobre mouse y foco hasta salir de la fila.
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const shown = dismissed ? "invisible opacity-0" : open ? "visible opacity-100" : "invisible opacity-0 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100";
  return <div className="group relative flex min-h-11 items-center gap-1"
    onKeyDown={event => { if (event.key === "Escape" && !dismissed) { event.stopPropagation(); setOpen(false); setDismissed(true); } }}
    onMouseLeave={() => { if (!open) setDismissed(false); }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) { setOpen(false); setDismissed(false); } }}>
    <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[#594775]" checked={checked} onChange={event => onChange(event.target.checked)} aria-describedby="reminder-note-hint" data-testid="reminder-note" />Solo nota, sin fecha ni aviso</label>
    <button type="button" aria-label="¿Qué pasa con una nota?" aria-expanded={open && !dismissed} aria-controls="reminder-note-hint" onClick={() => { const next = !(open && !dismissed); setOpen(next); setDismissed(!next); }} data-testid="reminder-note-info" className="grid size-9 place-items-center rounded-full text-[#6e6b7b] hover:bg-[#f1ebe5] hover:text-[#594775] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"><Info className="size-4" aria-hidden="true" /></button>
    <p id="reminder-note-hint" role="tooltip" data-testid="reminder-note-hint" className={"absolute left-0 top-full z-20 mt-1 w-max max-w-[min(20rem,100%)] rounded-lg border border-[#d9cfe6] bg-white px-3 py-2 text-xs leading-snug text-[#473a6d] shadow-lg transition-opacity " + shown}>{NOTE_ONLY_HINT}</p>
  </div>;
}

/** Voz de la ventana amarilla: encendida por defecto; se puede silenciar en este equipo. */
export const REMINDER_VOICE_KEY = "gd-recordatorio-voz";
/** Marca «ya lo dije» por aviso, compartida entre pestañas: así solo una pestaña habla. */
const SPOKEN_KEY = "gd-recordatorio-dicho";
const CHANNEL = "gd-reminders";

export type ReminderDraft = { id?: number; text: string; eventDay: string; time: string; remindDays: number; repeatEvery: number; patientId: number | null; patientName: string; eventRepeat: EventRepeat };

async function send(body: Record<string, unknown>): Promise<Reminder | null> {
  const response = await fetch("/api/recordatorios", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({})) as { item?: Reminder; error?: string };
  if (!response.ok) throw new Error(data.error || "No se pudo guardar el recordatorio.");
  return data.item ?? null;
}

/** Manos libres = conversando con Niza (conduciendo): no debe salir ni sonar ningún recordatorio. */
function useNizaHandsFree() {
  const [handsFree, setHandsFree] = useState(false);
  useEffect(() => {
    const sync = () => setHandsFree(currentNizaMode() === "manos");
    sync();
    window.addEventListener(NIZA_MODE_EVENT, sync);
    return () => window.removeEventListener(NIZA_MODE_EVENT, sync);
  }, []);
  return handsFree;
}

/** Lista y reloj de los recordatorios. Se revisa al abrir, cada 2 minutos con la pestaña a la vista, al volver a ella y tras una orden de Niza. */
export function useReminders(enabled: boolean) {
  const [items, setItems] = useState<Reminder[]>([]);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => new Date());
  // Al abrir la app no salta ninguna ventana: lo que ya estaba por sonar queda callado en esta visita (se calcula con la primera lectura).
  const [quietKeys, setQuietKeys] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const firstLoad = useRef(true);
  const quietRef = useRef<string[]>([]);
  const handsFree = useNizaHandsFree();
  const rescheduleQuiet = useCallback(async (list: Reminder[]) => {
    const stuck = list.filter(item => item.repeatEvery && quietRef.current.includes(reminderAlertKey(item)) && reminderState(item, new Date()) === "ahora");
    if (!stuck.length) return;
    const results = await Promise.all(stuck.map(item => send({ action: "seen", id: item.id })
      .then(next => { if (next) setItems(current => current.map(entry => entry.id === next.id ? next : entry)); return true; })
      .catch(() => false)));
    if (results.includes(false)) setError("No se pudo reprogramar un recordatorio que se repite. Se reintentará en un momento.");
  }, []);
  const refresh = useCallback(async () => {
    if (!enabled) return;
    try {
      const response = await fetch("/api/recordatorios", { cache: "no-store", credentials: "same-origin" });
      const data = await response.json().catch(() => ({})) as { items?: Reminder[]; error?: string };
      if (!response.ok) throw new Error(data.error || "No se pudieron leer los recordatorios.");
      setItems(data.items ?? []); setError(""); setNow(new Date()); setLoaded(true);
      if (firstLoad.current) { firstLoad.current = false; quietRef.current = quietOnOpen(data.items ?? [], new Date()); setQuietKeys(quietRef.current); }
      // Los que se repiten pasan en silencio a su siguiente hora («Entendido» sin ventana); si no, quedarían callados para siempre.
      // Si la petición falla, se reintenta en la próxima lectura y mientras tanto se avisa.
      await rescheduleQuiet(data.items ?? []);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudieron leer los recordatorios."); }
  }, [enabled, rescheduleQuiet]);
  // En manos libres lo que vence queda callado (y los que se repiten pasan en silencio a su siguiente hora).
  useEffect(() => {
    if (!enabled || !handsFree) return;
    const fresh = dueReminders(items, now, new Set(quietRef.current)).map(reminderAlertKey);
    if (!fresh.length) return;
    quietRef.current = [...quietRef.current, ...fresh];
    setQuietKeys(quietRef.current);
    void rescheduleQuiet(items);
  }, [enabled, handsFree, items, now, rescheduleQuiet]);
  useEffect(() => {
    if (!enabled) return;
    void refresh();
    let hidden = 0;
    const poll = window.setInterval(() => { if (document.visibilityState === "visible" || ++hidden % 3 === 0) void refresh(); }, 120_000);
    const clock = window.setInterval(() => setNow(new Date()), 20_000);
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    const onUpdated = () => void refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(REMINDERS_UPDATED_EVENT, onUpdated);
    let channel: BroadcastChannel | null = null;
    try { channel = new BroadcastChannel(CHANNEL); channel.onmessage = onUpdated; } catch { /* navegador sin BroadcastChannel */ }
    return () => { window.clearInterval(poll); window.clearInterval(clock); document.removeEventListener("visibilitychange", onVisible); window.removeEventListener(REMINDERS_UPDATED_EVENT, onUpdated); channel?.close(); };
  }, [enabled, refresh]);
  /** Cambia uno y avisa a las otras pestañas para que cierren la misma ventana. */
  const act = useCallback(async (body: Record<string, unknown>) => {
    const item = await send(body);
    if (body.action === "remove") setItems(list => list.filter(entry => entry.id !== body.id));
    else if (item) setItems(list => list.some(entry => entry.id === item.id) ? list.map(entry => entry.id === item.id ? item : entry) : [...list, item].sort((a, b) => (a.eventDay + a.time).localeCompare(b.eventDay + b.time)));
    setNow(new Date());
    try { const channel = new BroadcastChannel(CHANNEL); channel.postMessage("updated"); channel.close(); } catch { /* sin BroadcastChannel */ }
    return item;
  }, []);
  return { items, error, now, refresh, act, quietKeys, loaded };
}

/** Lee el aviso en voz alta con la voz del navegador (sin costo). Prefiere una voz en español. */
import {speakClinical} from "@/lib/clinical-voice-owner";
function speak(text: string) {
  try {
    const synth = window.speechSynthesis;
    if (!synth) return false;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = synth.getVoices();
    const voice = ["es-CL", "es-419", "es-US", "es-MX", "es-ES"].map(lang => voices.find(item => item.lang.replace("_", "-") === lang)).find(Boolean) ?? voices.find(item => item.lang.toLowerCase().startsWith("es"));
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang ?? "es-CL";
    utterance.rate = 1;
    speakClinical(synth,utterance);
    return true;
  } catch { return false; }
}

/** Una sola pestaña habla cada aviso: la primera que lo anota. */
function claimSpeech(key: string): boolean {
  try {
    const list = JSON.parse(window.localStorage.getItem(SPOKEN_KEY) || "[]") as unknown;
    const spoken = Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : [];
    if (spoken.includes(key)) return false;
    window.localStorage.setItem(SPOKEN_KEY, JSON.stringify([...spoken, key].slice(-50)));
    return true;
  } catch { return true; }
}

/** Plazo («empezar a avisarme») y frecuencia, con un toque; «Otro» deja escribir el número. Se usa en el panel y en la ventana amarilla. */
export function ReminderTiming({ remindDays, repeatEvery, onChange, tone = "lila" }: { remindDays: number; repeatEvery: number; onChange: (value: { remindDays: number; repeatEvery: number }) => void; tone?: "lila" | "amarillo" }) {
  const [unit, setUnit] = useState<"horas" | "dias">(repeatEvery > 0 ? "dias" : "horas");
  const on = tone === "amarillo" ? "bg-amber-900 text-white" : "bg-[#594775] text-white";
  const off = tone === "amarillo" ? "text-amber-950 hover:bg-amber-100" : "text-[#594775] hover:bg-[#f6f1ec]";
  const box = tone === "amarillo" ? "border-amber-300 bg-white/80" : "border-[#efe7df] bg-white";
  const setEvery = (count: number, next: "horas" | "dias") => {
    setUnit(next);
    const clean = Math.max(0, Math.min(next === "horas" ? MAX_REMINDER_REPEAT_HOURS : MAX_REMINDER_REPEAT_DAYS, Math.trunc(count || 0)));
    onChange({ remindDays, repeatEvery: next === "horas" && clean ? -clean : clean });
  };
  return <div className="space-y-2" data-testid="reminder-timing">
    <p className="text-sm font-medium">Empezar a avisarme</p>
    <div className={"grid grid-cols-2 gap-1 rounded-2xl border p-1 sm:grid-cols-4 " + box}>
      {REMINDER_DAY_CHOICES.map(days => <button key={days} type="button" aria-pressed={remindDays === days} onClick={() => onChange({ remindDays: days, repeatEvery })} className={"min-h-11 rounded-xl text-sm font-semibold " + (remindDays === days ? on : off)}>{days === 0 ? "El mismo día" : days === 1 ? "1 día antes" : `${days} días antes`}</button>)}
    </div>
    <label className="flex flex-wrap items-center justify-end gap-2 text-xs">Otro plazo
      <Input type="number" inputMode="numeric" min={0} max={MAX_REMINDER_DAYS} value={remindDays} aria-label="Días antes" className="h-9 w-16 bg-white text-center" onChange={event => onChange({ remindDays: Math.max(0, Math.min(MAX_REMINDER_DAYS, Math.trunc(Number(event.target.value) || 0))), repeatEvery })} />
      días antes
    </label>
    <p className="text-sm font-medium">Frecuencia</p>
    <div className={"grid grid-cols-2 gap-1 rounded-2xl border p-1 sm:grid-cols-4 " + box} data-testid="reminder-repeat">
      {REMINDER_REPEAT_CHOICES.map(choice => <button key={choice.value} type="button" aria-pressed={repeatEvery === choice.value} onClick={() => onChange({ remindDays, repeatEvery: choice.value })} className={"min-h-11 rounded-xl text-sm font-semibold " + (repeatEvery === choice.value ? on : off)}>{choice.label}</button>)}
    </div>
    <div className="flex flex-wrap items-center justify-end gap-2 text-xs">Otra: cada
      <Input type="number" inputMode="numeric" min={1} max={unit === "horas" ? MAX_REMINDER_REPEAT_HOURS : MAX_REMINDER_REPEAT_DAYS} value={repeatEvery ? Math.abs(repeatEvery) : ""} aria-label="Repetir cada" className="h-9 w-16 bg-white text-center" onChange={event => setEvery(Number(event.target.value), unit)} />
      <select aria-label="Horas o días" value={repeatEvery > 0 ? "dias" : repeatEvery < 0 ? "horas" : unit} onChange={event => setEvery(Math.abs(repeatEvery), event.target.value as "horas" | "dias")} className="h-9 rounded-lg border border-[#ded6cf] bg-white px-2 text-sm">
        <option value="horas">horas</option>
        <option value="dias">días</option>
      </select>
    </div>
  </div>;
}

/**
 * Ventana emergente amarilla cuando llega la hora de un recordatorio: lo lee en voz alta (voz del navegador) y deja
 * «Entendido» (sigue la frecuencia), «Hecho» (no vuelve), «Más tarde» y cambiar la frecuencia y los días ahí mismo.
 */
export function ReminderAlert({ items, now, quietKeys = [], onAct, onOpenPatient }: { items: Reminder[]; now: Date; quietKeys?: string[]; onAct: (body: Record<string, unknown>) => Promise<Reminder | null>; onOpenPatient?: (id: number) => void }) {
  // En manos libres (conduciendo, conversando con Niza) no sale ni suena ningún recordatorio: lo que vence ahí
  // queda callado y no salta de golpe al volver al modo con pantalla (sigue a la vista en el panel y los post-it).
  const handsFree = useNizaHandsFree();
  const due = dueReminders(items, now, new Set(quietKeys));
  const current = handsFree ? undefined : due[0];
  // Si se pasa a manos libres mientras suena (o antes de que empiece la voz), se corta de inmediato.
  useEffect(() => { if (handsFree) { try { window.speechSynthesis?.cancel(); } catch { /* sin voz */ } } }, [handsFree]);
  const [voice, setVoice] = useState(true);
  const [editing, setEditing] = useState<{ remindDays: number; repeatEvery: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const spokenRef = useRef("");
  useEffect(() => { try { setVoice(window.localStorage.getItem(REMINDER_VOICE_KEY) !== "0"); } catch { /* Safari privado */ } }, []);
  const key = current ? `${current.id}|${current.nextAt}|${current.lastShownAt ?? ""}` : "";
  useEffect(() => {
    if (!current || spokenRef.current === key) return;
    spokenRef.current = key;
    if (!claimSpeech(key)) return;
    playIntakeChime();
    // La campanita va primero; la voz entra apenas termina.
    const timer = voice ? window.setTimeout(() => speak(reminderSpeech(current, new Date())), 700) : 0;
    return () => { if (timer) window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!current) return null;
  const run = async (body: Record<string, unknown>) => {
    setBusy(true); setFailure("");
    try { try { window.speechSynthesis?.cancel(); } catch { /* sin voz */ } await onAct({ id: current.id, ...body }); setEditing(null); }
    catch (cause) { setFailure(cause instanceof Error ? cause.message : "No se pudo guardar."); }
    finally { setBusy(false); }
  };
  const toggleVoice = () => { const next = !voice; setVoice(next); try { window.localStorage.setItem(REMINDER_VOICE_KEY, next ? "1" : "0"); } catch { /* Safari privado */ } if (next) speak(reminderSpeech(current, new Date())); else try { window.speechSynthesis?.cancel(); } catch { /* sin voz */ } };
  const saveTiming = () => editing && void run({ action: "update", text: current.text, eventDay: current.eventDay, time: current.time, patientId: current.patientId, patientName: current.patientName, ...editing });
  return <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/25 p-3 pt-[12vh] motion-safe:animate-in motion-safe:fade-in" data-testid="reminder-alert-backdrop">
    <div role="alertdialog" aria-modal="true" aria-labelledby="reminder-alert-title" aria-describedby="reminder-alert-text" data-testid="reminder-alert" className="max-h-[80dvh] w-full max-w-md overflow-y-auto rounded-2xl border-2 border-amber-400 bg-amber-100 p-4 text-amber-950 shadow-[0_18px_48px_-12px_rgba(120,80,0,.55)] motion-safe:animate-in motion-safe:zoom-in-95">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-amber-300 text-amber-950"><BellRing className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <p id="reminder-alert-title" className="text-xs font-semibold uppercase tracking-wide text-amber-800">Recordatorio{due.length > 1 ? ` · 1 de ${due.length}` : ""}</p>
          <p id="reminder-alert-text" className="mt-0.5 break-words text-lg font-semibold leading-snug" data-testid="reminder-alert-text">{current.text}</p>
          {current.patientName && <p className="mt-1 inline-block rounded-full bg-amber-300/70 px-3 py-0.5 text-sm font-semibold" data-testid="reminder-alert-patient">Paciente: {current.patientName}</p>}
          <p className="mt-1 text-sm">{dayLabel(current.eventDay)} · <strong>{countdown(current.eventDay, now)}</strong> · {repeatLabel(current.repeatEvery)}{current.eventRepeat ? ` · se repite ${eventRepeatLabel(current.eventRepeat)}` : ""}</p>
        </div>
        <button type="button" onClick={toggleVoice} aria-pressed={voice} aria-label={voice ? "Silenciar la voz" : "Activar la voz"} className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-amber-200" data-testid="reminder-alert-voice">{voice ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}</button>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button disabled={busy} className="min-h-11 bg-amber-900 text-white hover:bg-amber-950" onClick={() => void run({ action: "seen" })} data-testid="reminder-alert-ok">Entendido</Button>
        <Button disabled={busy} variant="outline" className="min-h-11 border-emerald-700 bg-white text-emerald-800 hover:bg-emerald-50" onClick={() => void run({ action: "done" })} data-testid="reminder-alert-done"><Check className="mr-1 size-4" />Hecho</Button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1 text-sm">
        <span className="mr-1">Más tarde:</span>
        {REMINDER_SNOOZE_CHOICES.map(choice => <button key={choice.minutes} type="button" disabled={busy} onClick={() => void run({ action: "snooze", minutes: choice.minutes })} className="min-h-9 rounded-lg border border-amber-300 bg-white/70 px-3 font-medium hover:bg-white">{choice.label}</button>)}
      </div>
      <div className="mt-3 flex flex-wrap gap-2 text-sm">
        <button type="button" className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 font-medium underline-offset-2 hover:underline" onClick={() => speak(reminderSpeech(current, new Date()))}><Volume2 className="size-4" />Escuchar</button>
        {current.patientId && onOpenPatient && <button type="button" className="inline-flex min-h-9 items-center rounded-lg px-2 font-medium underline-offset-2 hover:underline" onClick={() => onOpenPatient(current.patientId!)}>Abrir ficha{current.patientName ? ` de ${current.patientName}` : ""}</button>}
        <button type="button" aria-expanded={!!editing} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 font-medium underline-offset-2 hover:underline" onClick={() => setEditing(editing ? null : { remindDays: current.remindDays, repeatEvery: current.repeatEvery })} data-testid="reminder-alert-edit"><Pencil className="size-4" />Frecuencia y días</button>
      </div>
      {editing && <div className="mt-2 space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-3">
        <ReminderTiming tone="amarillo" remindDays={editing.remindDays} repeatEvery={editing.repeatEvery} onChange={setEditing} />
        <p className="text-sm" role="status">{reminderSummary({ ...current, ...editing, doneAt: null, nextAt: "pendiente" })}</p>
        <Button disabled={busy} className="min-h-11 w-full bg-amber-900 text-white hover:bg-amber-950" onClick={saveTiming} data-testid="reminder-alert-save">Guardar frecuencia y días</Button>
      </div>}
      {failure && <p role="alert" className="mt-2 text-sm font-medium text-[#a43542]">{failure}</p>}
    </div>
  </div>;
}

const emptyDraft = (today: string): ReminderDraft => ({ text: "", eventDay: today, time: DEFAULT_REMINDER_TIME, remindDays: 0, repeatEvery: 0, patientId: null, patientName: "", eventRepeat: "" });

/** Panel de Inicio: los recordatorios con su próximo aviso; crear, cambiar, marcar hecho o eliminar. */
export function RemindersPanel({ items, error, now, onAct, onOpenPatient }: { items: Reminder[]; error: string; now: Date; onAct: (body: Record<string, unknown>) => Promise<Reminder | null>; onOpenPatient?: (id: number) => void }) {
  const today = chileParts(now).day;
  const [draft, setDraft] = useState<ReminderDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [showDone, setShowDone] = useState(false);
  // El mensaje se ve completo: el área crece con el texto (sin recortar ni desplazar).
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => { const box = textRef.current; if (box) { box.style.height = "auto"; box.style.height = `${box.scrollHeight + 2}px`; } }, [draft?.text, draft !== null]);
  // Dictar el recordatorio: usa el motor de dictado de SpeakDent y separa lo dicho (texto, día, días antes, hora, frecuencia).
  const engine = useRef<ReturnType<typeof createAudioTranscription> | null>(null);
  const [listening, setListening] = useState(false), [transcribing, setTranscribing] = useState(false);
  const [dictated, setDictated] = useState("");
  const livePreview = useLivePreview();
  useEffect(() => () => { engine.current?.abort(); }, []);
  const startDictation = () => {
    if (!draft) return;
    setFailure(""); setDictated(""); livePreview.reset();
    engine.current ??= createAudioTranscription();
    if (!engine.current.isSupported()) { setFailure(engine.current.unsupportedMessage()); return; }
    setListening(true);
    engine.current.start("", {
      onStatus: status => { setTranscribing(status === "transcribing"); setListening(status === "starting" || status === "recording"); },
      ...livePreview.handlers,
      onTranscript: value => {
        const spoken = parseSpokenReminder(value, today);
        setDictated(value.trim());
        setDraft(current => current && ({ ...current, text: spoken.text || value.trim(), ...(spoken.eventDay ? { eventDay: spoken.eventDay } : {}), ...(spoken.time ? { time: spoken.time } : {}), ...(spoken.remindDays !== null ? { remindDays: spoken.remindDays } : {}), ...(spoken.repeatEvery !== null ? { repeatEvery: spoken.repeatEvery } : {}), ...(spoken.eventRepeat ? { eventRepeat: spoken.eventRepeat } : {}) }));
      },
      onError: message => { setFailure(message); setListening(false); setTranscribing(false); },
      onEnd: () => { setListening(false); setTranscribing(false); },
    });
  };
  const stopDictation = () => { setTranscribing(true); setListening(false); engine.current?.stop(); };
  const pending = items.filter(item => reminderState(item, now) !== "terminado");
  const finished = items.filter(item => reminderState(item, now) === "terminado");
  const run = async (body: Record<string, unknown>) => {
    setBusy(true); setFailure("");
    try { await onAct(body); return true; }
    catch (cause) { setFailure(cause instanceof Error ? cause.message : "No se pudo guardar."); return false; }
    finally { setBusy(false); }
  };
  const save = async () => {
    if (!draft) return;
    const { id, ...fields } = draft;
    if (await run({ action: id ? "update" : "create", ...(id ? { id } : {}), ...fields, note: !fields.eventDay })) setDraft(null);
  };
  const row = (item: Reminder) => {
    const state = reminderState(item, now);
    return <li key={item.id} id={`recordatorio-${item.id}`} className={"rounded-xl border p-3 " + (state === "ahora" ? "border-amber-400 bg-amber-50" : state === "terminado" ? "border-[#efe7df] bg-[#faf8f6] opacity-80" : "border-[#efe7df] bg-white")} data-testid="reminder-row">
      <div className="flex flex-col gap-2">
        <div className="min-w-0">
          <p className={"whitespace-pre-line break-words text-sm font-semibold leading-snug text-[#37353e] " + (item.doneAt ? "line-through" : "")}>{item.text}</p>
          {item.patientName && <p className="mt-0.5 text-xs font-semibold text-[#594775]" data-testid="reminder-row-patient">Paciente: {item.patientName}</p>}
          <p className="mt-0.5 text-xs text-[#6e6b7b]">{state === "nota" ? "Nota, sin aviso" : <>{dayLabel(item.eventDay)} · <strong className={state === "ahora" ? "text-amber-800" : ""}>{item.doneAt ? "✓ Hecho" : countdown(item.eventDay, now)}</strong> · {reminderSummary(item)}</>}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {item.doneAt ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void run({ action: "undo", id: item.id })}>Reabrir</Button>
            : <Button size="sm" disabled={busy} className="bg-emerald-700 hover:bg-emerald-800" onClick={() => void run({ action: "done", id: item.id })}><Check className="mr-1 size-3.5" />Hecho</Button>}
          <Button size="sm" variant="outline" disabled={busy} aria-label="Editar recordatorio" onClick={() => setDraft({ id: item.id, text: item.text, eventDay: item.eventDay, time: item.time, remindDays: item.remindDays, repeatEvery: item.repeatEvery, patientId: item.patientId, patientName: item.patientName, eventRepeat: item.eventRepeat })}><Pencil className="size-3.5" /></Button>
          {item.patientId && onOpenPatient && <Button size="sm" variant="outline" onClick={() => onOpenPatient(item.patientId!)}>Ficha</Button>}
          <Button size="sm" variant="outline" disabled={busy} aria-label="Eliminar recordatorio" onClick={() => { if (window.confirm("¿Eliminar este recordatorio?")) void run({ action: "remove", id: item.id }); }}><Trash2 className="size-3.5" /></Button>
        </div>
      </div>
    </li>;
  };
  return <section id="recordatorios-panel" aria-label="Recordatorios" data-testid="reminders-panel" className="rounded-2xl border border-[#efe7df] bg-white p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><BellRing className="size-5 text-amber-600" />Recordatorios{pending.length ? ` (${pending.length})` : ""}</h2>
      {!draft && <Button size="sm" className="min-h-10 bg-[#594775] hover:bg-[#4b3b62]" onClick={() => setDraft(emptyDraft(today))} data-testid="reminder-new"><Plus className="mr-1 size-4" />Nuevo</Button>}
    </div>
    <p className="mt-1 flex items-center gap-1 text-xs text-[#6e6b7b]"><Mic className="size-3.5" />Dile a Niza «recuérdame 3 días antes que revise los insumos para la cirugía de…», también cosas tuyas como «recuérdame el cumpleaños de mi mamá el 3 de marzo», o pregúntale «¿qué recordatorios tengo?». Cuando llegue la hora, aparece una ventana amarilla y te lo dice en voz alta.</p>
    {(error || failure) && <p role="alert" className="mt-2 text-sm font-medium text-[#a43542]">{failure || error}</p>}
    {draft && <div className="mt-3 space-y-3 rounded-xl border border-[#e8ded5] bg-[#fbf9f7] p-3" data-testid="reminder-form">
      <div className="flex items-center justify-between"><p className="font-semibold">{draft.id ? "Editar recordatorio" : "Nuevo recordatorio"}</p><button type="button" aria-label="Cerrar" className="grid size-9 place-items-center rounded-lg hover:bg-[#f1ebe5]" onClick={() => setDraft(null)}><X className="size-4" /></button></div>
      <div className="space-y-1">
        <label className="block space-y-1 text-sm font-medium">¿Qué hay que recordar?
          <textarea ref={textRef} rows={2} value={draft.text} maxLength={MAX_REMINDER_TEXT} placeholder="Revisar los insumos para la cirugía" onChange={event => setDraft({ ...draft, text: event.target.value })} data-testid="reminder-text" className="block w-full min-w-0 resize-none overflow-hidden whitespace-pre-wrap break-words rounded-md border border-input bg-transparent px-3 py-2 text-sm leading-snug shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50" />
        </label>
        <Button type="button" variant="outline" className={"min-h-11 w-full " + (listening ? "fx-mic-live border-[#a43542] text-[#a43542]" : "border-[#d6c5b3] bg-gradient-to-br from-[#fbf7f2] via-[#f3eae0] to-[#e9dccd] text-[#473a6d]")} disabled={transcribing || busy} onClick={listening ? stopDictation : startDictation} data-testid="reminder-dictate">
          {listening ? <MicOff className="mr-2 size-4" /> : <Mic className="mr-2 size-4" />}{listening ? "Detener" : transcribing ? "Transcribiendo…" : "Dictar el recordatorio"}
        </Button>
        <LivePreviewText preview={livePreview} recording={listening} transcribing={transcribing} />
        {dictated && !listening && <p className="text-xs text-[#6e6b7b]" data-testid="reminder-dictated">Escuché: «{dictated}». Revisa el día, los días antes y la frecuencia abajo.</p>}
        {!dictated && <p className="text-xs text-[#6e6b7b]">Puedes decirlo todo junto: «recuérdame 3 días antes que revise los insumos de la cirugía de Ana el 18 de diciembre, cada día».</p>}
      </div>
      {draft.patientName && <p className="text-xs text-[#6e6b7b]">Paciente: {draft.patientName} <button type="button" className="underline" onClick={() => setDraft({ ...draft, patientId: null, patientName: "" })}>quitar</button></p>}
      <NoteOnlyOption checked={!draft.eventDay} onChange={checked => setDraft({ ...draft, eventDay: checked ? "" : today })} />
      {draft.eventDay !== "" && <><div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
        <label className="block space-y-1 text-sm font-medium">Día del evento
          <Input type="date" min={today} value={draft.eventDay} onChange={event => setDraft({ ...draft, eventDay: event.target.value })} data-testid="reminder-day" />
        </label>
        <label className="block space-y-1 text-sm font-medium">Hora del aviso
          <Input type="time" value={draft.time} onChange={event => setDraft({ ...draft, time: event.target.value })} />
        </label>
      </div>
      <fieldset className="space-y-1" data-testid="reminder-event-repeat">
        <legend className="text-sm font-medium">¿El evento se repite? <span className="font-normal text-[#6e6b7b]">(cumpleaños, pagos, reuniones)</span></legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {EVENT_REPEAT_CHOICES.map(choice => <button key={choice.value || "no"} type="button" aria-pressed={draft.eventRepeat === choice.value} onClick={() => setDraft({ ...draft, eventRepeat: choice.value })} className={"min-h-11 rounded-xl text-sm font-semibold " + (draft.eventRepeat === choice.value ? "bg-[#594775] text-white" : "border border-[#e0d6ec] bg-white text-[#594775]")}>{choice.label}</button>)}
        </div>
      </fieldset>
      <ReminderTiming remindDays={draft.remindDays} repeatEvery={draft.repeatEvery} onChange={value => setDraft({ ...draft, ...value })} /></>}
      {/^\d{4}-\d{2}-\d{2}$/.test(draft.eventDay) && <p role="status" className="text-sm text-[#594775]" data-testid="reminder-when">{reminderSummary({ ...draft, nextAt: "pendiente", doneAt: null })}{addDays(draft.eventDay, -draft.remindDays) < today ? " Ese plazo ya empezó: el primer aviso sale apenas lo guardes." : ""}</p>}
      <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setDraft(null)}>Cancelar</Button><Button disabled={busy || !draft.text.trim()} className="bg-[#594775] hover:bg-[#4b3b62]" onClick={() => void save()} data-testid="reminder-save">{busy ? "Guardando…" : "Guardar"}</Button></div>
    </div>}
    {!pending.length && !draft && !error && <p className="py-4 text-center text-sm text-[#6e6b7b]">No tienes recordatorios pendientes.</p>}
    {pending.length > 0 && <ul className="mt-3 space-y-2">{pending.map(row)}</ul>}
    {finished.length > 0 && <div className="mt-3"><button type="button" className="text-sm font-medium text-[#594775] underline" onClick={() => setShowDone(!showDone)}>{showDone ? "Ocultar terminados" : `Ver terminados (${finished.length})`}</button>{showDone && <ul className="mt-2 space-y-2">{finished.map(row)}</ul>}</div>}
  </section>;
}

/** Un papel por recordatorio: la X solo oculta este papel durante la carga actual. */
const postItPlayed = new Set<number>();
const postItDismissed = new Set<number>();
function IndividualPostIt({ item, palette, slot, count, onClose, onOpen }: { item: Reminder; palette: PostItPalette; slot: number; count: number; onClose: () => void; onOpen: () => void }) {
  const meta = item.eventDay ? `${item.patientName ? item.patientName + " · " : ""}${dayLabel(item.eventDay)}` : "Nota";
  const signature = JSON.stringify([item.text, meta, palette.light]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frozenRef = useRef<HTMLCanvasElement | null>(null);
  const noteRef = useRef<HTMLButtonElement | null>(null);
  const [layoutVersion, setLayoutVersion] = useState(0);
  const [settled, setSettled] = useState(() => postItPlayed.has(item.id));
  const [glFrame, setGlFrame] = useState<{ signature: string; height: number; phase: 'flight' | 'frozen' } | null>(null);
  const delay = postItDelay(slot, count);
  // Si cambia el ancho o el alto (rotación, fuente, texto), regeneramos la imagen 3D fija.
  useEffect(() => {
    const note = noteRef.current;
    if (!note || typeof ResizeObserver === 'undefined') return;
    let width = note.offsetWidth, height = note.offsetHeight;
    const observer = new ResizeObserver(() => {
      const w = note.offsetWidth, h = note.offsetHeight;
      if (w === width && h === height) return;
      width = w; height = h; setLayoutVersion(v => v + 1);
    });
    observer.observe(note);
    return () => observer.disconnect();
  }, []);
  // El HTML conserva el texto real, accesibilidad y respaldo si WebGL falla.
  useEffect(() => {
    setGlFrame(null);
    const animate = !postItPlayed.has(item.id);
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    postItPlayed.add(item.id);
    if (reduceMotion) { setSettled(true); return; }
    let cancelled = false, lost = false;
    let stop: (() => void) | null = null;
    let finishTimer: number | undefined;
    const canvas = canvasRef.current;
    const snapshot = frozenRef.current;
    const note = noteRef.current;
    const fallback = () => {
      if (cancelled || lost) return;
      lost = true;
      setGlFrame(null);
      setSettled(true);
      if (finishTimer !== undefined) window.clearTimeout(finishTimer);
      const release = stop; stop = null; release?.();
    };
    // WebGL también en móviles; CSS solo cuando el lienzo o el contexto no está disponible.
    if (!canvas || !snapshot || !note) {
      finishTimer = window.setTimeout(fallback, POSTIT_DURATION_MS + delay + 50);
      return () => { cancelled = true; window.clearTimeout(finishTimer); };
    }
    canvas.addEventListener("webglcontextlost", fallback);
    finishTimer = window.setTimeout(fallback, 8000);
    void import("@/lib/postit-gl").then(mod => {
      if (cancelled || lost) return;
      const cardWidth = canvas.parentElement?.clientWidth ?? 144;
      const scale = Math.max(0.25, cardWidth / mod.PW);
      const { content, texture } = mod.makeCardTexture(note, palette);
      const height = Math.ceil(content.height * scale + 140);
      canvas.style.height = `${height}px`;
      const onSettled = (source: HTMLCanvasElement) => {
        if (cancelled || lost) return;
        try {
          snapshot.width = source.width; snapshot.height = source.height;
          const ctx = snapshot.getContext("2d");
          if (!ctx) { fallback(); return; }
          // Copiar dentro del último RAF, antes de que WebGL descarte el drawing buffer.
          ctx.drawImage(source, 0, 0);
          lost = true;
          if (finishTimer !== undefined) window.clearTimeout(finishTimer);
          canvas.removeEventListener("webglcontextlost", fallback);
          setGlFrame({ signature, height, phase: "frozen" });
          setSettled(true);
          // El fotograma queda intacto en 2D, sin RAF ni contexto GPU activo.
          const release = stop; stop = null; release?.();
        } catch { fallback(); }
      };
      const run = mod.startPostIt(canvas, { content, texture, animate, reduceMotion: false, palette, scale, durationMs: POSTIT_DURATION_MS, delayMs: animate ? delay : 0, rightPad: 20 / scale, topPad: 110 / scale, finalAngle: (slot % 2 ? 2 : -2) * Math.PI / 180, onSettled });
      if (!run) { fallback(); return; }
      stop = run.stop;
      setGlFrame({ signature, height, phase: "flight" });
    }).catch(fallback);
    return () => {
      cancelled = true;
      canvas.removeEventListener("webglcontextlost", fallback);
      if (finishTimer !== undefined) window.clearTimeout(finishTimer);
      stop?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, signature, layoutVersion]);
  const activeFrame = glFrame?.signature === signature ? glFrame : null;
  const gl = activeFrame?.phase === "flight";
  const frozen = activeFrame?.phase === "frozen";
  const style = {
    "--paper-light": palette.light, "--paper-dark": palette.dark,
    "--paper-ink": palette.ink, "--paper-accent": palette.accent, "--paper-fold": palette.fold,
    "--paper-angle": slot % 2 ? "-2deg" : "2deg",
    "--paper-delay": `${delay}ms`, "--paper-duration": `${POSTIT_DURATION_MS}ms`,
  } as CSSProperties;
  return <article className={"postit-wrap postit-card relative min-w-0 " + (gl ? "postit-gl" : frozen ? "postit-static postit-frozen" : settled ? "postit-static" : "")} style={style} data-testid="reminder-postit-card" data-color={palette.light}>
    <canvas key={`${signature}:${layoutVersion}`} ref={canvasRef} aria-hidden="true" className="postit-card-canvas pointer-events-none absolute z-20" style={{ height: activeFrame?.height ?? 270, visibility: gl ? "visible" : "hidden" }} />
    <canvas ref={frozenRef} aria-hidden="true" data-testid="postit-final-frame" className="postit-card-canvas postit-final-frame pointer-events-none absolute z-20" style={{ height: activeFrame?.height ?? 270, visibility: frozen ? "visible" : "hidden" }} />
    <button type="button" onClick={onClose} aria-label={`Ocultar recordatorio: ${item.text}`} title="Ocultar por ahora" data-testid="reminder-postit-close" className="postit-x postit-card-close absolute z-30 grid place-items-center"><X className="size-4" aria-hidden="true" /></button>
    <div className="postit-fly relative">
      <span className="postit-dust" aria-hidden="true" />
      <span className="postit-tape" aria-hidden="true" />
      <button ref={noteRef} type="button" onClick={onOpen} aria-label={`Ver recordatorio completo: ${item.text}. ${meta}`} title={item.text} className="postit-note cursor-pointer">
        <span className="postit-fold" aria-hidden="true" />
        <b className="postit-card-label">Recordatorio</b>
        <span className="postit-card-preview">{item.text}</span>
        <span className="postit-card-meta">{meta}</span>
      </button>
    </div>
  </article>;
}

/** Celular (< 768 px, el mismo corte que el CSS): menos papeles para no empujar el resto de Inicio. */
function useNarrowScreen() {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && (window.matchMedia?.("(max-width: 767px)").matches ?? false));
  useEffect(() => {
    const query = window.matchMedia?.("(max-width: 767px)");
    if (!query) return;
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return narrow;
}

export function ReminderPostIt({ items, now }: { items: Reminder[]; now: Date }) {
  const pending = items.filter(item => reminderState(item, now) !== "terminado")
    .sort((a, b) => (a.eventDay || "9999").localeCompare(b.eventDay || "9999") || a.time.localeCompare(b.time));
  const [dismissed, setDismissed] = useState(() => new Set(postItDismissed));
  const mobile = useNarrowScreen();
  const { shown, more } = visiblePostIts(pending, dismissed, mobile ? POSTIT_MAX_VISIBLE_MOBILE : POSTIT_MAX_VISIBLE);
  if (!shown.length) return null;
  const open = (id?: number) => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const target = (id === undefined ? null : document.getElementById(`recordatorio-${id}`)) ?? document.getElementById("recordatorios-panel");
    target?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
  };
  return <div className="postit-board min-w-0 max-w-full self-start max-md:order-2 md:order-last" data-testid="reminder-postit" aria-label="Recordatorios pendientes">
    <div className="postit-board-grid" data-columns={postItColumns(shown.length, mobile)} style={{ "--paper-count": postItColumns(shown.length, mobile) } as CSSProperties}>
      {shown.map((item, slot) => <IndividualPostIt key={item.id} item={item} slot={slot} count={shown.length} palette={postItPalette(slot, postItColumns(shown.length, mobile))} onOpen={() => open(item.id)} onClose={() => {
        postItDismissed.add(item.id);
        setDismissed(previous => new Set([...previous, item.id]));
      }} />)}
    </div>
    {more > 0 && <button type="button" onClick={() => open()} className="postit-more">+{more} más · Ver todos</button>}
  </div>;
}

/**
 * Limpieza única de los avisos «automáticos» de la antigua función «Lo que viene» (ya eliminada): borra los recordatorios
 * que esa función creó en este equipo (sus ids quedaron guardados en el navegador) y las marcas, para no dejar avisos fantasma.
 */
export function LegacyAutoRemindersCleanup({ items, loaded, act }: { items: Reminder[]; loaded: boolean; act: (body: Record<string, unknown>) => Promise<Reminder | null> }) {
  const ran = useRef(false);
  useEffect(() => {
    if (!loaded || ran.current) return;
    ran.current = true;
    let ids: number[] = [];
    try {
      const raw = JSON.parse(window.localStorage.getItem("gd-prep-auto-map") || "{}") as Record<string, { id?: unknown }>;
      ids = Object.values(raw ?? {}).map(entry => Number(entry?.id)).filter(id => Number.isInteger(id) && id > 0);
    } catch { ids = []; }
    const present = ids.filter(id => items.some(item => item.id === id));
    void (async () => {
      try { for (const id of present) await act({ action: "remove", id }); }
      catch { return; /* se reintenta en la próxima carga */ }
      try { window.localStorage.removeItem("gd-prep-auto-map"); window.localStorage.removeItem("gd-prep-auto"); } catch { /* sin almacenamiento */ }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);
  return null;
}
