type CalendarItem = { eventId: string; title: string; startAt: string; endAt: string; htmlLink?: string; status?: string };
export type CalendarBatch = { calendarId: string; events: CalendarItem[] };

function canPreview(item: unknown): item is CalendarItem {
  if (!item || typeof item !== "object") return false;
  const { eventId, title, startAt, endAt } = item as Record<string, unknown>;
  return typeof eventId === "string" && Boolean(eventId.trim()) && typeof title === "string" && Boolean(title.trim()) &&
    typeof startAt === "string" && typeof endAt === "string" && Date.parse(startAt) < Date.parse(endAt);
}

/** Comprobar lo que se va a mostrar. El servidor vuelve a validar todo el lote antes de escribir. */
export function calendarPreview(input: unknown): CalendarBatch {
  const { calendarId, events } = (input ?? {}) as Record<string, unknown>;
  if (typeof calendarId !== "string" || !calendarId.trim() || !Array.isArray(events) || !events.length || events.length > 250) {
    throw new Error("El archivo debe incluir el calendario y entre 1 y 250 citas.");
  }
  const ids = new Set<string>();
  const items = events.map((event, i) => {
    if (!canPreview(event) || ids.has(event.eventId.trim())) {
      throw new Error(`Revisa el identificador, el título y las fechas de la cita ${i + 1}.`);
    }
    ids.add(event.eventId.trim());
    return event;
  });
  return { calendarId, events: items };
}
