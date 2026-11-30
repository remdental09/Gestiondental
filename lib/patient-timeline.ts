/**
 * Línea de tiempo única de la ficha: citas, evoluciones, documentos, presupuestos, pagos, controles, exámenes
 * periodontales e imágenes, ordenados por día de Chile. Solo ordena y rotula lo ya guardado: no interpreta ni
 * completa datos; lo que no se registró se muestra como «sin registrar».
 */
import { chileLocalToIso } from "./appointment-events.ts";
import { chileDay } from "./chile-day.ts";
import { budgetTotals, type BudgetItem } from "./budget-plans.ts";
import { ATTENDANCE_LABEL, type AttendanceStatus } from "./dashboard.ts";
import { evolutionHeadline } from "./evolution-headline.ts";
import { PAYMENT_METHOD_LABEL } from "./dictation/spoken.ts";

export type TimelineKind = "cita" | "evolucion" | "documento" | "presupuesto" | "pago" | "control" | "examen" | "imagen";
export const TIMELINE_KIND_LABEL: Record<TimelineKind, string> = {
  cita: "Citas", evolucion: "Evoluciones", documento: "Documentos", presupuesto: "Presupuestos",
  pago: "Pagos", control: "Controles", examen: "Periodontogramas", imagen: "Imágenes",
};
export const TIMELINE_KIND_SINGULAR: Record<TimelineKind, string> = {
  cita: "Cita", evolucion: "Evolución", documento: "Documento", presupuesto: "Presupuesto",
  pago: "Pago", control: "Control", examen: "Periodontograma", imagen: "Imagen",
};
export const TIMELINE_KINDS = Object.keys(TIMELINE_KIND_LABEL) as TimelineKind[];

export type TimelineTone = "neutral" | "good" | "warn" | "bad";
export type TimelineEntry = {
  key: string;
  kind: TimelineKind;
  /** AAAA-MM-DD en Chile; vacío si el registro no consigna fecha. */
  day: string;
  /** HH:MM en Chile; vacío si no hay hora real. */
  time: string;
  title: string;
  badges: { text: string; tone: TimelineTone }[];
  lines: string[];
  /** Texto largo que se muestra al abrir la tarjeta. */
  body?: string;
  annulled: boolean;
  /** Aún no ocurre: se muestra aparte, en «Por venir». */
  upcoming: boolean;
  /** Fecha ISO de la cita, para saltar a su semana en la agenda. */
  startAt?: string;
};

export type TimelineEvent = { id: number; title: string; startAt: string; status: string };
export type TimelineNote = {
  id: number; title: string; body: string; clinicalDate?: string; recordedAt?: string; status?: string;
  annulledAt?: string | null; annulReason?: string | null; authorName?: string; mine?: boolean;
  diagnoses?: { title: string; tooth: number | null }[];
};
export type TimelineDocument = { id: number; title: string; status: string; createdAt: string; issuedAt?: string; revokedAt?: string; revokedReason?: string; createdByName?: string };
export type TimelineBudget = { id: number; title: string; status: string; createdOn?: string; items: BudgetItem[]; isAlternative?: boolean };
export type TimelinePayment = { id: number; budgetId: number | null; amount: number; method: string; concept: string; paidOn: string };
export type TimelineControl = { id: number; dueOn: string; reason: string; note: string; status: string; appointmentId: number | null };
export type TimelineAppointment = { id: number; day: string; time: string; reason: string };
export type TimelineImage = { id: number; kind: string; name: string; addedOn?: string };

export type TimelineInput = {
  /** false = quien mira no accede a lo clínico (Recepción). */
  clinical: boolean;
  patientName: string;
  /** Citas de la agenda ya reconocidas como de este paciente (Calendar y ficha). */
  events: TimelineEvent[];
  appointments: TimelineAppointment[];
  attendance: Record<string, AttendanceStatus>;
  marks: { confirmed: Record<number, string>; declined: number[]; sent: Record<number, string> };
  notes: TimelineNote[];
  documents: TimelineDocument[];
  budgets: TimelineBudget[];
  payments: TimelinePayment[];
  controls: TimelineControl[];
  examDates: { id: number; recordedAt: string }[];
  images: TimelineImage[];
  now: Date;
};

