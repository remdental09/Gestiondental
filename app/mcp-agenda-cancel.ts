import { isAppointmentMinutes } from "@/lib/agenda-box";
import { loadBoxAppointments, setBoxStatus, updateBoxAppointment, type BoxAppointment } from "@/app/agenda-box-db";
import { db as calendarDatabase } from "@/app/box-db";
import { cancelLinkedAppointmentInGoogle, deleteAgendaEvent, importGoogleEvent, updateAgendaEvent } from "@/app/drive-oauth";
import { dayLoad } from "@/lib/day-load";
import { isFutureChileAppointment } from "@/lib/appointment-booking";
import { agendaRefOf, parseAgendaRef } from "@/lib/agenda-ref";
import type { Retain } from "@/app/after-response";

/** Cancelar o eliminar por voz una cita que no es de una ficha (14-dic-2026, pedido de Luis):
 * eventos de Google (vinculados o no a una ficha) y citas de SpeakDent de pacientes que aún no se ingresan.
 * Antes Niza respondía «no es una cita nativa de SpeakDent» y no podía hacer nada con ellas.
 * Hace lo mismo que la Agenda en pantalla: «cancelar» deja la cita como cancelada (con historial; en una cita de
 * SpeakDent también borra su evento enlazado de Google) y «eliminar» la borra de la agenda y de Google.
 * Pide el «sí» (confirmed) y comprueba día y hora contra la agenda antes de tocar nada; después relee.
 */
export const agendaCancelTool = {
  name: "cancel_agenda_event",
  title: "Cancelar o eliminar cita de la agenda (Google o sin ficha)",
  description: "Cancela o elimina una cita de la agenda que no se maneja con cancel_app_appointment: eventos de Google Calendar y citas de pacientes que aún no tienen ficha. Usa el agendaRef, el día y la hora que devolvió list_agenda (voiceCancelTool=cancel_agenda_event). action «cancelar» la deja como cancelada en SpeakDent (si es un evento de Google, el evento sigue en Google); «eliminar» la borra de la agenda y de Google Calendar. Si no dice cuál, usa «cancelar». Solo tras el «sí» del profesional. Relee la agenda después.",
  inputSchema: { type: "object", properties: {
    agendaRef: { type: "string", description: "agendaRef exacto devuelto por list_agenda" },
    day: { type: "string", description: "Día de la cita AAAA-MM-DD, tal como lo devolvió list_agenda" },
    time: { type: "string", description: "Hora HH:MM de la cita, tal como la devolvió list_agenda" },
    title: { type: "string", description: "Nombre o título de la cita tal como lo devolvió list_agenda (patientName)" },
    action: { type: "string", enum: ["cancelar", "eliminar"], description: "cancelar (queda como cancelada) o eliminar (se borra también de Google)" },
    confirmed: { type: "boolean", description: "true solo tras el «sí» del profesional" },
  }, required: ["agendaRef", "day", "time", "action", "confirmed"], additionalProperties: false },
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
};

type Input = Record<string, unknown>;
const released = (status: string) => status === "cancelada" || status === "reagendada";
const isDay = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const isTime = (value: unknown): value is string => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

/** Un evento de Google leído en vivo que aún no está en SpeakDent: se trae (solo ese evento) para poder cancelarlo o borrarlo. */
export async function storedEventId(ownerId: string, calendarKey: string, eventId: string): Promise<number | null> {
  const database = calendarDatabase();
  if (!database) return null;
  const find = () => database.prepare("SELECT id FROM calendar_events WHERE owner_id = ? AND calendar_id = ? AND google_event_id = ?").bind(ownerId, calendarKey, eventId).first<{ id: number }>().catch(() => null);
  const found = await find();
  if (found) return found.id;
  // Se trae solo ese evento: no depende de la ventana de dos semanas de la sincronización.
  return await importGoogleEvent(ownerId, calendarKey, eventId).catch(() => null);
}

const findRow = (rows: BoxAppointment[], source: "app" | "cal", id: number) => rows.find(row => row.source === source && row.id === id);

