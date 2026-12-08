// Citas agendadas en la ficha («Agendar control») mostradas como eventos de la agenda general.
import { normalizedAppointmentText } from "./appointment-booking.ts";
export type FichaAppointment = { id: number; patientId: number; day: string; time: string; reason: string; minutes?: number };
export type AgendaEvent = { id: number; title: string; startAt: string; endAt: string; sourceTimeZone: string; htmlLink: string | null; status: string; allDay: boolean; patientId: number | null };

const localDayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));

/** Unifica citas equivalentes de ficha y Google, dando prioridad a la hora guardada en la ficha. */
export function uniqueAgendaEvents(events: AgendaEvent[], attendance: Record<string, string> = {}): AgendaEvent[] {
  const statusOf = (event: AgendaEvent) => attendance[event.id > 0 ? `cal:${event.id}` : `app:${-event.id}`] ?? "";
  const cancelled = (event: AgendaEvent) => ["cancelada", "reagendada"].includes(statusOf(event));
  const ordered = [...events].sort((a, b) => Number(cancelled(a)) - Number(cancelled(b)) || Number(a.id >= 0) - Number(b.id >= 0) || a.startAt.localeCompare(b.startAt));
  const seen = new Set<string>();
  return ordered.filter(event => {
    if (event.allDay) return true;
    const title = normalizedAppointmentText(event.title);
    if (!title) return true;
    const key = `${localDayOf(event.startAt)}|${title}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => a.startAt.localeCompare(b.startAt));
}

const chileParts = (date: Date) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date).map(p => [p.type, p.value]));
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
};

/** Hora de reloj de Chile (dd-mm-aaaa o aaaa-mm-dd + hh:mm) → instante ISO UTC. */
export function chileLocalToIso(day: string, time: string): string | null {
  const bits = day.split("-").map(Number);
  const [y, m, d] = bits[0] > 31 ? bits : [bits[2], bits[1], bits[0]];
  const [h, min] = time.split(":").map(Number);
  if ([y, m, d, h, min].some(n => !Number.isFinite(n))) return null;
  const wanted = Date.UTC(y, m - 1, d, h, min);
  let guess = wanted;
  for (let i = 0; i < 2; i++) guess += wanted - chileParts(new Date(guess));
  return new Date(guess).toISOString();
}

export function appointmentsAsEvents(appointments: FichaAppointment[], patientName: (id: number) => string, existing: Array<Pick<AgendaEvent, "patientId" | "startAt" | "title">>): AgendaEvent[] {
  const taken = new Set(existing.flatMap(e => [e.patientId !== null ? `${e.patientId}|${e.startAt.slice(0, 16)}` : "", `${e.title}|${e.startAt.slice(0, 16)}`]).filter(Boolean));
  const out: AgendaEvent[] = [];
  for (const a of appointments) {
    const startAt = chileLocalToIso(a.day, a.time);
    if (!startAt || taken.has(`${a.patientId}|${startAt.slice(0, 16)}`)) continue;
    const endAt = new Date(new Date(startAt).getTime() + (a.minutes && a.minutes > 0 ? a.minutes : 30) * 60000).toISOString();
    const name = patientName(a.patientId);
    const title = [name, a.reason].filter(Boolean).join(" · ");
    if (taken.has(`${title}|${startAt.slice(0, 16)}`)) continue;
    out.push({ id: -a.id, title, startAt, endAt, sourceTimeZone: "America/Santiago", htmlLink: null, status: "confirmed", allDay: false, patientId: a.patientId });
  }
  return out;
}