const money = (value: number) => new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 }).format(value);
const isDay = (value: string | undefined | null): value is string => !!value && /^\d{4}-\d{2}-\d{2}$/.test(value);
const validDate = (iso: string | undefined | null) => !!iso && !Number.isNaN(new Date(iso).getTime());
const dayOfIso = (iso: string | undefined | null) => (validDate(iso) ? chileDay(iso as string) : "");
const timeOfIso = (iso: string | undefined | null) =>
  validDate(iso) ? new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" }).format(new Date(iso as string)) : "";
const shortDay = (day: string) => day.split("-").reverse().join("-");
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const BAD_STATUS: AttendanceStatus[] = ["inasistida", "cancelada"];
const GOOD_STATUS: AttendanceStatus[] = ["atendida", "confirmada", "confirmada_email", "confirmada_whatsapp"];

/** Una visita por hora de inicio: la cita de la ficha y su copia en Google Calendar son la misma. */
function appointmentEntries(input: TimelineInput, linkedControls: Map<string, TimelineControl[]>): TimelineEntry[] {
  const slots = new Map<string, TimelineEvent[]>();
  for (const event of input.events) {
    if (!validDate(event.startAt)) continue;
    const slot = event.startAt.slice(0, 16);
    slots.set(slot, [...(slots.get(slot) ?? []), event]);
  }
  return [...slots.entries()].map(([slot, events]) => {
    // La de Calendar (id positivo) primero: tiene las marcas de correo.
    const ordered = [...events].sort((a, b) => b.id - a.id);
    const main = ordered[0];
    const marked = ordered.map(event => input.attendance[event.id > 0 ? `cal:${event.id}` : `app:${-event.id}`]).find(Boolean);
    const upcoming = new Date(main.startAt).getTime() > input.now.getTime();
    const declined = ordered.some(event => input.marks.declined.includes(event.id));
    const confirmedAt = ordered.map(event => input.marks.confirmed[event.id]).find(Boolean);
    const sentAt = ordered.map(event => input.marks.sent[event.id]).find(Boolean);
    const badges: TimelineEntry["badges"] = [];
    if (marked) badges.push({ text: ATTENDANCE_LABEL[marked], tone: BAD_STATUS.includes(marked) ? "bad" : GOOD_STATUS.includes(marked) ? "good" : "neutral" });
    else badges.push(upcoming ? { text: ATTENDANCE_LABEL.agendada, tone: "neutral" } : { text: "Asistencia sin registrar", tone: "warn" });
    if (declined) badges.push({ text: "Avisó que no asistirá", tone: "bad" });
    else if (confirmedAt && marked !== "confirmada" && marked !== "confirmada_email") badges.push({ text: "Confirmó", tone: "good" });
    const lines: string[] = [];
    if (sentAt && validDate(sentAt)) lines.push(`Correo de confirmación enviado el ${shortDay(dayOfIso(sentAt))} a las ${timeOfIso(sentAt)}`);
    // El título de las citas de la ficha repite el nombre del paciente: sobra dentro de su propia historia.
    const prefix = `${input.patientName} · `;
    const own = main.title.startsWith(prefix) ? main.title.slice(prefix.length) : main.title === input.patientName ? "" : main.title;
    for (const control of linkedControls.get(slot) ?? []) {
      badges.push({ text: "Control", tone: "neutral" });
      // Si el motivo ya es el título de la cita, no se repite.
      const detail = [control.reason === own.trim() ? "" : control.reason, control.note].filter(Boolean).join(" · ");
      if (detail) lines.push(`Control: ${detail}`);
    }
    return {
      key: `cita:${main.id}:${slot}`, kind: "cita" as const, day: dayOfIso(main.startAt), time: timeOfIso(main.startAt),
      title: own.trim() || "Cita", badges, lines, annulled: marked === "cancelada", upcoming: upcoming && marked !== "cancelada", startAt: main.startAt,
    };
  });
}

