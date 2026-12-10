"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { chileParts, type Reminder } from "@/lib/reminders";
import { setUpcomingProvider } from "@/lib/upcoming-bridge";
import { prepLine, prepReminderText, upcomingPrep, UPCOMING_DAYS, type PrepItem, type PrepNote } from "@/lib/upcoming-prep";
import type { TodayEvent, TodayPatient } from "@/lib/today-agenda";

/** Recordatorios automáticos ya creados en este equipo (por cita y tipo): si los quitas, no se vuelven a crear. */
const AUTO_KEY = "gd-prep-auto";
const readAuto = (): string[] => { try { const list = JSON.parse(window.localStorage.getItem(AUTO_KEY) || "[]") as unknown; return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : []; } catch { return []; } };
const saveAuto = (list: string[]) => { try { window.localStorage.setItem(AUTO_KEY, JSON.stringify(list.slice(-300))); } catch { /* sin almacenamiento */ } };

/**
 * «Lo que viene» en Inicio: revisa la agenda de los próximos 3 días y la última atención de cada paciente citado,
 * y propone qué preparar. Además deja un recordatorio automático (se ve en «Recordatorios» y se puede quitar).
 */
export function UpcomingPrep({ events, patients, notes, reminders, onOpenPatient }: {
  events: TodayEvent[]; patients: TodayPatient[]; notes: PrepNote[];
  reminders: { items: Reminder[]; loaded: boolean; act: (body: Record<string, unknown>) => Promise<Reminder | null> };
  onOpenPatient: (id: number) => void;
}) {
  const today = chileParts(new Date()).day;
  const items = useMemo(() => upcomingPrep({ events, patients, notes, now: new Date() }), [events, patients, notes, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const itemsRef = useRef<PrepItem[]>(items);
  itemsRef.current = items;
  useEffect(() => { setUpcomingProvider(() => itemsRef.current); return () => setUpcomingProvider(null); }, []);
  const [open, setOpen] = useState<string | null>(null);
  const creating = useRef(new Set<string>());

  // Autorrecordatorios: uno por cita y tipo, una sola vez; no se repite si ya existe o si lo quitaste.
  const { items: existing, loaded, act } = reminders;
  useEffect(() => {
    if (!loaded) return;
    const made = new Set(readAuto());
    const todo = items.filter(item => !item.review && item.patientId && !made.has(item.key) && !creating.current.has(item.key));
    if (!todo.length) return;
    void (async () => {
      for (const item of todo) {
        creating.current.add(item.key);
        const text = prepReminderText(item);
        const duplicate = existing.some(entry => entry.eventDay === item.day && entry.patientId === item.patientId && entry.text === text);
        try {
          if (!duplicate) {
            const days = Math.max(0, Math.round((Date.parse(`${item.day}T12:00:00Z`) - Date.parse(`${chileParts(new Date()).day}T12:00:00Z`)) / 86_400_000));
            await act({ action: "create", text, eventDay: item.day, time: "08:00", remindDays: Math.min(days, UPCOMING_DAYS), repeatEvery: 0, patientId: item.patientId, patientName: item.patientName });
          }
          saveAuto([...readAuto(), item.key]);
        } catch { creating.current.delete(item.key); /* se reintenta en la próxima apertura */ }
      }
    })();
  }, [loaded, items]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!items.length) return null;
  const now = new Date();
  const byDay = items.reduce<Record<string, PrepItem[]>>((acc, item) => { (acc[item.day] ??= []).push(item); return acc; }, {});
  const dayName = (day: string) => day === today ? "Hoy" : new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`)).replace(/^./, c => c.toUpperCase());
  return <section aria-label="Lo que viene" data-testid="upcoming-prep" className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
    <h2 className="flex items-center gap-2 text-lg font-semibold text-amber-950"><CalendarClock className="size-5 text-amber-700" />Lo que viene · próximos {UPCOMING_DAYS} días</h2>
    <p className="mt-1 text-xs text-amber-900">SpeakDent revisó la agenda y la última atención de cada paciente. Son sugerencias de preparación: tú decides.</p>
    <div className="mt-3 space-y-3">
      {Object.entries(byDay).map(([day, list]) => <div key={day}>
        <p className="mb-1 text-sm font-semibold text-amber-950">{dayName(day)}</p>
        <ul className="space-y-2">{list.map(item => <li key={item.key} className="rounded-xl border border-amber-200 bg-white p-3" data-testid="upcoming-item">
          <p className="break-words font-semibold text-[#37353e]">{item.time} · {item.patientName || item.title}</p>
          <p className="text-sm font-medium text-amber-900">{item.label}</p>
          <p className="mt-0.5 break-words text-xs text-[#6e6b7b]">{item.because}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {item.patientId && <Button size="sm" variant="outline" onClick={() => onOpenPatient(item.patientId!)}>Abrir ficha</Button>}
            {!item.review && <button type="button" aria-expanded={open === item.key} onClick={() => setOpen(open === item.key ? null : item.key)} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-sm font-medium text-[#594775] hover:bg-[#f7f1eb]">Qué preparar<ChevronDown className={"size-4 transition-transform " + (open === item.key ? "rotate-180" : "")} /></button>}
          </div>
          {open === item.key && <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[#37353e]">{item.checklist.map(step => <li key={step}>{step}</li>)}</ul>}
        </li>)}</ul>
      </div>)}
    </div>
    <p className="sr-only">{items.map(item => prepLine(item, now)).join(". ")}</p>
  </section>;
}
