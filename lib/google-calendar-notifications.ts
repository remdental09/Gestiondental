type CalendarNotification = { type: string; method: string };
type CalendarEntry = {
  id?: string;
  etag?: string;
  notificationSettings?: { notifications?: CalendarNotification[] };
};

const base = "https://www.googleapis.com/calendar/v3/users/me/calendarList/";
const fields = "?fields=id,etag,notificationSettings";
const creationEmail = (notice: CalendarNotification) => notice.type === "eventCreation" && notice.method === "email";

/** Cambia solo el aviso de creación del calendario principal de la cuenta autorizada. */
export async function disableCalendarCreationEmail(accessToken: string, fetcher: typeof fetch = fetch): Promise<"disabled" | "already-off"> {
  const authorization = "Bearer " + accessToken;
  const read = async (id: string): Promise<CalendarEntry> => {
    const response = await fetcher(base + encodeURIComponent(id) + fields, { headers: { Authorization: authorization }, cache: "no-store" });
    if (!response.ok) throw new Error("No se pudo leer la configuración del calendario.");
    const entry = await response.json() as CalendarEntry;
    if (!entry.id) throw new Error("Google no identificó el calendario.");
    return entry;
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const entry = await read("primary");
    const notices = entry.notificationSettings?.notifications ?? [];
    if (!Array.isArray(notices)) throw new Error("Configuración de avisos inválida.");
    if (!notices.some(creationEmail)) return "already-off";
    if (!entry.etag) throw new Error("Google no entregó la versión de los ajustes.");
    const response = await fetcher(base + encodeURIComponent(entry.id!) + fields, {
      method: "PATCH",
      headers: { Authorization: authorization, "Content-Type": "application/json", "If-Match": entry.etag },
      body: JSON.stringify({ notificationSettings: { notifications: notices.filter(notice => !creationEmail(notice)) } }),
    });
    if (response.status === 412 && attempt === 0) continue;
    if (!response.ok) throw new Error("Google no aceptó el cambio de avisos.");
    const verified = await read(entry.id!);
    const remaining = verified.notificationSettings?.notifications ?? [];
    if (!Array.isArray(remaining) || remaining.some(creationEmail)) throw new Error("Google no confirmó el cambio de avisos.");
    return "disabled";
  }
  throw new Error("La configuración del calendario cambió durante la operación.");
}
