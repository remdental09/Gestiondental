import { chileDay } from "./chile-day.ts";

/**
 * Agenda prioritaria (VIP): una cita marcada con estrella, con lo que hay que asegurar y cuántos días antes avisar.
 * Lógica pura (sin red ni base de datos) para poder probarla. Las fechas son días de Chile AAAA-MM-DD.
 */
export const DEFAULT_REMIND_DAYS = 3;
export const MAX_REMIND_DAYS = 60;
export const REMIND_CHOICES = [1, 3, 7, 14] as const;

export type PriorityItem = {
  /** Id de la cita en la agenda: negativo = cita de la ficha, positivo = evento de Google Calendar. */
  eventId: number;
  /** Todos los ids con que la agenda puede mostrar esta misma cita. */
  eventIds: number[];
  day: string;
  time: string;
  who: string;
  patientId: number | null;
  /** Motivo de la cita. */
  reason: string;
  /** Lo que hay que asegurar, si se escribió aparte del motivo. */
  note: string;
  remindDays: number;
  /** Ritmo del aviso hasta la cita: 0 = una vez; N > 0 = cada N días; N < 0 = cada -N horas. */
  repeatEvery: number;
  readyAt: string | null;
};
export type PriorityState = "avisar" | "programada" | "listo";

/** Lo que se ve y se elige en «Editar cita». */
export type PriorityDraft = { on: boolean; remindDays: number; repeatEvery: number; note: string };

export function priorityDraft(current?: Pick<PriorityItem, "note" | "remindDays" | "repeatEvery">): PriorityDraft {
  return { on: Boolean(current), remindDays: current?.remindDays ?? DEFAULT_REMIND_DAYS, repeatEvery: current?.repeatEvery ?? 0, note: current?.note ?? "" };
}

/** Qué guardar al editar una cita. `null` = la prioridad no se toca (no se abrió o quedó igual). */
export function priorityChange(draft: PriorityDraft | null, current?: Pick<PriorityItem, "note" | "remindDays" | "repeatEvery">):
  { method: "PUT"; note: string; remindDays: number; repeatEvery: number } | { method: "DELETE" } | null {
  if (!draft) return null;
  if (!draft.on) return current ? { method: "DELETE" } : null;
  const note = draft.note.trim();
  if (current && current.note === note && current.remindDays === draft.remindDays && current.repeatEvery === draft.repeatEvery) return null;
  return { method: "PUT", note, remindDays: draft.remindDays, repeatEvery: draft.repeatEvery };
}

export function cleanRemindDays(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isInteger(n) && n >= 0 ? Math.min(n, MAX_REMIND_DAYS) : DEFAULT_REMIND_DAYS;
}

export const REPEAT_CHOICES = [0, 1, 2] as const;
export const MAX_REPEAT_DAYS = 30;
export const MAX_REPEAT_HOURS = 23;
export const cleanRepeatEvery = (value: unknown): number =>
  typeof value === "number" && Number.isInteger(value) && value >= -MAX_REPEAT_HOURS && value <= MAX_REPEAT_DAYS ? value || 0 : 0;

/** Los avisos cada pocas horas no suenan de noche: salen entre estas horas (Chile). */
const AWAKE_FROM = 8, AWAKE_TO = 22;

const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Días en que llega el aviso. `from` es el primer día en que todavía puede salir (el plazo pudo haber empezado). */
export function noticeDays(day: string, remindDays: number, repeatEvery: number, from?: string): string[] {
  let first = addDays(day, -remindDays);
  if (from && first < from) first = from;
  if (first > day) return [];
  if (!repeatEvery) return [first];
  const out: string[] = [];
  for (let next = first; next <= day; next = addDays(next, repeatEvery)) out.push(next);
  return out;
}

/** La frase que explica, bajo las opciones, cuándo se va a avisar. */
export function noticeText(day: string, remindDays: number, repeatEvery: number, from?: string): string {
  if (repeatEvery < 0) {
    const first = noticeDays(day, remindDays, 0, from)[0] ?? day;
    const every = repeatEvery === -1 ? "cada hora" : `cada ${-repeatEvery} horas`;
    return `Te escribiremos ${every}, entre las ${AWAKE_FROM}:00 y las ${AWAKE_TO}:00, desde el ${dayLabel(first)} hasta la hora de la cita. Si la marcas como lista, dejan de llegar.`;
  }
  const days = noticeDays(day, remindDays, repeatEvery, from);
  if (!days.length) return "Ya no alcanza a salir el correo antes de la cita.";
  const labels = days.map(dayLabel);
  if (!repeatEvery) return `Te avisaremos una sola vez: el ${labels[0]}.`;
  const every = repeatEvery === 1 ? "cada día" : `cada ${repeatEvery} días`;
  const list = labels.length === 1 ? `el ${labels[0]}`
    : labels.length <= 5 ? `el ${labels.slice(0, -1).join(", ")} y ${labels.at(-1)}`
    : `desde el ${labels[0]} hasta el ${labels.at(-1)} (${labels.length} avisos)`;
  return `Te avisaremos ${every}: ${list}. Si la marcas como lista, dejan de llegar.`;
}

