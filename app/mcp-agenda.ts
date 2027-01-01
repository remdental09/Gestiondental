import { listBlocks, listSchedules, loadBoxAppointments, type BoxAppointment } from "@/app/agenda-box-db";
import { readLiveGoogleAgenda, type LiveGoogleAgendaRow } from "@/app/drive-oauth";
import { chileDayTime } from "@/lib/calendar-two-way";
import { normalizePatientName } from "@/app/patient-identity";
import { listBoxes } from "@/app/box-db";
import { freeSlots, isAppointmentMinutes, type AgendaBlock } from "@/lib/agenda-box";
import { isFutureChileAppointment } from "@/lib/appointment-booking";
import { loadAgendaSignals, type AgendaSignals } from "@/app/agenda-signals";
import { agendaRefOf } from "@/lib/agenda-ref";
import { principalProfessionalName } from "@/app/professionals-db";
import { mapLimit } from "@/lib/google-live-cache";

// Lectura de la agenda completa para la voz y el conector: citas de la app Y eventos de Google Calendar, en un rango de
// días. `list_app_appointments` solo ve un día y solo las citas nativas, por lo que negaba citas que sí están en la agenda.
const MAX_DAYS = 366;
const CHUNK_DAYS = 31;
const MAX_SLOT_RESULTS = 30;
// Tramos que se leen a la vez (SpeakDent + Google). Antes iban de a uno: 60 días = dos esperas completas a Google.
const PARALLEL_CHUNKS = 4;
// Mantener cada respuesta bajo el límite de transporte de /api/live/action (6000 caracteres): si una página pasa de
// MAX_CHARS se acorta y nextOffset sigue desde la primera cita que no cupo.
const MAX_ROWS = 10;
const MAX_CHARS = 5600;
const isDay = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(value + "T00:00:00Z");
  return !Number.isNaN(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
};
const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
function dateChunks(from: string, to: string) {
  const last = Date.parse(to + "T00:00:00Z");
  const chunks: { from: string; to: string }[] = [];
  for (let cursor = Date.parse(from + "T00:00:00Z"); cursor <= last; cursor += CHUNK_DAYS * 86400000) {
    chunks.push({ from: toDay(cursor), to: toDay(Math.min(last, cursor + (CHUNK_DAYS - 1) * 86400000)) });
  }
  return chunks;
}
export const todayInChile = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

