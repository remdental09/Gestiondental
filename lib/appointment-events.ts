// Citas agendadas en la ficha («Agendar control») mostradas como eventos de la agenda general.
import { normalizedAppointmentText } from "./appointment-booking.ts";
export type FichaAppointment = { id: number; patientId: number; day: string; time: string; reason: string; minutes?: number };
export type AgendaEvent = { id: number; title: string; startAt: string; endAt: string; sourceTimeZone: string; htmlLink: string | null; status: string; allDay: boolean; patientId: number | null; appointmentId?: number };

/** Estado de cierre visible en las tarjetas de la agenda. */
export function agendaClosedStatus(status: string | undefined): "cancelada" | "reagendada" | null {
  return status === "cancelada" || status === "reagendada" ? status : null;
}
const isClosed = (status: string | undefined) => agendaClosedStatus(status) !== null;
const minuteOf = (iso: string) => Math.floor(Date.parse(iso) / 60000);

/**
 * Una sola tarjeta por cita. La cita de la ficha y su evento de Google Calendar son la misma cita aunque el título
 * no coincida (el evento dice solo el nombre y la ficha «Nombre · Cita»). Se reconocen por su enlace
 * (`appointmentId` del evento) o, sin enlace, por mismo paciente y misma hora de inicio. Queda el evento de Google,
 * para que «Editar» y «Eliminar» actúen en los dos lados; `appointmentId` recuerda la cita de la ficha.
 * `pending`: eventos con un cambio hecho en la app que aún no llega a Google (manda la hora de la ficha).
 */
export function mergeAgendaEvents(calendar: AgendaEvent[], own: AgendaEvent[], options: { patientOf?: (event: AgendaEvent) => number | null; attendance?: Record<string, string>; pending?: number[] } = {}): AgendaEvent[] {
  const { patientOf = event => event.patientId, attendance = {}, pending = [] } = options;
  const ownById = new Map(own.map(event => [-event.id, event]));
  const closed = (event: AgendaEvent) => isClosed(attendance[event.id > 0 ? `cal:${event.id}` : `app:${-event.id}`]);
  const linkedIds = new Set(calendar.flatMap(event => event.id > 0 && event.appointmentId ? [event.appointmentId] : []));
  const real = calendar.filter(event => event.id > 0).map(event => {
    const twin = event.appointmentId && pending.includes(event.id) ? ownById.get(event.appointmentId) : undefined;
    return twin ? { ...event, startAt: twin.startAt, endAt: twin.endAt } : { ...event };
  });
  // Orden de preferencia: vigentes antes que canceladas; evento enlazado, otros de Google, ficha y respaldo antiguo (id negativo).
  const rank = (event: AgendaEvent) => event.appointmentId ? 0 : 1;
  const ordered = [
    ...real.sort((a, b) => Number(closed(a)) - Number(closed(b)) || rank(a) - rank(b)),
    ...own.filter(event => !linkedIds.has(-event.id)).sort((a, b) => Number(closed(a)) - Number(closed(b))),
    ...calendar.filter(event => event.id <= 0),
  ];
  const slots = new Map<string, AgendaEvent>();
  const out: AgendaEvent[] = [];
  const isOwn = new Set<AgendaEvent>(own);
  for (const event of ordered) {
    const patient = event.allDay ? null : patientOf(event);
    const slot = patient === null ? "" : `${patient}|${minuteOf(event.startAt)}`;
    const kept = slot ? slots.get(slot) : undefined;
    // Una cita cancelada no se funde con una vigente a la misma hora: se oculta, pero no le traspasa su estado.
    if (kept) {
      if (isOwn.has(event) && kept.id > 0 && !kept.appointmentId && !closed(event)) kept.appointmentId = -event.id;
      continue;
    }
    if (slot) slots.set(slot, event);
    out.push(event);
  }
  return out;
}

/** Estado de cada tarjeta unida: lo marcado antes en la copia de la ficha se sigue viendo en la de Google. */
export function attendanceForAgenda<S extends string>(events: AgendaEvent[], attendance: Record<string, S>): Record<string, S> {
  const out = { ...attendance };
  for (const event of events) {
    if (event.id <= 0 || !event.appointmentId) continue;
    const fromFile = attendance[`app:${event.appointmentId}`];
    const current = attendance[`cal:${event.id}`];
    if (fromFile && (!current || (isClosed(current) && !isClosed(fromFile)))) out[`cal:${event.id}`] = fromFile;
  }
  return out;
}

type AgendaMarks = { confirmed: Record<number, string>; declined: number[]; sent: Record<number, string> };
/** Correo enviado y respuesta del paciente registrados en la copia de la ficha (id negativo), en la tarjeta unida. */
export function marksForAgenda<M extends AgendaMarks>(events: AgendaEvent[], marks: M): M {
  const sent = { ...marks.sent }, declined = [...marks.declined];
  for (const event of events) {
    if (event.id <= 0 || !event.appointmentId) continue;
    const own = -event.appointmentId;
    if (!sent[event.id] && marks.sent[own]) sent[event.id] = marks.sent[own];
    if (marks.declined.includes(own) && !marks.confirmed[event.id] && !declined.includes(event.id)) declined.push(event.id);
  }
  return { ...marks, sent, declined };
}

const localDayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));

/** Unifica citas equivalentes de ficha y Google, dando prioridad a la hora guardada en la ficha. */
export function uniqueAgendaEvents(events: AgendaEvent[], attendance: Record<string, string> = {}): AgendaEvent[] {
  const statusOf = (event: AgendaEvent) => attendance[event.id > 0 ? `cal:${event.id}` : `app:${-event.id}`] ?? "";
  const cancelled = (event: AgendaEvent) => ["cancelada", "reagendada"].includes(statusOf(event));
  const ordered = [...events].sort((a, b) => Number(cancelled(a)) - Number(cancelled(b)) || Number(a.id >= 0) - Number(b.id >= 0) || a.startAt.localeCompare(b.startAt));
  const seen = new Set<string>(), live = new Set<string>();
  return ordered.filter(event => {
    if (event.allDay) return true;
    const title = normalizedAppointmentText(event.title);
    if (!title) return true;
    // Repetida es la misma hora con el mismo título: dos citas el mismo día a distinta hora son dos citas.
    const key = `${minuteOf(event.startAt)}|${title}`, dayTitle = `${localDayOf(event.startAt)}|${title}`;
    // La cancelada o reagendada se oculta si ese día queda una vigente con el mismo título (vienen al final del orden).
    if (seen.has(key) || (cancelled(event) && live.has(dayTitle))) return false;
    seen.add(key);
    if (!cancelled(event)) live.add(dayTitle);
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