export function buildPatientTimeline(input: TimelineInput): TimelineEntry[] {
  const today = chileDay(input.now.toISOString());
  const entries: TimelineEntry[] = [];

  // Un control que ya está en la agenda se muestra dentro de su cita, no como un registro repetido.
  const slotsShown = new Set(input.events.map(event => event.startAt.slice(0, 16)));
  const linkedControls = new Map<string, TimelineControl[]>();
  const looseControls: TimelineControl[] = [];
  for (const control of input.controls) {
    const appointment = control.appointmentId ? input.appointments.find(item => item.id === control.appointmentId) : undefined;
    const slot = appointment ? chileLocalToIso(appointment.day, appointment.time)?.slice(0, 16) : undefined;
    if (slot && slotsShown.has(slot) && control.status !== "descartado") linkedControls.set(slot, [...(linkedControls.get(slot) ?? []), control]);
    else looseControls.push(control);
  }
  entries.push(...appointmentEntries(input, linkedControls));

  const controlLabel: Record<string, string> = { pendiente: "Pendiente", contactado: "Contactado", agendado: "Agendado", realizado: "Realizado", descartado: "Descartado" };
  for (const control of looseControls) {
    const open = control.status !== "realizado" && control.status !== "descartado";
    const overdue = open && isDay(control.dueOn) && control.dueOn < today;
    entries.push({
      key: `control:${control.id}`, kind: "control", day: isDay(control.dueOn) ? control.dueOn : "", time: "", title: `Control: ${control.reason}`,
      badges: [{ text: controlLabel[control.status] ?? capitalize(control.status), tone: control.status === "realizado" ? "good" : "neutral" }, ...(overdue ? [{ text: "Fecha pasada", tone: "warn" as const }] : [])],
      lines: control.note ? [control.note] : [], annulled: control.status === "descartado", upcoming: open && isDay(control.dueOn) && control.dueOn >= today,
    });
  }

  if (input.clinical) {
    for (const note of input.notes) {
      const day = isDay(note.clinicalDate) ? note.clinicalDate : "";
      // La hora solo vale si se registró el mismo día de la atención (las importadas traen un mediodía de relleno).
      const timed = !!note.recordedAt && !note.recordedAt.endsWith("T12:00:00.000Z") && dayOfIso(note.recordedAt) === day;
      const annulled = note.status === "anulada";
      entries.push({
        key: `evolucion:${note.id}`, kind: "evolucion", day, time: timed ? timeOfIso(note.recordedAt) : "", title: evolutionHeadline(note),
        badges: annulled ? [{ text: "Anulada", tone: "bad" }] : [],
        lines: [
          ...(note.mine === false ? [`Escrita por ${note.authorName || "otro profesional"}`] : []),
          ...(annulled && note.annulReason ? [`Motivo de la anulación: ${note.annulReason}`] : []),
        ],
        body: note.body, annulled, upcoming: false,
      });
    }
    for (const document of input.documents) {
      const annulled = document.status === "anulado" || document.status === "reemplazado";
      const when = document.issuedAt || document.createdAt;
      const label = document.status === "borrador" ? "Borrador" : document.status === "emitido" ? "Emitido" : capitalize(document.status);
      entries.push({
        key: `documento:${document.id}`, kind: "documento", day: dayOfIso(when), time: timeOfIso(when), title: document.title,
        badges: [{ text: label, tone: annulled ? "bad" : document.status === "borrador" ? "warn" : "good" }],
        lines: [
          ...(document.createdByName ? [`Por ${document.createdByName}`] : []),
          ...(annulled && document.revokedAt ? [`Anulado el ${shortDay(dayOfIso(document.revokedAt))}${document.revokedReason ? ` · ${document.revokedReason}` : ""}`] : []),
        ],
        annulled, upcoming: false,
      });
    }
    for (const exam of input.examDates) {
      const timed = !exam.recordedAt.endsWith("T12:00:00.000Z");
      entries.push({ key: `examen:${exam.id}`, kind: "examen", day: dayOfIso(exam.recordedAt), time: timed ? timeOfIso(exam.recordedAt) : "", title: "Periodontograma registrado", badges: [], lines: [], annulled: false, upcoming: false });
    }
    // Las imágenes de un mismo día y tipo van en una sola tarjeta.
    const groups = new Map<string, TimelineImage[]>();
    for (const image of input.images) {
      const key = `${isDay(image.addedOn) ? image.addedOn : ""}|${image.kind}`;
      groups.set(key, [...(groups.get(key) ?? []), image]);
    }
    for (const [key, images] of groups) {
      const [day, kind] = key.split("|");
      entries.push({
        key: `imagen:${key}`, kind: "imagen", day, time: "", title: images.length === 1 ? kind : `${images.length} imágenes · ${kind}`,
        badges: [], lines: images.slice(0, 4).map(image => image.name), annulled: false, upcoming: false,
      });
    }
  }

  for (const budget of input.budgets) {
    entries.push({
      key: `presupuesto:${budget.id}`, kind: "presupuesto", day: isDay(budget.createdOn) ? budget.createdOn : "", time: "", title: budget.title,
      badges: [{ text: budget.status, tone: /anul|rechaz/i.test(budget.status) ? "bad" : "neutral" }, ...(budget.isAlternative ? [{ text: "Alternativa", tone: "neutral" as const }] : [])],
      lines: [`${budget.items.length} ${budget.items.length === 1 ? "prestación" : "prestaciones"} · total ${money(budgetTotals(budget.items).total)}`],
      annulled: /anul/i.test(budget.status), upcoming: false,
    });
  }
  for (const payment of input.payments) {
    const plan = payment.budgetId ? input.budgets.find(budget => budget.id === payment.budgetId)?.title : "";
    entries.push({
      key: `pago:${payment.id}`, kind: "pago", day: isDay(payment.paidOn) ? payment.paidOn : "", time: "", title: `Pago de ${money(payment.amount)}`,
      badges: payment.method ? [{ text: PAYMENT_METHOD_LABEL[payment.method as keyof typeof PAYMENT_METHOD_LABEL] ?? payment.method, tone: "neutral" }] : [],
      lines: [payment.concept, plan ? `Plan: ${plan}` : ""].filter(Boolean), annulled: false, upcoming: false,
    });
  }
  return entries;
}