export async function cancelAgendaEvent(ownerId: string, input: Input, retain?: Retain) {
  const ref = parseAgendaRef(input.agendaRef);
  const action = input.action === "eliminar" ? "eliminar" : input.action === "cancelar" ? "cancelar" : null;
  if (!ref || !action) return { changed: false, error: "Falta el agendaRef de list_agenda o la acción (cancelar o eliminar)." };
  if (!isDay(input.day) || !isTime(input.time)) return { changed: false, error: "Indica el día (AAAA-MM-DD) y la hora (HH:MM) de la cita, tal como los dio list_agenda." };
  const day = input.day, time = input.time;
  if (!calendarDatabase()) return { changed: false, error: "La agenda no está disponible." };

  let source: "app" | "cal", id: number;
  if (ref.kind === "gcal") {
    const stored = await storedEventId(ownerId, ref.calendarKey, ref.eventId);
    if (!stored) return { changed: false, error: "No pude traer ese evento de Google a SpeakDent. Pide abrir la Agenda y vuelve a intentarlo." };
    source = "cal"; id = stored;
  } else { source = ref.kind; id = ref.id; }

  const row = findRow(await loadBoxAppointments(ownerId, day, day), source, id);
  if (!row || row.start !== time) return { changed: false, error: "No encontré esa cita ese día a esa hora. Vuelve a leer la agenda con list_agenda." };
  if (row.source === "app" && row.patientId !== null && action === "cancelar") return { changed: false, error: "Es una cita con ficha: cancélala con cancel_app_appointment." };
  if (action === "cancelar" && released(row.status)) return { changed: false, error: "Esa cita ya está cancelada o reagendada." };
  const agendaRef = agendaRefOf(row);
  // Cita de SpeakDent sin ficha: el nombre de la persona va en el motivo.
  const title = row.source === "app" && row.patientId === null ? row.reason || "cita sin ficha" : row.patientName;
  const summary = { agendaRef, title, day: row.day, time: row.start, google: row.source === "cal" || row.google, status: row.status };
  if (input.confirmed !== true) return { changed: false, needsConfirmation: true, action, appointment: summary };

  if (action === "cancelar") {
    const ok = await setBoxStatus(ownerId, row.source, row.id, "cancelada");
    if (!ok) return { changed: false, error: "No se pudo cancelar la cita." };
    const googleSync = row.source === "app" ? await cancelLinkedAppointmentInGoogle(ownerId, row.id, ...(retain ? [retain] : [])).catch(() => "error" as const) : "sin-cambios";
    const after = findRow(await loadBoxAppointments(ownerId, day, day), row.source, row.id);
    const done = after?.status === "cancelada";
    return { changed: done, cancelled: done, action, agendaRef, title, day, time, status: after?.status ?? null, googleSync,
      ...(row.source === "cal" ? { note: "Quedó cancelada en SpeakDent; el evento sigue en Google Calendar. Si lo quiere fuera de Google, ofrece eliminarla." } : {}) };
  }

  // Eliminar: igual que «Eliminar» en la Agenda; si la cita de SpeakDent tiene evento en Google, se borra allá también.
  const target = row.source === "cal" ? row.id : row.calendarEventId ? row.calendarEventId : -row.id;
  const result = await deleteAgendaEvent(ownerId, target);
  if (!result.ok) return { changed: false, error: result.error };
  const database = calendarDatabase()!;
  const gone = row.source === "app"
    ? !(await database.prepare("SELECT id FROM appointments WHERE owner_id = ? AND id = ?").bind(ownerId, row.id).first().catch(() => ({ id: row.id })))
    : (await database.prepare("SELECT status FROM calendar_events WHERE owner_id = ? AND id = ?").bind(ownerId, row.id).first<{ status: string }>().catch(() => null))?.status === "cancelled";
  return { changed: gone, deleted: gone, action, agendaRef, title, day, time, status: gone ? "eliminada" : null, googleSync: row.source === "cal" || row.google ? "ok" : "sin-conexion" };
}