export const agendaReadTool = {
  name: "list_agenda",
  title: "Recorrer la agenda",
  description: "Cruza citas de SpeakDent y los calendarios Google habilitados; identifica si Google se consultó directamente o se usó la copia importada, en un rango de hasta 366 días (hora de Chile), cargado internamente en tramos. Sin fechas muestra los próximos 7 días. Con professional (nombre o apellido) trae solo las citas de ese profesional; úsalo cuando pidan «las citas de la doctora X». Filtra por patientId (citas vinculadas) o query (nombre o motivo, incluidos eventos de Google sin ficha vinculada). Con ambos filtros incluye coincidencias de cualquiera de ellos. Sigue nextOffset si truncated es true para leer toda la agenda del rango. Cada cita trae confirmation (confirmada = el paciente respondió que viene, por correo, enlace de WhatsApp o marcada a mano; correo_sin_respuesta = se le mandó el correo y aún no contesta; notificada_sin_respuesta; sin_confirmar; no_asistira = avisó que no viene; no_aplica = ya llegó o ya pasó), confirmedVia (correo, whatsapp o a_mano) si confirmó, mailSentAt si se le mandó el correo, whatsappSent si se le mandó WhatsApp, y priority si tiene estrella de prioritaria (ready = ya está listo). summary cuenta todo el rango filtrado; si signalsCheck es partial, alguna fuente de confirmación o prioridad no se pudo leer. Para «¿quién confirmó?», «¿quién falta por confirmar?» o «¿qué prioritarias hay?» usa confirmation o priorityOnly. Mover por voz: cualquier cita (move_app_appointment si tiene ficha; move_agenda_event con agendaRef si es de Google o sin ficha). Estado (llegó, en box, atendida, no asistió, confirmada a mano) y estrella de prioritaria: set_appointment_status con agendaRef. Cancelar o eliminar por voz: cualquier cita, con la función que diga voiceCancelTool (cancel_app_appointment para citas con ficha; cancel_agenda_event con agendaRef para citas de Google o de pacientes aún sin ficha).",
  inputSchema: { type: "object", properties: {
    from: { type: "string", description: "Desde AAAA-MM-DD; por defecto hoy" },
    to: { type: "string", description: "Hasta AAAA-MM-DD (máximo 366 días desde from); por defecto from + 6 días" },
    patientId: { type: "integer", description: "Solo las citas de esa ficha" },
    query: { type: "string", description: "Texto del nombre del paciente o del motivo" },
    offset: { type: "integer", minimum: 0, description: "Continúa en nextOffset si la respuesta está truncada" },
    professional: { type: "string", description: "Solo las citas de este profesional: su nombre o apellido (por ejemplo «Zúñiga»). Sin esto, las de todos." },
    includeCancelled: { type: "boolean", description: "Incluir canceladas y reagendadas (por defecto no)" },
    confirmation: { type: "string", enum: ["confirmadas", "por_confirmar", "no_asistiran"], description: "Solo las confirmadas, las que faltan por confirmar (sin respuesta, con o sin correo enviado) o las que avisaron que no vienen" },
    priorityOnly: { type: "boolean", description: "Solo las citas prioritarias (con estrella)" },
  }, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
};

export const agendaAvailabilityTool = {
  name: "search_agenda_availability",
  title: "Buscar horas disponibles",
  description: "Busca cupos futuros en un rango de hasta 366 días usando horarios vigentes, citas activas y bloqueos de cada box; excluye las horas que ya pasaron hoy e incorpora eventos de Google habilitados cuando se pueden consultar. Devuelve los horarios libres en orden, sin reservar. La duración omitida usa la configurada para cada horario. scheduleStatus distingue falta de horario base, falta de vigencia y búsqueda sin cupos. Si falta horario base, no inventes horas ni niegues el agendamiento: pide una fecha y hora concreta; create_appointment valida y guarda independientemente.",
  inputSchema: { type: "object", properties: {
    from: { type: "string", description: "Desde AAAA-MM-DD, hoy o una fecha futura" },
    to: { type: "string", description: "Hasta AAAA-MM-DD, máximo 366 días desde from" },
    minutes: { type: "integer", minimum: 10, maximum: 240, description: "Duración deseada en minutos, de 10 a 240 en pasos de 5; si se omite usa la duración configurada" },
    boxId: { type: "integer", description: "Limita la búsqueda a este box, si lo especifica el profesional" },
    professionalId: { type: "integer", description: "Limita la búsqueda a este profesional, si lo especifica el profesional" },
    offset: { type: "integer", minimum: 0, description: "Continúa en nextOffset si hay más horarios" },
    limit: { type: "integer", minimum: 1, maximum: 30, description: "Máximo de horarios a devolver (por defecto 20)" },
  }, required: ["from", "to"], additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
};

const isReleased = (status: string) => status === "cancelada" || status === "reagendada";
const googleKey = (cal: string, ev: string) => JSON.stringify([cal, ev]);

function matchesPatientName(title: string, name: string) {
  const parts = normalizePatientName(title.split(/[·/]/, 1)[0]).split(/\s+/).filter(Boolean);
  const native = new Set(normalizePatientName(name).split(/\s+/).filter(Boolean));
  return parts.length >= 2 && new Set(parts).size === parts.length && parts.every(part => native.has(part));
}

export function combineLiveAgenda(base: BoxAppointment[], live: LiveGoogleAgendaRow[] | null, from: string, to: string): BoxAppointment[] {
  if (live === null) return base;
  const native = base.filter(row => row.source === "app");
  const out = base.filter(row => row.source === "app" || !row.googleCalendarKey?.startsWith("g:"));
  const cached = new Map(base.flatMap(row => row.source === "cal" && row.googleCalendarKey && row.googleEventKey
    ? [[googleKey(row.googleCalendarKey, row.googleEventKey), row] as const] : []));
  for (const g of live) {
    const when = chileDayTime(g.start);
    const minutes = Math.round((Date.parse(g.end) - Date.parse(g.start)) / 60000);
    if (!when || when.day < from || when.day > to || !Number.isFinite(minutes) || minutes <= 0) continue;
    const key = googleKey(g.calendarKey, g.eventId);
    const old = cached.get(key);
    const twins = native.filter(row => !isReleased(row.status) && row.day === when.day && row.start === when.time && row.minutes === minutes
      && row.patientId !== null && (old?.patientId != null ? old.patientId === row.patientId : matchesPatientName(g.title, row.patientName)));
    if (twins.length === 1) continue;
    if (old) {
      out.push({ ...old, patientName: old.patientId === null ? g.title : old.patientName, reason: old.patientId === null ? "" : g.title, day: when.day, start: when.time, minutes,
        ...(old.day !== when.day || old.start !== when.time ? { movedSinceImport: true, declined: false } : {}) });
    } else {
      out.push({ key, source: "cal", id: 0, patientId: null, patientName: g.title, phone: "", day: when.day, start: when.time, minutes,
        reason: "", boxId: null, professional: "", professionalId: null, professionalColor: null, status: "agendada", google: true, needsPatient: true,
        arrivedAt: null, inBoxAt: null, doneAt: null, googleCalendarKey: g.calendarKey, googleEventKey: g.eventId });
    }
  }
  return out;
}

export async function searchAgendaAvailability(ownerId: string, input: Record<string, unknown>, today = todayInChile()) {
  const from = input.from, to = input.to;
  if (!isDay(from) || !isDay(to) || to < from) return { error: "Indica desde y hasta como fechas AAAA-MM-DD, en ese orden." };
  if (from < today) return { error: "La búsqueda de cupos debe empezar hoy o en una fecha futura." };
  const span = Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000) + 1;
  if (span > MAX_DAYS) return { error: `El rango máximo es de ${MAX_DAYS} días.` };
  const requestedMinutes = input.minutes === undefined ? null : Number(input.minutes);
  if (requestedMinutes !== null && !isAppointmentMinutes(requestedMinutes)) return { error: "La duración debe ser de 10 a 240 minutos, en pasos de 5." };
  const boxId = input.boxId === undefined ? null : Number(input.boxId);
  const professionalId = input.professionalId === undefined ? null : Number(input.professionalId);
  if (boxId !== null && (!Number.isSafeInteger(boxId) || boxId <= 0)) return { error: "Box inválido." };
  if (professionalId !== null && (!Number.isSafeInteger(professionalId) || professionalId <= 0)) return { error: "Profesional inválido." };
  const offset = input.offset === undefined ? 0 : input.offset;
  const limit = input.limit === undefined ? 20 : input.limit;
  if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0 || typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 1 || limit > MAX_SLOT_RESULTS) return { error: "Paginación de cupos inválida." };

  const [schedules, boxes] = await Promise.all([listSchedules(ownerId), listBoxes(ownerId)]);
  const enabledBoxes = new Set(boxes.filter(box => box.enabled).map(box => box.id));
  const rows: BoxAppointment[] = [];
  const blocks: AgendaBlock[] = [];
  let googleChecked = true;
  const loaded = await mapLimit(dateChunks(from, to), PARALLEL_CHUNKS, chunk => Promise.all([
    loadBoxAppointments(ownerId, chunk.from, chunk.to),
    readLiveGoogleAgenda(ownerId, chunk.from, chunk.to),
    listBlocks(ownerId, chunk.from, chunk.to),
  ]).then(([base, live, chunkBlocks]) => ({ chunk, base, live, chunkBlocks })));
  for (const { chunk, base, live, chunkBlocks } of loaded) {
    if (live === null) googleChecked = false;
    rows.push(...combineLiveAgenda(base, live, chunk.from, chunk.to));
    blocks.push(...chunkBlocks);
  }
  const busyRows = rows.filter(row => !isReleased(row.status));
  const matchingSchedules = schedules.filter(schedule => enabledBoxes.has(schedule.boxId) && (boxId === null || schedule.boxId === boxId) && (professionalId === null || schedule.professionalId === professionalId));
  let hasApplicableSchedule = false;
  const found: { day: string; start: string; minutes: number; boxId: number; professional: string; professionalId: number | null }[] = [];
  const seen = new Set<string>();
  const firstDay = Date.parse(from + "T00:00:00Z"), lastDay = Date.parse(to + "T00:00:00Z");
  for (let cursor = firstDay; cursor <= lastDay; cursor += 86400000) {
    const day = toDay(cursor);
    const weekday = new Date(cursor).getUTCDay();
    for (const schedule of matchingSchedules) {
      if (!schedule.weekdays.includes(weekday) || (schedule.validFrom && day < schedule.validFrom) || (schedule.validTo && day > schedule.validTo)) continue;
      hasApplicableSchedule = true;
      const scheduleBusy = busyRows.filter(row => row.day === day && (row.boxId === schedule.boxId || row.boxId === null
        || (schedule.professionalId !== null && row.professionalId === schedule.professionalId)
        || Boolean(schedule.professional && row.professional && normalizePatientName(schedule.professional) === normalizePatientName(row.professional))))
        .map(row => ({ boxId: schedule.boxId, start: row.start, minutes: row.minutes }));
      for (const slot of freeSlots([schedule], schedule.boxId, day, scheduleBusy, blocks, requestedMinutes ?? undefined)) {
        if (!isFutureChileAppointment(day, slot.start)) continue;
        const key = [day, slot.boxId, slot.start, slot.minutes, slot.professionalId ?? normalizePatientName(slot.professional)].join("|");
        if (seen.has(key)) continue;
        seen.add(key);
        found.push({ day, start: slot.start, minutes: slot.minutes, boxId: slot.boxId, professional: slot.professional, professionalId: slot.professionalId });
      }
    }
  }
  found.sort((a, b) => a.day.localeCompare(b.day) || a.start.localeCompare(b.start) || a.boxId - b.boxId || a.professional.localeCompare(b.professional));
  const page = found.slice(offset, offset + limit);
  const googleCheck = googleChecked ? "live_enabled_calendars" : "imported_only";
  const scheduleStatus = !matchingSchedules.length ? "not_configured" : !hasApplicableSchedule ? "not_applicable" : "configured";
  const noSlotsNote = scheduleStatus === "not_configured"
    ? "No hay horarios base para los boxes o profesionales seleccionados. Esto no impide agendar a una hora concreta: pide la fecha y hora al profesional y usa create_appointment, que verifica la agenda y los bloqueos."
    : scheduleStatus === "not_applicable"
      ? "Los horarios base no cubren las fechas solicitadas. No significa que la agenda esté cerrada: pide una fecha y hora concreta y usa create_appointment para comprobar y agendar."
      : "No encontré cupos dentro de los horarios configurados para ese rango.";
  return {
    from, to, minutes: requestedMinutes, count: found.length, offset, limit,
    truncated: offset + limit < found.length, nextOffset: offset + limit < found.length ? offset + limit : null,
    sources: { googleCheck, speakDentAppointments: busyRows.filter(row => row.source === "app").length, googleOnly: busyRows.filter(row => row.source === "cal").length },
    slots: page, scheduleStatus,
    ...(found.length ? {} : { note: noSlotsNote }),
    ...(googleCheck === "imported_only" ? { coverageNote: "Google en vivo no se pudo comprobar en todo el rango; los horarios se calcularon con las citas y eventos importados disponibles." } : {}),
  };
}