export function daysUntil(today: string, day: string): number {
  return Math.round((Date.parse(`${day}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
}

/** «avisar» desde N días antes hasta el mismo día, mientras no se marque como listo. */
export function priorityState(item: Pick<PriorityItem, "day" | "remindDays" | "readyAt">, today: string): PriorityState {
  if (item.readyAt) return "listo";
  return daysUntil(today, item.day) <= item.remindDays ? "avisar" : "programada";
}

export function countdownLabel(days: number): string {
  return days <= 0 ? "hoy" : days === 1 ? "mañana" : `en ${days} días`;
}

export function dayLabel(day: string): string {
  return new Intl.DateTimeFormat("es-CL", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
    .format(new Date(`${day}T12:00:00Z`)).replace(/[.,]/g, "");
}

export const priorityText = (item: Pick<PriorityItem, "note" | "reason">) => item.note || item.reason;

// ——— Avisos fuera de la app: notificación de Google Calendar y correo en la mañana ———

/** Google admite avisos de hasta 4 semanas antes. */
export const GOOGLE_MAX_REMINDER_MINUTES = 40_320;

/** Google admite 5 avisos por evento: 4 de días antes y el de 30 minutos. */
const GOOGLE_MAX_DAY_REMINDERS = 4;

/**
 * Avisos del evento en Google Calendar: N días antes (a la hora de la cita), sus repeticiones y 30 minutos antes.
 * `null` = sin estrella o ya preparada: vuelven los avisos habituales del calendario.
 */
export function googleReminders(remindDays: number | null, repeatEvery = 0): { useDefault: boolean; overrides: Array<{ method: "popup"; minutes: number }> } {
  if (remindDays === null) return { useDefault: true, overrides: [] };
  const clamp = (value: number) => Math.min(Math.max(value, 60), GOOGLE_MAX_REMINDER_MINUTES);
  let all = [remindDays * 1440];
  if (repeatEvery > 0) for (let next = remindDays - repeatEvery; next >= 1; next -= repeatEvery) all.push(next * 1440);
  // Por horas: el del primer día y las últimas repeticiones antes de la cita.
  if (repeatEvery < 0) all = [...(remindDays ? all : []), ...[3, 2, 1].map(times => times * -repeatEvery * 60)];
  const wanted = [...new Set(all.map(clamp))].sort((a, b) => b - a);
  // Si no caben todos, quedan el primero y los más cercanos a la cita.
  const kept = wanted.length > GOOGLE_MAX_DAY_REMINDERS ? [wanted[0], ...wanted.slice(1 - GOOGLE_MAX_DAY_REMINDERS)] : wanted;
  return { useDefault: false, overrides: [...kept, 30].map(value => ({ method: "popup" as const, minutes: value })) };
}

const chileClock = (now: Date) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" }).format(now);

/** El correo sale en la mañana: desde las 8:00 y, si algo falló, se reintenta hasta antes de las 12:00 (Chile). */
export function isPriorityMailWindow(now: Date): boolean {
  const hour = Number(chileClock(now).slice(0, 2));
  return hour >= AWAKE_FROM && hour < 12;
}

/** Horas en que puede salir algún aviso (los repetidos por horas siguen toda la tarde). */
export function isPriorityAwake(now: Date): boolean {
  const hour = Number(chileClock(now).slice(0, 2));
  return hour >= AWAKE_FROM && hour < AWAKE_TO;
}

/** Lo enviado se anota por cita, día y plazo: si cambia de día o de plazo, se vuelve a avisar. */
export const priorityMailKey = (item: Pick<PriorityItem, "eventId" | "day" | "remindDays">) => `${item.eventId}|${item.day}|${item.remindDays}`;

/** `sent` = cuándo salió el último correo de cada cita; con repetición se vuelve a enviar pasado ese tiempo. */
export const duePriorityMails = (items: PriorityItem[], today: string, sent: ReadonlyMap<string, string>, now: Date) =>
  items.filter(item => {
    if (item.day < today || priorityState(item, today) !== "avisar") return false;
    const last = sent.get(priorityMailKey(item));
    if (item.repeatEvery < 0) {
      if (!isPriorityAwake(now) || (item.day === today && chileClock(now) >= item.time)) return false;
      // El envío corre una vez por hora: se tolera que se adelante unos minutos.
      return !last || now.getTime() - Date.parse(last) >= (-item.repeatEvery * 60 - 15) * 60_000;
    }
    if (!isPriorityMailWindow(now)) return false;
    return !last || (item.repeatEvery > 0 && daysUntil(chileDay(last), today) >= item.repeatEvery);
  });

const html = (value: string) => value.replace(/[&<>"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]!);

export function priorityMail(items: PriorityItem[], today: string, clinicName?: string): { subject: string; text: string; html: string } {
  const subject = items.length === 1 ? `★ Cita prioritaria ${countdownLabel(daysUntil(today, items[0].day))}` : `★ ${items.length} citas prioritarias por preparar`;
  const rows = items.map(item => ({ when: `${dayLabel(item.day)} ${item.time} (${countdownLabel(daysUntil(today, item.day))})`, who: item.who, what: priorityText(item) }));
  const closing = "Cuando esté todo preparado, márcala como «Listo» en SpeakDent.";
  return {
    subject,
    text: [clinicName, ...rows.map(row => `• ${row.when}\n  ${row.who}${row.what ? `\n  ${row.what}` : ""}`), closing].filter(Boolean).join("\n\n"),
    html: `<div style="font-family:Arial,sans-serif;color:#37353e;max-width:520px">${clinicName ? `<p>${html(clinicName)}</p>` : ""}${rows.map(row => `<div style="border:1px solid #f0dfae;background:#fffaec;border-radius:14px;padding:12px 16px;margin:0 0 10px"><b>${html(row.when)}</b><br>${html(row.who)}${row.what ? `<br><span style="color:#594775">${html(row.what)}</span>` : ""}</div>`).join("")}<p style="color:#6e6b7b;font-size:13px">${html(closing)}</p></div>`,
  };
}