export const agendaMoveTool = {
  name: "move_agenda_event",
  title: "Mover cita de la agenda (Google o sin ficha)",
  description: "Mueve a otra fecha u hora una cita que no se maneja con move_app_appointment: eventos de Google Calendar y citas de pacientes que aún no tienen ficha. Usa el agendaRef, día y hora actuales que devolvió list_agenda (voiceCancelTool=cancel_agenda_event) y la nueva fecha y hora. Solo por orden expresa del profesional. Devuelve dayLoad: cuántos pacientes hay antes y después en esa franja; menciónalo.",
  inputSchema: { type: "object", properties: {
    agendaRef: { type: "string", description: "agendaRef exacto devuelto por list_agenda" },
    day: { type: "string", description: "Día actual de la cita AAAA-MM-DD" },
    time: { type: "string", description: "Hora actual HH:MM" },
    newDay: { type: "string", description: "Nueva fecha AAAA-MM-DD" },
    newTime: { type: "string", description: "Nueva hora HH:MM" },
    minutes: { type: "integer", description: "Duración opcional, 10 a 240 minutos en pasos de 5" },
    confirmed: { type: "boolean", description: "true solo tras el «sí» del profesional" },
  }, required: ["agendaRef", "day", "time", "newDay", "newTime", "confirmed"], additionalProperties: false },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
};

export async function moveAgendaEvent(ownerId: string, input: Input, retain?: Retain) {
  const ref = parseAgendaRef(input.agendaRef);
  if (!ref) return { changed: false, error: "Falta el agendaRef de list_agenda." };
  if (!isDay(input.day) || !isTime(input.time) || !isDay(input.newDay) || !isTime(input.newTime)) return { changed: false, error: "Indica día y hora actuales y la nueva fecha y hora (AAAA-MM-DD y HH:MM)." };
  const day = input.day, time = input.time, newDay = input.newDay, newTime = input.newTime;
  const minutesGiven = input.minutes === undefined ? null : Number(input.minutes);
  if (minutesGiven !== null && !isAppointmentMinutes(minutesGiven)) return { changed: false, error: "La duración debe ser de 10 a 240 minutos, en pasos de 5." };
  if (!isFutureChileAppointment(newDay, newTime)) return { changed: false, error: "La nueva fecha y hora deben ser futuras." };
  if (!calendarDatabase()) return { changed: false, error: "La agenda no está disponible." };

  let source: "app" | "cal", id: number;
  if (ref.kind === "gcal") {
    const stored = await storedEventId(ownerId, ref.calendarKey, ref.eventId);
    if (!stored) return { changed: false, error: "No pude traer ese evento de Google a SpeakDent. Pide abrir la Agenda y vuelve a intentarlo." };
    source = "cal"; id = stored;
  } else { source = ref.kind; id = ref.id; }
  const row = findRow(await loadBoxAppointments(ownerId, day, day), source, id);
  if (!row || row.start !== time) return { changed: false, error: "No encontré esa cita ese día a esa hora. Vuelve a leer la agenda con list_agenda." };
  if (released(row.status)) return { changed: false, error: "Esa cita ya está cancelada o reagendada." };
  if (row.source === "app" && row.patientId !== null) return { changed: false, error: "Es una cita con ficha: muévela con move_app_appointment." };
  const title = row.source === "app" ? row.reason || "cita sin ficha" : row.reason || row.patientName;
  const minutes = minutesGiven ?? row.minutes;
  const agendaRef = agendaRefOf(row);
  if (input.confirmed !== true) return { changed: false, needsConfirmation: true, appointment: { agendaRef, title, day, time, minutes }, newDay, newTime };

  const result = row.source === "app"
    ? await updateBoxAppointment(ownerId, row.id, { day: newDay, time: newTime, minutes }, ...(retain ? [{ retain }] : []))
    : await updateAgendaEvent(ownerId, row.id, { title, day: newDay, time: newTime, minutes });
  if (!result.ok) return { changed: false, error: result.error };
  const after = findRow(await loadBoxAppointments(ownerId, newDay, newDay), row.source, row.id);
  const done = !!after && after.start === newTime;
  return { changed: done, moved: done, agendaRef: after ? agendaRefOf(after) : agendaRef, title, day: newDay, time: newTime, minutes, status: after?.status ?? null,
    ...(done ? { dayLoad: dayLoad(await loadBoxAppointments(ownerId, newDay, newDay), { time: newTime, minutes, excludeKey: row.key }) } : {}) };
}