export type Confirmation = "confirmada" | "correo_sin_respuesta" | "notificada_sin_respuesta" | "sin_confirmar" | "no_asistira" | "no_aplica";
const CONFIRMED_STATUSES = new Set(["confirmada", "confirmada_email", "confirmada_whatsapp"]);
const PAST_CONFIRMATION = new Set(["atendida", "inasistida", "en_espera", "ingresada"]);
/** Ids con que la agenda semanal muestra esta cita: -id de la ficha y el evento de Google enlazado, o el evento de Google. */
const eventIdsOf = (row: BoxAppointment) => row.source === "app" ? [-row.id, ...(row.calendarEventId ? [row.calendarEventId] : [])] : row.id > 0 ? [row.id] : [];

/** Lo mismo que la agenda semanal pinta en la tarjeta: «✓ Confirmada», «Correo enviado…», «✗ Avisó que no asistirá» y la estrella. */
export function agendaSignalsFor(row: BoxAppointment, signals: AgendaSignals) {
  const ids = eventIdsOf(row);
  // La respuesta y el correo valen para la hora a la que se enviaron; si Google ya la movió, quedan sin efecto (la estrella sigue a la cita).
  const timed = row.movedSinceImport ? [] : ids;
  const confirmedAt = timed.map(id => signals.confirmed[id]).find(Boolean) ?? null;
  const mailSentAt = timed.map(id => signals.sent[id]).find(Boolean) ?? null;
  const star = signals.priorities.find(item => item.eventIds.some(id => ids.includes(id)));
  const confirmation: Confirmation = PAST_CONFIRMATION.has(row.status) ? "no_aplica"
    : row.declined && !confirmedAt ? "no_asistira"
    : confirmedAt || CONFIRMED_STATUSES.has(row.status) ? "confirmada"
    : mailSentAt ? "correo_sin_respuesta"
    : row.status === "notificada_email" || row.status === "notificada_whatsapp" ? "notificada_sin_respuesta"
    : "sin_confirmar";
  // Con respuesta por los dos canales vale la más reciente; el estado del ciclo solo decide si no hay ninguna registrada.
  const latest = (record: Record<number, string>) => timed.map(id => Date.parse(record[id] ?? "")).filter(Number.isFinite).sort((a, b) => b - a)[0];
  const mailAt = latest(signals.byMail), whatsappAt = latest(signals.byWhatsApp);
  const confirmedVia = confirmation !== "confirmada" ? null
    : mailAt !== undefined && whatsappAt !== undefined ? (whatsappAt >= mailAt ? "whatsapp" : "correo")
    : whatsappAt !== undefined || (mailAt === undefined && row.status === "confirmada_whatsapp") ? "whatsapp"
    : mailAt !== undefined || row.status === "confirmada_email" ? "correo" : "a_mano";
  const declinedVia = confirmation !== "no_asistira" ? null
    : ids.some(id => signals.declinedByWhatsApp?.includes(id)) ? "whatsapp" : ids.some(id => signals.declinedByMail?.includes(id)) ? "correo" : null;
  return { confirmation, confirmedVia, confirmedAt, mailSentAt, declinedVia, whatsappSent: row.status === "notificada_whatsapp", priority: star ? { ready: Boolean(star.readyAt), note: star.note.slice(0, 150) } : null };
}
/** Citas de SpeakDent y de Google (en vivo si se puede) del rango, sin duplicar las que están en las dos. */
export async function loadAgendaRange(ownerId: string, from: string, to: string, includeCancelled = false) {
  const rows: BoxAppointment[] = [];
  let googleChecked = !includeCancelled;
  const loaded = await mapLimit(dateChunks(from, to), PARALLEL_CHUNKS, chunk => Promise.all([loadBoxAppointments(ownerId, chunk.from, chunk.to), includeCancelled ? Promise.resolve(null) : readLiveGoogleAgenda(ownerId, chunk.from, chunk.to)])
    .then(([base, live]) => ({ chunk, base, live })));
  for (const { chunk, base, live } of loaded) {
    if (live === null) googleChecked = false;
    rows.push(...combineLiveAgenda(base, live, chunk.from, chunk.to));
  }
  return { rows, googleChecked };
}
/** Palabras del nombre del profesional pedido (sin «Dr./Dra.»), o error si no hay ninguna. */
function professionalFilter(input: Record<string, unknown>): { words: string[] } | { error: string } {
  if (input.professional === undefined) return { words: [] };
  const words = typeof input.professional === "string"
    ? normalizePatientName(input.professional.slice(0, 80)).split(/\s+/).filter(word => word && word !== "dr" && word !== "dra" && word !== "doctor" && word !== "doctora") : [];
  return words.length ? { words } : { error: "Indica el nombre o apellido del profesional." };
}
/** Solo las citas de ese profesional. Las que no indican profesional (antiguas, de Google) son del principal, igual que en la agenda del día. */
async function onlyProfessional(ownerId: string, rows: BoxAppointment[], words: string[]): Promise<BoxAppointment[]> {
  if (!words.length) return rows;
  const principal = rows.some(row => !row.professional) ? (await principalProfessionalName(ownerId).catch(() => "")) : "";
  return rows.filter(row => { const own = normalizePatientName(row.professional || principal); return own !== "" && words.every(word => own.includes(word)); });
}
const PENDING = new Set<Confirmation>(["correo_sin_respuesta", "notificada_sin_respuesta", "sin_confirmar"]);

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
  const confirmationFilter = input.confirmation === undefined ? null : input.confirmation;
  if (confirmationFilter !== null && confirmationFilter !== "confirmadas" && confirmationFilter !== "por_confirmar" && confirmationFilter !== "no_asistiran") return { error: "confirmation debe ser confirmadas, por_confirmar o no_asistiran." };
  const query = typeof input.query === "string" ? normalizePatientName(input.query.slice(0, 80)) : "";
  const parts = query.split(/\s+/).filter(Boolean);
  const released = new Set(["cancelada", "reagendada"]);
  const byProfessional = professionalFilter(input);
  if ("error" in byProfessional) return byProfessional;
  // Confirmaciones y estrellas se leen mientras se espera a Google, no después.
  const [loaded, signals] = await Promise.all([loadAgendaRange(ownerId, from, to, input.includeCancelled === true), loadAgendaSignals(ownerId, todayInChile())]);
  const rows = await onlyProfessional(ownerId, loaded.rows, byProfessional.words), googleChecked = loaded.googleChecked;
  const inRange = rows.filter(row => (input.includeCancelled === true || !released.has(row.status))
    && (patientId === null && !parts.length || patientId !== null && row.patientId === patientId || parts.length > 0 && parts.every(part => normalizePatientName(row.patientName + " " + row.reason).includes(part))))
    .sort((a, b) => a.day.localeCompare(b.day) || a.start.localeCompare(b.start))
    .map(row => ({ row, signal: agendaSignalsFor(row, signals) }));
  const active = inRange.filter(({ row }) => !released.has(row.status));
  const summary = {
    confirmed: active.filter(({ signal }) => signal.confirmation === "confirmada").length,
    pending: active.filter(({ signal }) => PENDING.has(signal.confirmation)).length,
    mailWithoutReply: active.filter(({ signal }) => signal.confirmation === "correo_sin_respuesta").length,
    declined: active.filter(({ signal }) => signal.confirmation === "no_asistira").length,
    priority: active.filter(({ signal }) => signal.priority).length,
    priorityNotReady: active.filter(({ signal }) => signal.priority && !signal.priority.ready).length,
  };
  const matching = inRange.filter(({ signal }) => (input.priorityOnly !== true || signal.priority)
    && (confirmationFilter === null || confirmationFilter === "confirmadas" && signal.confirmation === "confirmada"
      || confirmationFilter === "por_confirmar" && PENDING.has(signal.confirmation) || confirmationFilter === "no_asistiran" && signal.confirmation === "no_asistira"));
  const item = ({ row, signal }: (typeof matching)[number]) => ({
    source: row.source === "app" ? "app" : "google",
    appointmentId: row.source === "app" ? row.id : null,
    patientId: row.patientId, patientName: row.patientName.slice(0, 120), day: row.day, time: row.start, minutes: row.minutes,
    reason: row.reason.slice(0, 180), status: row.status, confirmation: signal.confirmation,
    ...(signal.confirmedVia ? { confirmedVia: signal.confirmedVia } : {}),
    ...(signal.confirmedAt ? { confirmedAt: signal.confirmedAt } : {}), ...(signal.mailSentAt ? { mailSentAt: signal.mailSentAt } : {}),
    ...(signal.declinedVia ? { declinedVia: signal.declinedVia } : {}),
    ...(signal.whatsappSent ? { whatsappSent: true } : {}),
    ...(signal.priority ? { priority: signal.priority } : {}),
    box: row.boxId, professional: row.professional.slice(0, 100) || null,
    movableOrCancellableByVoice: row.source === "app" && row.patientId !== null,
    // Toda cita se puede cancelar o eliminar por voz: las de ficha con cancel_app_appointment, las demás (Google o sin ficha) con cancel_agenda_event.
    agendaRef: agendaRefOf(row),
    voiceCancelTool: row.source === "app" && row.patientId !== null ? "cancel_app_appointment" : "cancel_agenda_event",
  });
  const build = (size: number) => {
    const end = offset + size, more = end < matching.length;
    return {
      from, to, count: matching.length, offset, truncated: more, nextOffset: more ? end : null,
      sources: { speakDent: rows.filter(row => row.source === "app").length, googleOnly: rows.filter(row => row.source === "cal").length, googleCheck: googleChecked ? "live_enabled_calendars" : "imported_only" },
      summary,
      ...(signals.unavailable.length ? { signalsCheck: "partial", unavailableSignals: signals.unavailable } : { signalsCheck: "complete" }),
      appointments: matching.slice(offset, end).map(item),
      ...(signals.unavailable.length ? { signalsNote: "No se pudo leer " + signals.unavailable.join(", ") + ": una cita «sin_confirmar» o sin estrella puede no estar al día. Dilo y no afirmes que no confirmó o que no es prioritaria." } : {}),
      note: more ? "Hay más citas: continúa con nextOffset." : matching.length ? undefined
        : confirmationFilter !== null || input.priorityOnly === true ? "Ninguna cita del rango cumple ese filtro de confirmación o prioridad; summary cuenta todas las del rango."
        : "Ninguna cita en ese rango con esos filtros. Antes de decir que no existe, prueba un rango más amplio, otro nombre o solo el apellido.",
    };
  };
  let size = MAX_ROWS, result = build(size);
  while (size > 1 && JSON.stringify(result).length > MAX_CHARS) result = build(--size);
  return result;
}

