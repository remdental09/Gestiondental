/** Referencia de una cita de la agenda para Niza, sea de SpeakDent o de Google (con o sin ficha).
 * app:<id> = cita de SpeakDent · cal:<id> = evento de Google ya traído a SpeakDent ·
 * gcal:<calendario>|<evento> = evento de Google leído en vivo que aún no se trae (se trae al cancelar o eliminar).
 */
export type AgendaRef = { kind: "app" | "cal"; id: number } | { kind: "gcal"; calendarKey: string; eventId: string };

export function agendaRefOf(row: { source: string; id: number; googleCalendarKey?: string | null; googleEventKey?: string | null }): string | null {
  if (row.source === "app") return row.id > 0 ? `app:${row.id}` : null;
  if (row.id > 0) return `cal:${row.id}`;
  return row.googleCalendarKey && row.googleEventKey ? `gcal:${encodeURIComponent(row.googleCalendarKey)}|${encodeURIComponent(row.googleEventKey)}` : null;
}

export function parseAgendaRef(value: unknown): AgendaRef | null {
  if (typeof value !== "string" || value.length > 600) return null;
  const numeric = /^(app|cal):(\d{1,15})$/.exec(value);
  if (numeric) { const id = Number(numeric[2]); return Number.isSafeInteger(id) && id > 0 ? { kind: numeric[1] as "app" | "cal", id } : null; }
  const live = /^gcal:([^|]+)\|([^|]+)$/.exec(value);
  if (!live) return null;
  try {
    const calendarKey = decodeURIComponent(live[1]), eventId = decodeURIComponent(live[2]);
    return calendarKey && eventId ? { kind: "gcal", calendarKey, eventId } : null;
  } catch { return null; }
}