export type TimelineFilter = { kind: TimelineKind | "todo"; month: string; showAnnulled: boolean };
export type TimelineDay = { day: string; entries: TimelineEntry[] };

// Dentro de un día, lo que tiene hora va en orden de hora; lo sin hora, después.
const byMoment = (a: TimelineEntry, b: TimelineEntry) => (a.time || "99:99").localeCompare(b.time || "99:99") || a.key.localeCompare(b.key);

function groupByDay(entries: TimelineEntry[], newestFirst: boolean): TimelineDay[] {
  const days = new Map<string, TimelineEntry[]>();
  for (const entry of entries) days.set(entry.day, [...(days.get(entry.day) ?? []), entry]);
  return [...days.entries()]
    // Los registros sin fecha quedan siempre al final.
    .sort(([a], [b]) => (!a ? 1 : !b ? -1 : newestFirst ? b.localeCompare(a) : a.localeCompare(b)))
    .map(([day, list]) => ({ day, entries: list.sort(byMoment) }));
}

/** Lo que se ve con los filtros puestos: primero lo que viene (de lo más próximo a lo lejano) y luego el pasado. */
export function filterTimeline(entries: readonly TimelineEntry[], filter: TimelineFilter) {
  const base = entries.filter(entry => (filter.showAnnulled || !entry.annulled) && (!filter.month || entry.day.startsWith(filter.month)));
  const counts = Object.fromEntries(TIMELINE_KINDS.map(kind => [kind, base.filter(entry => entry.kind === kind).length])) as Record<TimelineKind, number>;
  const visible = filter.kind === "todo" ? base : base.filter(entry => entry.kind === filter.kind);
  return {
    counts,
    total: base.length,
    shown: visible.length,
    annulled: entries.filter(entry => entry.annulled).length,
    months: [...new Set(entries.filter(entry => entry.day && (filter.showAnnulled || !entry.annulled)).map(entry => entry.day.slice(0, 7)))].sort().reverse(),
    upcoming: groupByDay(visible.filter(entry => entry.upcoming), false),
    past: groupByDay(visible.filter(entry => !entry.upcoming), true),
  };
}
