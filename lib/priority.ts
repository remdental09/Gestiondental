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
  readyAt: string | null;
};
export type PriorityState = "avisar" | "programada" | "listo";

/** Lo que se ve y se elige en «Editar cita». */
export type PriorityDraft = { on: boolean; remindDays: number; note: string };

export function priorityDraft(current?: Pick<PriorityItem, "note" | "remindDays">): PriorityDraft {
  return { on: Boolean(current), remindDays: current?.remindDays ?? DEFAULT_REMIND_DAYS, note: current?.note ?? "" };
}

/** Qué guardar al editar una cita. `null` = la prioridad no se toca (no se abrió o quedó igual). */
export function priorityChange(draft: PriorityDraft | null, current?: Pick<PriorityItem, "note" | "remindDays">):
  { method: "PUT"; note: string; remindDays: number } | { method: "DELETE" } | null {
  if (!draft) return null;
  if (!draft.on) return current ? { method: "DELETE" } : null;
  const note = draft.note.trim();
  if (current && current.note === note && current.remindDays === draft.remindDays) return null;
  return { method: "PUT", note, remindDays: draft.remindDays };
}

export function cleanRemindDays(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isInteger(n) && n >= 0 ? Math.min(n, MAX_REMIND_DAYS) : DEFAULT_REMIND_DAYS;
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