// «¿Quién confirmó y quién no?» en una sola llamada: la lista completa del día (o de unos pocos días) agrupada, por canal y con la
// hora de la lectura. list_agenda trae 10 citas por página con todos sus datos; para esta pregunta la voz tenía que paginar dos
// filtros y terminaba mandando al profesional a mirar la pantalla.
const CONFIRMATION_MAX_DAYS = 31;
const CONFIRMATION_PAGE = 80;
/** Máximo de pacientes ya llegados que se nombran en una respuesta de confirmaciones (cabe bajo MAX_CHARS). */
const ARRIVED_LISTED = 25;
export const agendaConfirmationsTool = {
  name: "agenda_confirmations",
  title: "Quién confirmó y quién no",
  description: "Estado de confirmación de las citas, leído en vivo en este momento (base de SpeakDent y Google): quién confirmó y por dónde (correo, whatsapp o a_mano) y cuándo, quién falta por confirmar y qué aviso se le mandó (correo y/o WhatsApp sin respuesta, o ninguno), y quién avisó que no viene y por dónde. Una sola llamada trae todo el día agrupado. OJO: solo informa confirmaciones, por eso confirmadas, porConfirmar y noVienen NO incluyen a quienes ya llegaron o ya pasaron (van en yaLlegaron, con totals.citas y totals.yaLlegaronOPasaron): una respuesta con esas tres listas vacías no significa que no haya pacientes. Para «¿qué pacientes o citas tengo?» usa list_agenda. day: hoy, manana o AAAA-MM-DD; o from/to (máximo 31 días). Sin fechas: hoy y mañana. checkedAtChile es la hora de la lectura: las respuestas de los pacientes llegan en cualquier momento, así que vuelve a llamarla cada vez que pregunten, en vez de repetir una respuesta anterior. ref, dia y hora sirven para set_appointment_status (por ejemplo marcarla confirmada a mano).",
  inputSchema: { type: "object", properties: {
    day: { type: "string", description: "hoy, manana o AAAA-MM-DD (un solo día)" },
    from: { type: "string", description: "Desde AAAA-MM-DD (en vez de day)" },
    to: { type: "string", description: "Hasta AAAA-MM-DD, máximo 31 días desde from" },
    professional: { type: "string", description: "Solo las citas de este profesional: su nombre o apellido (por ejemplo «Zúñiga»). Sin esto, las de todos." },
    offset: { type: "integer", minimum: 0, description: "Continúa en nextOffset si truncated es true" },
  }, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
};

const chileClock = (iso: string, withDay: boolean) => {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return null;
  return new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hour12: false, ...(withDay ? { weekday: "short", day: "numeric", month: "short" } : {}) }).format(new Date(parsed));
};
const shiftDay = (day: string, days: number) => toDay(Date.parse(day + "T00:00:00Z") + days * 86400000);
function confirmationRange(input: Record<string, unknown>, today: string): { from: string; to: string } | { error: string } {
  if (input.day !== undefined) {
    if (input.from !== undefined || input.to !== undefined) return { error: "Usa day o from/to, no ambos." };
    const word = typeof input.day === "string" ? normalizePatientName(input.day) : "";
    const day = word === "hoy" ? today : word === "manana" ? shiftDay(today, 1) : word === "pasado manana" ? shiftDay(today, 2) : input.day;
    return isDay(day) ? { from: day, to: day } : { error: "day debe ser hoy, manana o una fecha AAAA-MM-DD." };
  }
  const from = input.from === undefined ? today : input.from;
  const to = input.to === undefined ? (input.from === undefined ? shiftDay(today, 1) : from) : input.to;
  if (!isDay(from) || !isDay(to) || to < from) return { error: "Usa from y to como fechas AAAA-MM-DD, en ese orden." };
  if (Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000) + 1 > CONFIRMATION_MAX_DAYS) return { error: `Para confirmaciones el rango máximo es de ${CONFIRMATION_MAX_DAYS} días; para más usa list_agenda.` };
  return { from, to };
}

