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

// ——— Avisos fuera de la app: notificación de Google Calendar y correo en la mañana ———

/** Google admite avisos de hasta 4 semanas antes. */
export const GOOGLE_MAX_REMINDER_MINUTES = 40_320;

/**
 * Avisos del evento en Google Calendar: N días antes (a la hora de la cita) y 30 minutos antes.
 * `null` = sin estrella o ya preparada: vuelven los avisos habituales del calendario.
 */
export function googleReminders(remindDays: number | null): { useDefault: boolean; overrides: Array<{ method: "popup"; minutes: number }> } {
  if (remindDays === null) return { useDefault: true, overrides: [] };
  const early = Math.min(Math.max(remindDays * 1440, 60), GOOGLE_MAX_REMINDER_MINUTES);
  return { useDefault: false, overrides: [{ method: "popup", minutes: early }, { method: "popup", minutes: 30 }] };
}

/** El correo sale en la mañana: desde las 8:00 y, si algo falló, se reintenta hasta antes de las 12:00 (Chile). */
export function isPriorityMailWindow(now: Date): boolean {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "America/Santiago" }).format(now)) % 24;
  return hour >= 8 && hour < 12;
}

/** Una cita se avisa una vez; si cambia de día o de plazo, se vuelve a avisar. */
export const priorityMailKey = (item: Pick<PriorityItem, "eventId" | "day" | "remindDays">) => `${item.eventId}|${item.day}|${item.remindDays}`;

export const duePriorityMails = (items: PriorityItem[], today: string, sent: ReadonlySet<string>) =>
  items.filter(item => item.day >= today && priorityState(item, today) === "avisar" && !sent.has(priorityMailKey(item)));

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
