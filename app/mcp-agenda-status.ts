import { loadBoxAppointments, setBoxStatus, type BoxAppointment } from "@/app/agenda-box-db";
import { storedEventId } from "@/app/mcp-agenda-cancel";
import { removePriority, savePriority, setPriorityReady } from "@/app/priority-db";
import { setPriorityReminderInGoogle } from "@/app/drive-oauth";
import { cleanRemindDays } from "@/lib/priority";
import { agendaRefOf, parseAgendaRef } from "@/lib/agenda-ref";

/** Estado de una cita por voz (14-dic-2026, Luis: «sigue con todo lo que falta»). Lo mismo que la tarjeta de la Agenda y la estrella:
 * llegó, en box, atendida, no asistió, confirmada a mano o volver a agendada; y marcar, dejar lista o quitar la prioritaria.
 * Sirve para cualquier cita de list_agenda (con ficha, sin ficha o de Google) por su agendaRef. No borra nada, así que no pide «sí».
 */
export const AGENDA_STATUS_WORDS = { llego: "en_espera", en_box: "ingresada", atendida: "atendida", no_asistio: "inasistida", confirmada: "confirmada", agendada: "agendada" } as const;
export type SpokenStatus = keyof typeof AGENDA_STATUS_WORDS;
const LABEL: Record<SpokenStatus, string> = { llego: "llegó (sala de espera)", en_box: "en box", atendida: "atendida", no_asistio: "no asistió", confirmada: "confirmada a mano", agendada: "agendada (sin estado)" };

export const agendaStatusTool = {
  name: "set_appointment_status",
  title: "Estado y estrella de una cita",
  description: "Marca el estado de cualquier cita de list_agenda (con ficha, sin ficha o de Google), como la tarjeta de la Agenda: status llego (sala de espera), en_box, atendida, no_asistio, confirmada (confirmó a mano, por teléfono) o agendada (quita el estado). priority marca la estrella de prioritaria (marcar, con note y remindDays opcionales), la deja lista (listo) o la quita (quitar). Usa agendaRef, día y hora de list_agenda. Para cancelar usa voiceCancelTool. No borra nada: hazlo con su orden, sin pedir otro sí. Relee la agenda y devuelve el estado guardado.",
  inputSchema: { type: "object", properties: {
    agendaRef: { type: "string", description: "agendaRef exacto devuelto por list_agenda" },
    day: { type: "string", description: "Día de la cita AAAA-MM-DD, tal como lo devolvió list_agenda" },
    time: { type: "string", description: "Hora HH:MM de la cita, tal como la devolvió list_agenda" },
    status: { type: "string", enum: Object.keys(AGENDA_STATUS_WORDS), description: "Nuevo estado, si lo pidió" },
    priority: { type: "string", enum: ["marcar", "listo", "quitar"], description: "Estrella de prioritaria, si lo pidió" },
    note: { type: "string", description: "Nota de la prioritaria (qué preparar), si la dictó" },
    remindDays: { type: "integer", minimum: 0, description: "Con cuántos días de anticipación avisar la prioritaria, si lo dijo" },
  }, required: ["agendaRef", "day", "time"], additionalProperties: false },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
};

type Input = Record<string, unknown>;
const isDay = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const isTime = (value: unknown): value is string => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const findRow = (rows: BoxAppointment[], source: "app" | "cal", id: number) => rows.find(row => row.source === source && row.id === id);

export async function setAppointmentStatus(ownerId: string, input: Input) {
  const ref = parseAgendaRef(input.agendaRef);
  if (!ref) return { changed: false, error: "Falta el agendaRef de list_agenda." };
  if (!isDay(input.day) || !isTime(input.time)) return { changed: false, error: "Indica el día (AAAA-MM-DD) y la hora (HH:MM) de la cita, tal como los dio list_agenda." };
  const status = typeof input.status === "string" && input.status in AGENDA_STATUS_WORDS ? input.status as SpokenStatus : null;
  const priority = input.priority === "marcar" || input.priority === "listo" || input.priority === "quitar" ? input.priority : null;
  if (input.status !== undefined && !status) return { changed: false, error: "status debe ser llego, en_box, atendida, no_asistio, confirmada o agendada." };
  if (!status && !priority) return { changed: false, error: "Dime qué marco: un estado (llegó, en box, atendida, no asistió, confirmada) o la estrella de prioritaria." };
  let source: "app" | "cal", id: number;
  if (ref.kind === "gcal") {
    const stored = await storedEventId(ownerId, ref.calendarKey, ref.eventId);
    if (!stored) return { changed: false, error: "No pude traer ese evento de Google a SpeakDent. Vuelve a leer la agenda con list_agenda." };
    source = "cal"; id = stored;
  } else { source = ref.kind; id = ref.id; }
  const day = input.day, time = input.time;
  const row = findRow(await loadBoxAppointments(ownerId, day, day), source, id);
  if (!row || row.start !== time) return { changed: false, error: "No encontré esa cita ese día a esa hora. Vuelve a leer la agenda con list_agenda." };
  if (status && (row.status === "cancelada" || row.status === "reagendada")) return { changed: false, error: "Esa cita está cancelada o reagendada; para volver a darla, agéndala de nuevo." };

  const done: string[] = [];
  if (status) {
    if (!(await setBoxStatus(ownerId, source, id, AGENDA_STATUS_WORDS[status]))) return { changed: false, error: "No se pudo guardar el estado de la cita." };
    done.push(LABEL[status]);
  }
  let calendar: string | null = null;
  if (priority) {
    // La estrella usa el id de la Agenda: negativo para citas de SpeakDent, positivo para eventos de Google.
    const eventId = source === "app" ? -id : id;
    const note = typeof input.note === "string" ? input.note.trim().slice(0, 150) : "";
    const ok = priority === "quitar" ? await removePriority(ownerId, eventId)
      : priority === "listo" ? await setPriorityReady(ownerId, eventId, true)
      : await savePriority(ownerId, eventId, { note, remindDays: input.remindDays });
    if (!ok) return { changed: done.length > 0, error: "No se pudo guardar la estrella de prioritaria.", ...(done.length ? { done } : {}) };
    // El aviso de Google acompaña a la estrella, como en la Agenda; si falla, la estrella queda igual y se informa.
    calendar = await setPriorityReminderInGoogle(ownerId, eventId, priority === "marcar" ? cleanRemindDays(input.remindDays) : null).catch(() => "error" as const);
    done.push(priority === "quitar" ? "sin estrella" : priority === "listo" ? "prioritaria lista" : "prioritaria");
  }
  const after = findRow(await loadBoxAppointments(ownerId, day, day), source, id);
  return { changed: true, agendaRef: after ? agendaRefOf(after) : agendaRefOf(row), title: row.patientName, day, time, done, status: after?.status ?? null, ...(calendar !== null ? { priorityCalendar: calendar } : {}) };
}
