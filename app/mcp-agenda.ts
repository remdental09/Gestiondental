import { loadBoxAppointments } from "@/app/agenda-box-db";
import { normalizePatientName } from "@/app/patient-identity";

// Lectura de la agenda completa para la voz y el conector: citas de la app Y eventos de Google Calendar, en un rango de
// días. `list_app_appointments` solo ve un día y solo las citas nativas, por lo que negaba citas que sí están en la agenda.
const MAX_DAYS = 62;
// Mantener cada respuesta bajo el límite de transporte de /api/live/action (6000 caracteres).
const MAX_ROWS = 10;
const isDay = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + "T00:00:00Z"));
const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const todayInChile = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

export const agendaReadTool = {
  name: "list_agenda",
  title: "Recorrer la agenda",
  description: "Lista citas de SpeakDent y eventos importados de Google Calendar en un rango de hasta 62 días (hora de Chile). Sin fechas muestra los próximos 7 días. Filtra por patientId (citas vinculadas) o query (nombre o motivo, incluidos eventos de Google sin ficha vinculada). Con ambos filtros incluye coincidencias de cualquiera de ellos. Sigue nextOffset si truncated es true para leer toda la agenda del rango. Solo citas source «app» se pueden mover o cancelar por voz.",
  inputSchema: { type: "object", properties: {
    from: { type: "string", description: "Desde AAAA-MM-DD; por defecto hoy" },
    to: { type: "string", description: "Hasta AAAA-MM-DD (máximo 62 días desde from); por defecto from + 6 días" },
    patientId: { type: "integer", description: "Solo las citas de esa ficha" },
    query: { type: "string", description: "Texto del nombre del paciente o del motivo" },
    offset: { type: "integer", minimum: 0, description: "Continúa en nextOffset si la respuesta está truncada" },
    includeCancelled: { type: "boolean", description: "Incluir canceladas y reagendadas (por defecto no)" },
  }, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
};

export async function listAgenda(ownerId: string, input: Record<string, unknown>) {
  const from = input.from === undefined ? todayInChile() : input.from;
  if (!isDay(from)) return { error: "Usa la fecha desde en formato AAAA-MM-DD." };
  const defaultTo = toDay(Date.parse(from + "T00:00:00Z") + 6 * 86400000);
  const to = input.to === undefined ? defaultTo : input.to;
  if (!isDay(to) || to < from) return { error: "Usa la fecha hasta en formato AAAA-MM-DD, igual o posterior a la fecha desde." };
  const span = Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000) + 1;
  if (span > MAX_DAYS) return { error: `El rango máximo es de ${MAX_DAYS} días; pide tramos más cortos.` };
  const patientId = input.patientId === undefined ? null : Number(input.patientId);
  if (patientId !== null && (!Number.isSafeInteger(patientId) || patientId <= 0)) return { error: "Ficha inválida." };
  const offset = input.offset === undefined ? 0 : input.offset;
  if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0) return { error: "Continuación de agenda inválida." };
  const query = typeof input.query === "string" ? normalizePatientName(input.query.slice(0, 80)) : "";
  const parts = query.split(/\s+/).filter(Boolean);
  const released = new Set(["cancelada", "reagendada"]);
  const rows = (await loadBoxAppointments(ownerId, from, to))
    .filter(row => (input.includeCancelled === true || !released.has(row.status))
      && (patientId === null && !parts.length || patientId !== null && row.patientId === patientId || parts.length > 0 && parts.every(part => normalizePatientName(row.patientName + " " + row.reason).includes(part))))
    .sort((a, b) => a.day.localeCompare(b.day) || a.start.localeCompare(b.start));
  const page = rows.slice(offset, offset + MAX_ROWS);
  return {
    from, to, count: rows.length, offset, truncated: offset + MAX_ROWS < rows.length, nextOffset: offset + MAX_ROWS < rows.length ? offset + MAX_ROWS : null,
    appointments: page.map(row => ({
      source: row.source === "app" ? "app" : "google",
      appointmentId: row.source === "app" ? row.id : null,
      patientId: row.patientId, patientName: row.patientName.slice(0, 120), day: row.day, time: row.start, minutes: row.minutes,
      reason: row.reason.slice(0, 180), status: row.status, box: row.boxId, professional: row.professional.slice(0, 100) || null,
      movableOrCancellableByVoice: row.source === "app" && row.patientId !== null,
    })),
    note: offset + MAX_ROWS < rows.length ? "Hay más citas: continúa con nextOffset." : rows.length ? undefined : "Ninguna cita en ese rango con esos filtros. Antes de decir que no existe, prueba un rango más amplio, otro nombre o solo el apellido.",
  };
}
