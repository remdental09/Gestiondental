type CalendarItem = {
  eventId: string; title: string; startAt: string; endAt: string;
  htmlLink?: string; status: "confirmed" | "cancelled";
};
export type CalendarBatch = { calendarId: string; events: CalendarItem[] };

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function instant(value: unknown) {
  const raw = text(value);
  if (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(raw)) return;
  // Date.parse acepta el 30 de febrero y lo traslada a marzo. Verificar
  // el día civil antes de convertir el desplazamiento horario a UTC.
  const day = raw.slice(0, 10);
  const civil = new Date(day);
  const date = new Date(raw);
  if (Number.isFinite(civil.getTime()) && civil.toISOString().slice(0, 10) === day &&
      Number.isFinite(date.getTime())) return date;
}

function validLink(link: string) {
  try {
    const url = new URL(link);
    return url.protocol === "https:" && ["www.google.com", "calendar.google.com"].includes(url.hostname);
  } catch { return false; }
}

/** El navegador y la API procesan las mismas claves y fechas. Solo la API
 * determina el propietario y vuelve a validar el lote completo antes de escribir. */
export function calendarPreview(input: unknown): CalendarBatch {
  const raw = (input ?? {}) as Record<string, unknown>;
  const calendarId = text(raw.calendarId), events = raw.events;
  if (!calendarId || calendarId.length > 512 || !Array.isArray(events) || !events.length || events.length > 250) {
    throw new Error("El archivo debe incluir el calendario y entre 1 y 250 citas.");
  }
  const ids = new Set<string>();
  const items = events.map((event, i): CalendarItem => {
    const item = (event ?? {}) as Record<string, unknown>;
    const eventId = text(item.eventId), title = text(item.title);
    const start = instant(item.startAt), end = instant(item.endAt);
    const htmlLink = text(item.htmlLink), status = text(item.status) || "confirmed";
    if (!eventId || eventId.length > 512 || ids.has(eventId) || !title || title.length > 500 ||
      !start || !end || start >= end || (status !== "confirmed" && status !== "cancelled") ||
      (item.status != null && typeof item.status !== "string") ||
      (item.htmlLink != null && typeof item.htmlLink !== "string") ||
      htmlLink.length > 2000 || (htmlLink && !validLink(htmlLink))) {
      throw new Error(`Revisa el identificador, título, fechas, estado y enlace de la cita ${i + 1}.`);
    }
    ids.add(eventId);
    return { eventId, title, startAt: start.toISOString(), endAt: end.toISOString(), status,
      ...(htmlLink ? { htmlLink } : {}) };
  });
  return { calendarId, events: items };
}