export async function listAgendaConfirmations(ownerId: string, input: Record<string, unknown>, now = new Date()) {
  const today = todayInChile(now);
  const range = confirmationRange(input, today);
  if ("error" in range) return range;
  const { from, to } = range;
  const offset = input.offset === undefined ? 0 : input.offset;
  if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0) return { error: "Continuación inválida." };
  const byProfessional = professionalFilter(input);
  if ("error" in byProfessional) return byProfessional;
  const [loaded, signals] = await Promise.all([loadAgendaRange(ownerId, from, to), loadAgendaSignals(ownerId, today)]);
  const rows = await onlyProfessional(ownerId, loaded.rows, byProfessional.words), googleChecked = loaded.googleChecked;
  const checkedAt = now.toISOString();
  const multiDay = from !== to;
  const all = rows.filter(row => !isReleased(row.status))
    .sort((a, b) => a.day.localeCompare(b.day) || a.start.localeCompare(b.start))
    .map(row => ({ row, signal: agendaSignalsFor(row, signals) }));
  const listed = all.filter(({ signal }) => signal.confirmation !== "no_aplica");
  const confirmed = listed.filter(({ signal }) => signal.confirmation === "confirmada");
  const totals = {
    citas: all.length, confirmadas: confirmed.length,
    porConfirmar: listed.filter(({ signal }) => PENDING.has(signal.confirmation)).length,
    noVienen: listed.filter(({ signal }) => signal.confirmation === "no_asistira").length,
    yaLlegaronOPasaron: all.length - listed.length,
  };
  const confirmadasPor = {
    correo: confirmed.filter(({ signal }) => signal.confirmedVia === "correo").length,
    whatsapp: confirmed.filter(({ signal }) => signal.confirmedVia === "whatsapp").length,
    a_mano: confirmed.filter(({ signal }) => signal.confirmedVia === "a_mano").length,
  };
  const base = ({ row }: (typeof listed)[number]) => ({ paciente: row.patientName.slice(0, 80), ...(multiDay ? { dia: row.day } : {}), hora: row.start, ref: agendaRefOf(row) });
  // Quienes ya llegaron o ya pasaron no tienen confirmación que informar, pero SÍ están en la agenda: se nombran aparte para que
  // un día con todos atendidos nunca se lea como «no hay pacientes» (15-dic-2026, Niza dijo que no había pacientes y sí había).
  const arrived = all.filter(({ signal }) => signal.confirmation === "no_aplica");
  const arrivedList = arrived.slice(0, ARRIVED_LISTED).map(({ row }) => ({ paciente: row.patientName.slice(0, 60), ...(multiDay ? { dia: row.day } : {}), hora: row.start, estado: row.status }));
  const build = (size: number) => {
    const page = listed.slice(offset, offset + size), more = offset + size < listed.length;
    return {
      from, to, checkedAt, checkedAtChile: chileClock(checkedAt, false),
      freshness: "Leído en vivo ahora: las confirmaciones por correo y WhatsApp quedan registradas al instante en que el paciente responde. Si vuelven a preguntar, llama otra vez.",
      totals, confirmadasPor,
      confirmadas: page.filter(({ signal }) => signal.confirmation === "confirmada").map(item => ({ ...base(item), via: item.signal.confirmedVia,
        ...(item.signal.confirmedAt ? { cuando: chileClock(item.signal.confirmedAt, true) } : {}) })),
      porConfirmar: page.filter(({ signal }) => PENDING.has(signal.confirmation)).map(item => {
        const avisos = [...(item.signal.mailSentAt || item.row.status === "notificada_email" ? ["correo"] : []), ...(item.signal.whatsappSent ? ["whatsapp"] : [])];
        return { ...base(item), avisos: avisos.length ? avisos : ["ninguno"], ...(item.signal.mailSentAt ? { correoEnviado: chileClock(item.signal.mailSentAt, true) } : {}) };
      }),
      noVienen: page.filter(({ signal }) => signal.confirmation === "no_asistira").map(item => ({ ...base(item), ...(item.signal.declinedVia ? { via: item.signal.declinedVia } : {}) })),
      ...(arrivedList.length ? { yaLlegaron: arrivedList, ...(arrived.length > arrivedList.length ? { yaLlegaronOmitidos: arrived.length - arrivedList.length } : {}) } : {}),
      truncated: more, nextOffset: more ? offset + size : null,
      sources: { googleCheck: googleChecked ? "live_enabled_calendars" : "imported_only" },
      ...(signals.unavailable.length ? { signalsCheck: "partial", unavailableSignals: signals.unavailable,
        signalsNote: "No se pudo leer " + signals.unavailable.join(", ") + " en este momento: di cuáles confirmaron y que el resto puede no estar al día; no afirmes que no confirmaron. Puedes volver a intentar en unos segundos." } : { signalsCheck: "complete" }),
      note: more ? "Hay más citas: continúa con nextOffset antes de decir quién falta."
        : !all.length ? "No hay citas en ese rango."
        : !listed.length ? `Hay ${all.length} ${all.length === 1 ? "cita" : "citas"} en ese rango y todas ya llegaron o pasaron (están en yaLlegaron): NO digas que no hay pacientes; solo no queda nadie por confirmar.`
        : arrived.length ? `Además hay ${arrived.length} que ya llegaron o pasaron (yaLlegaron). Para la lista completa del día usa list_agenda.` : undefined,
    };
  };
  let size = CONFIRMATION_PAGE, result = build(size);
  while (size > 1 && JSON.stringify(result).length > MAX_CHARS) result = build(--size);
  return result;
}
