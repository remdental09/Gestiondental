import { listBoxes, type TreatmentBox } from "@/app/box-db";
import { database as professionalsDatabase, defaultProfessional, getProfessional, type OwnerSeed } from "@/app/professionals-db";
import { ensureAttendance } from "@/app/attendance-db";
import { addDays, agendaBlockWriteGuard, AGENDA_BLOCK_RACE_ERROR, appointmentBlockingBlock, blockOccursOn, checkBlock, checkSchedule, isClock, isIsoDay, parseWeekdays, isAppointmentMinutes, type AgendaBlock, type BoxSchedule } from "@/lib/agenda-box";
import { isAttendanceStatus, type AttendanceStatus } from "@/lib/dashboard";
import { chileDayTime } from "@/lib/calendar-two-way";
import { APPOINTMENT_FUTURE_ERROR, appointmentConflictMessage, isFutureChileAppointment, normalizedAppointmentText, type AppointmentCandidate, type ExistingAppointment } from "@/lib/appointment-booking";

/**
 * Agenda por box (estilo Dentalsoft). Todo filtra por owner_id (espacio). Solo agrega tablas/columnas:
 * box_schedules (horarios por box y profesional), agenda_blocks (bloqueos, se quitan con removed_at),
 * appointments.box_id / appointments.professional. El estado de la cita sigue en appointment_attendance (PR #339).
 */
type Stmt = { bind(...values: unknown[]): { run(): Promise<unknown>; first<T>(): Promise<T | null>; all<T>(): Promise<{ results: T[] }> }; run(): Promise<unknown> };
type Db = { prepare(sql: string): Stmt };
const now = () => new Date().toISOString();
const database = async (): Promise<Db> => await professionalsDatabase() as unknown as Db;
const text = (value: unknown, max: number) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
const fold = normalizedAppointmentText;

type ScheduleRow = { id: number; box_id: number; professional: string; professional_id: number | null; current_name: string | null; weekdays: string; start_time: string; end_time: string; valid_from: string | null; valid_to: string | null; block_minutes: number };
const scheduleOf = (r: ScheduleRow): BoxSchedule => ({ id: r.id, boxId: r.box_id, professional: r.current_name ?? r.professional, professionalId: r.professional_id, weekdays: parseWeekdays(r.weekdays), start: r.start_time, end: r.end_time, validFrom: r.valid_from, validTo: r.valid_to, blockMinutes: r.block_minutes });

export async function listSchedules(ownerId: string): Promise<BoxSchedule[]> {
  const db = await database();
  const { results } = await db.prepare("SELECT s.id, s.box_id, s.professional, s.professional_id, p.name AS current_name, s.weekdays, s.start_time, s.end_time, s.valid_from, s.valid_to, s.block_minutes FROM box_schedules s LEFT JOIN professionals p ON p.id = s.professional_id AND p.owner_id = s.owner_id WHERE s.owner_id = ? ORDER BY s.box_id, s.start_time").bind(ownerId).all<ScheduleRow>();
  return results.map(scheduleOf);
}

export async function saveSchedule(ownerId: string, input: Record<string, unknown>, seed: OwnerSeed): Promise<{ ok: true; schedules: BoxSchedule[] } | { ok: false; error: string }> {
  const db = await database();
  const boxId = Number(input.boxId);
  const boxes = await listBoxes(ownerId);
  if (!boxes.some(b => b.id === boxId)) return { ok: false, error: "Elige un box." };
  const checked = checkSchedule(input as never);
  if (!checked.ok) return checked;
  const pro = await pickProfessional(ownerId, input.professionalId, seed);
  if (!pro.ok) return pro;
  const professional = pro.name, professionalId = pro.id;
  const id = Number(input.id);
  if (Number.isSafeInteger(id) && id > 0) {
    await db.prepare("UPDATE box_schedules SET box_id = ?, professional = ?, professional_id = ?, weekdays = ?, start_time = ?, end_time = ?, valid_from = ?, valid_to = ?, block_minutes = ? WHERE id = ? AND owner_id = ?")
      .bind(boxId, professional, professionalId, checked.weekdays.join(","), checked.start, checked.end, checked.validFrom, checked.validTo, checked.blockMinutes, id, ownerId).run();
  } else {
    const count = await db.prepare("SELECT COUNT(*) AS n FROM box_schedules WHERE owner_id = ?").bind(ownerId).first<{ n: number }>();
    if ((count?.n ?? 0) >= 100) return { ok: false, error: "Máximo 100 horarios." };
    await db.prepare("INSERT INTO box_schedules (owner_id, box_id, professional, professional_id, weekdays, start_time, end_time, valid_from, valid_to, block_minutes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(ownerId, boxId, professional, professionalId, checked.weekdays.join(","), checked.start, checked.end, checked.validFrom, checked.validTo, checked.blockMinutes, now()).run();
  }
  return { ok: true, schedules: await listSchedules(ownerId) };
}

export async function deleteSchedule(ownerId: string, id: number): Promise<BoxSchedule[]> {
  const db = await database();
  await db.prepare("DELETE FROM box_schedules WHERE id = ? AND owner_id = ?").bind(id, ownerId).run();
  return listSchedules(ownerId);
}

type BlockRow = { id: number; box_id: number | null; day: string; start_time: string; end_time: string; repeat: string; until: string | null; reason: string; note: string; excluded_days?: string; professional_id?: number | null };
const blockOf = (r: BlockRow): AgendaBlock => ({ id: r.id, boxId: r.box_id, day: r.day, start: r.start_time, end: r.end_time, repeat: r.repeat === "weekly" || r.repeat === "daily" ? r.repeat : "none", until: r.until, reason: r.reason, note: r.note, ...(r.excluded_days ? { excludedDays: r.excluded_days.split(",") } : {}), ...(r.professional_id != null ? { professionalId: r.professional_id } : {}) });

/** Bloqueos que pueden caer entre from y to (los repetidos se expanden en la vista). */
export async function listBlocks(ownerId: string, from: string, to: string): Promise<AgendaBlock[]> {
  const db = await database();
  const { results } = await db.prepare("SELECT id, box_id, day, start_time, end_time, repeat, until, reason, note, excluded_days, professional_id FROM agenda_blocks WHERE owner_id = ? AND removed_at IS NULL AND day <= ? AND ((repeat = 'none' AND day >= ?) OR (repeat <> 'none' AND (until IS NULL OR until >= ?))) ORDER BY day, start_time LIMIT 500")
    .bind(ownerId, to, from, from).all<BlockRow>();
  return results.map(blockOf);
}

export async function getActiveBlock(ownerId: string, id: number): Promise<AgendaBlock | null> {
  const db = await database();
  const row = await db.prepare("SELECT id, box_id, day, start_time, end_time, repeat, until, reason, note, excluded_days, professional_id FROM agenda_blocks WHERE owner_id = ? AND id = ? AND removed_at IS NULL").bind(ownerId, id).first<BlockRow>();
  return row ? blockOf(row) : null;
}

/** Mantiene el ID y el enlace de Calendar. La comparación y el cambio son una sola sentencia. */
export async function editBlock(owner:string, previous:AgendaBlock, patch:Record<string,unknown>){
  const fail=(error:string)=>({ok:false as const,error});
  const {id,boxId,professionalId,day,repeat,until}=previous;
  if(!Number.isSafeInteger(id)||repeat!=="none"||until!=null||!isIsoDay(day)||day<(chileDayTime(now())?.day??"9999-12-31"))
    return fail("Elige un bloqueo individual vigente.");
  const checked=checkBlock({day,start:patch.start,end:patch.end});
  if(!checked.ok)return checked;
  if(typeof patch.reason!=="string"||typeof patch.note!=="string")return fail("Revisa el motivo y la observación.");
  const reason=text(patch.reason,120)||"Bloqueado", note=text(patch.note,500);
  const db=await database();
  const row=await db.prepare(`UPDATE agenda_blocks SET start_time=?, end_time=?, reason=?, note=?
    WHERE owner_id=? AND id=? AND removed_at IS NULL AND repeat='none' AND until IS NULL
    AND day=? AND box_id IS ? AND professional_id IS ? AND start_time=? AND end_time=? AND reason=? AND note=?
    AND NOT EXISTS (SELECT 1 FROM agenda_blocks b WHERE b.owner_id=? AND b.id<>? AND b.removed_at IS NULL
      AND b.day=? AND b.box_id IS ? AND b.professional_id IS ? AND b.repeat='none' AND b.start_time=? AND b.end_time=? AND b.reason=? AND b.note=?)
    RETURNING id, box_id, day, start_time, end_time, repeat, until, reason, note, excluded_days, professional_id`)
    .bind(checked.start,checked.end,reason,note,owner,id,day,boxId,professionalId??null,previous.start,previous.end,previous.reason,previous.note,
      owner,id,day,boxId,professionalId??null,checked.start,checked.end,reason,note).first<BlockRow>();
  if(!row)return fail("El bloqueo cambió o ya existe otro igual. Actualiza la agenda.");
  const block=blockOf(row);
  if(JSON.stringify(await getActiveBlock(owner,id))!==JSON.stringify(block))return fail("No pude verificar la edición. Consulta la agenda antes de repetir.");
  return {ok:true as const,block};
}

export async function addBlock(ownerId: string, input: Record<string, unknown>, deduplicate = false): Promise<{ ok: true; block: AgendaBlock } | { ok: false; error: string }> {
  const db = await database();
  const checked = checkBlock(input as { day: unknown; start: unknown; end: unknown; repeat?: unknown; until?: unknown });
  if (!checked.ok) return checked;
  const boxId = input.boxId === null || input.boxId === undefined || input.boxId === "" ? null : Number(input.boxId);
  if (boxId !== null && !(await listBoxes(ownerId)).some(b => b.id === boxId)) return { ok: false, error: "Box no encontrado." };
  const professionalId = input.professionalId == null || input.professionalId === "" ? null : Number(input.professionalId);
  if (professionalId !== null && (boxId !== null || !Number.isSafeInteger(professionalId) || professionalId < 1 || !(await getProfessional(ownerId, professionalId))?.active)) return { ok: false, error: "Selecciona un profesional activo de la clínica, sin combinarlo con un box." };
  const reason = text(input.reason, 120) || "Bloqueado";
  const note = text(input.note, 500);
  if (deduplicate) {
    // SQLite serializa las escrituras: repetir exactamente un bloqueo activo no crea otro.
    const match = [ownerId, boxId, professionalId, checked.day, checked.start, checked.end, checked.repeat, checked.until, reason, note];
    const inserted = await db.prepare("INSERT INTO agenda_blocks (owner_id, box_id, professional_id, day, start_time, end_time, repeat, until, reason, note, created_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM agenda_blocks WHERE owner_id = ? AND box_id IS ? AND professional_id IS ? AND day = ? AND start_time = ? AND end_time = ? AND repeat = ? AND until IS ? AND reason = ? AND note = ? AND removed_at IS NULL) RETURNING id, box_id, day, start_time, end_time, repeat, until, reason, note, excluded_days, professional_id")
      .bind(...match, now(), ...match).first<BlockRow>();
    const row = inserted ?? await db.prepare("SELECT id, box_id, day, start_time, end_time, repeat, until, reason, note, excluded_days, professional_id FROM agenda_blocks WHERE owner_id = ? AND box_id IS ? AND professional_id IS ? AND day = ? AND start_time = ? AND end_time = ? AND repeat = ? AND until IS ? AND reason = ? AND note = ? AND removed_at IS NULL ORDER BY id LIMIT 1").bind(...match).first<BlockRow>();
    if (row?.excluded_days) return { ok: false, error: "Ya existe esa serie con fechas liberadas. Crea un bloqueo individual para la fecha que quieras volver a bloquear." };
    return row ? { ok: true, block: blockOf(row) } : { ok: false, error: "No se pudo verificar el bloqueo." };
  }
  const row = await db.prepare("INSERT INTO agenda_blocks (owner_id, box_id, professional_id, day, start_time, end_time, repeat, until, reason, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id, box_id, day, start_time, end_time, repeat, until, reason, note, excluded_days, professional_id")
    .bind(ownerId, boxId, professionalId, checked.day, checked.start, checked.end, checked.repeat, checked.until, reason, note, now()).first<BlockRow>();
  return row ? { ok: true, block: blockOf(row) } : { ok: false, error: "No se pudo guardar el bloqueo." };
}

/** Quitar un bloqueo (toda la serie si se repite). Queda marcado, no se borra. */
export async function removeBlock(ownerId: string, id: number): Promise<boolean> {
  const db = await database();
  const found = await db.prepare("SELECT id FROM agenda_blocks WHERE id = ? AND owner_id = ? AND removed_at IS NULL").bind(id, ownerId).first<{ id: number }>();
  if (!found) return false;
  await db.prepare("UPDATE agenda_blocks SET removed_at = ? WHERE id = ? AND owner_id = ?").bind(now(), id, ownerId).run();
  return true;
}

/** Libera solo una ocurrencia entera sin modificar las demás fechas ni borrar la serie.
 * La comparación de excepciones evita perder una actualización simultánea. */
export async function skipBlockOccurrence(ownerId: string, block: AgendaBlock, day: string): Promise<boolean> {
  if (block.repeat === "none" || !isIsoDay(day) || new Date(day + "T12:00:00Z").toISOString().slice(0, 10) !== day || !blockOccursOn(block, day)) return false;
  const db = await database();
  const before = (block.excludedDays ?? []).join(",");
  const after = [...(block.excludedDays ?? []), day].sort().join(",");
  const row = await db.prepare("UPDATE agenda_blocks SET excluded_days = ? WHERE owner_id = ? AND id = ? AND removed_at IS NULL AND excluded_days = ? AND repeat = ? AND day = ? AND until IS ? AND box_id IS ? AND professional_id IS ? AND start_time = ? AND end_time = ? AND reason = ? AND note = ? RETURNING id")
    .bind(after, ownerId, block.id, before, block.repeat, block.day, block.until, block.boxId, block.professionalId ?? null, block.start, block.end, block.reason, block.note).first<{ id: number }>();
  return row !== null;
}

/** Verificación independiente de bloqueos para citas locales y operaciones de calendario externas. */
export async function validateAgendaBlockBooking(ownerId: string, effective: { day: string; time: string; minutes?: number | null; boxId?: number | null; professionalId?: number | null }): Promise<string | null> {
  const db = await database();
  // No usar listBlocks (paginado): una reserva debe comprobar todos los bloqueos activos pertinentes.
  const lastDay = addDays(effective.day, 1);
  const activeBlocks = await db.prepare("SELECT id, box_id, day, start_time, end_time, repeat, until, reason, note, excluded_days, professional_id FROM agenda_blocks WHERE owner_id = ? AND removed_at IS NULL AND (box_id IS NULL OR box_id = ?) AND (professional_id IS NULL OR ? IS NULL OR professional_id = ?) AND day <= ? AND ((repeat = 'none' AND day >= ?) OR (repeat <> 'none' AND (until IS NULL OR until >= ?)))")
    .bind(ownerId, effective.boxId ?? null, effective.professionalId ?? null, effective.professionalId ?? null, lastDay, effective.day, effective.day).all<BlockRow>();
  const blocked = appointmentBlockingBlock(activeBlocks.results.map(blockOf), effective);
  if (!blocked) return null;
  if (blocked.professionalId != null && effective.professionalId == null) return "Hay un bloqueo por profesional en ese horario. Selecciona un profesional activo y vuelve a comprobar la agenda.";
  return "El horario está bloqueado en la agenda: " + blocked.reason + ". Desbloquéalo antes de agendar.";
}

export async function validateAppointmentBooking(ownerId: string, candidate: AppointmentCandidate, excludeId?: number): Promise<string | null> {
  if (!isFutureChileAppointment(candidate.day, candidate.time)) return APPOINTMENT_FUTURE_ERROR;
  const db = await database();
  const twoWay = await import("@/app/calendar-two-way");
  await twoWay.ensureTwoWay();
  await ensureAttendance(db as never);
  let effective = candidate;
  if (excludeId) {
    const current = await db.prepare("SELECT patient_id, minutes, box_id, professional_id FROM appointments WHERE owner_id = ? AND id = ?").bind(ownerId, excludeId)
      .first<{ patient_id: number | null; minutes: number | null; box_id: number | null; professional_id: number | null }>();
    if (current) effective = {
      ...candidate,
      patientId: candidate.patientId ?? current.patient_id,
      minutes: candidate.minutes ?? current.minutes,
      boxId: candidate.boxId === undefined ? current.box_id : candidate.boxId,
      professionalId: candidate.professionalId === undefined ? current.professional_id : candidate.professionalId,
    };
  }
  const { results } = await db.prepare("SELECT a.id, a.patient_id, a.time, a.minutes, a.box_id, a.professional_id, a.reason, aa.status FROM appointments a LEFT JOIN appointment_attendance aa ON aa.owner_id = a.owner_id AND aa.source = 'app' AND aa.ref_id = a.id WHERE a.owner_id = ? AND a.day = ? AND (? IS NULL OR a.id <> ?) ORDER BY a.time LIMIT 5000")
    .bind(ownerId, candidate.day, excludeId ?? null, excludeId ?? null).all<ExistingAppointment>();
  const blockConflict = await validateAgendaBlockBooking(ownerId, effective);
  if (blockConflict) return blockConflict;
  const appointmentConflict = appointmentConflictMessage(effective, results);
  if (appointmentConflict) return appointmentConflict;

  const { chileLocalToIso } = await import("@/lib/appointment-events");
  const next = new Date(`${candidate.day}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const from = chileLocalToIso(candidate.day, "00:00"), to = chileLocalToIso(next.toISOString().slice(0, 10), "00:00");
  if (!from || !to) return null;
  const calendarRows = (await db.prepare("SELECT ce.id, ce.patient_id, ce.title, ce.start_at, ce.end_at, p.name AS patient_name FROM calendar_events ce LEFT JOIN patients p ON p.id = ce.patient_id AND p.owner_id = ce.owner_id LEFT JOIN appointment_google_events g ON g.owner_id = ce.owner_id AND g.calendar_id = ce.calendar_id AND g.event_id = ce.google_event_id WHERE ce.owner_id = ? AND ce.all_day = 0 AND ce.status <> 'cancelled' AND ce.start_at >= ? AND ce.start_at < ? AND (? IS NULL OR g.appointment_id IS NULL OR g.appointment_id <> ?) LIMIT 1000")
    .bind(ownerId, from, to, excludeId ?? null, excludeId ?? null).all<{ id: number; patient_id: number | null; title: string; start_at: string; end_at: string; patient_name: string | null }>().catch(() => ({ results: [] as { id: number; patient_id: number | null; title: string; start_at: string; end_at: string; patient_name: string | null }[] }))).results;
  const patientName = effective.patientId === null ? "" : (await db.prepare("SELECT name FROM patients WHERE id = ? AND owner_id = ?").bind(effective.patientId, ownerId).first<{ name: string }>())?.name ?? "";
  const candidateStart = effective.time.split(":").map(Number).reduce((h, m) => h * 60 + m, 0);
  const candidateEnd = candidateStart + Math.max(5, Number(effective.minutes) || 30);
  for (const event of calendarRows) {
    const when = chileDayTime(event.start_at);
    if (!when || when.day !== effective.day) continue;
    const samePatient = effective.patientId !== null && event.patient_id === effective.patientId;
    const prefix = event.patient_name ? fold(event.patient_name) : fold(patientName);
    const title = fold(event.title);
    const eventReason = prefix && title.startsWith(prefix) ? event.title.slice((event.patient_name ?? patientName).length).replace(/^\s*[·-]\s*/, "") : event.title;
    const sameAppointmentTitle = patientName && normalizedAppointmentText(event.title) === normalizedAppointmentText(`${patientName} · ${effective.reason}`);
    if (effective.oncePerDay && ((samePatient && normalizedAppointmentText(eventReason) === normalizedAppointmentText(effective.reason)) || sameAppointmentTitle)) return "Este paciente ya tiene una cita con el mismo motivo ese día.";
    const eventStart = Number(when.time.slice(0, 2)) * 60 + Number(when.time.slice(3));
    const eventMinutes = Math.max(5, Math.round((Date.parse(event.end_at) - Date.parse(event.start_at)) / 60000) || 30);
    if (candidateStart < eventStart + eventMinutes && eventStart < candidateEnd && (samePatient || sameAppointmentTitle)) return "Este paciente ya tiene otra cita en ese horario.";
  }
  return null;
}

export type BoxAppointment = {
  key: string; source: "app" | "cal"; id: number; patientId: number | null; patientName: string; phone: string; day: string; start: string; minutes: number;
  reason: string; boxId: number | null; professional: string; professionalId: number | null; professionalColor: string | null; status: AttendanceStatus; google: boolean; needsPatient: boolean;
  /** El paciente avisó (correo o enlace de WhatsApp) que no asistirá; la cita sigue en la agenda hasta que el equipo decida. */
  declined?: boolean;
  googleCalendarKey?: string;
  googleEventKey?: string;
  /** Cita de la app enlazada a un evento de Google: id de ese evento (las confirmaciones y estrellas pueden estar en él). */
  calendarEventId?: number | null;
  /** Evento de Google que en vivo tiene otra hora que la importada: lo registrado para la hora anterior (respuesta, correo) no vale. */
  movedSinceImport?: boolean;
  /** Horas del ciclo (ISO): llegó a la sala de espera, pasó a box, terminó. */
  arrivedAt: string | null; inBoxAt: string | null; doneAt: string | null;
};

/** Citas de la app (con su box y estado) y eventos de Google que no son citas de la app (van a «Sin box»), entre from y to. */
/** Lectura histórica por ficha, sin los límites de filas de la agenda semanal ni búsqueda por nombre. */
export async function lastPatientVisit(ownerId: string, patientId: number) {
  const { lastVisit } = await import("@/lib/niza-last-visit");
  const db = await database();
  await ensureAttendance(db as never);
  const [rows, answers, mail] = await Promise.all([
    db.prepare(`SELECT a.patient_id AS patientId, a.day, a.time, NULL AS instant,
      COALESCE(aa.status, ca.status) AS status, ce.status='cancelled' AS cancelled,
      a.id AS appId, ce.id AS calendarId
      FROM appointments a
      LEFT JOIN appointment_google_events g ON g.owner_id=a.owner_id AND g.appointment_id=a.id
      LEFT JOIN calendar_events ce ON ce.owner_id=g.owner_id AND ce.calendar_id=g.calendar_id AND ce.google_event_id=g.event_id
      LEFT JOIN appointment_attendance aa ON aa.owner_id=a.owner_id AND aa.source='app' AND aa.ref_id=a.id
      LEFT JOIN appointment_attendance ca ON ca.owner_id=a.owner_id AND ca.source='cal' AND ca.ref_id=ce.id
      WHERE a.owner_id=? AND a.patient_id=?
      UNION ALL
      SELECT ce.patient_id, NULL, NULL, ce.start_at, ca.status, ce.status='cancelled', NULL, ce.id
      FROM calendar_events ce
      LEFT JOIN appointment_attendance ca ON ca.owner_id=ce.owner_id AND ca.source='cal' AND ca.ref_id=ce.id
      WHERE ce.owner_id=? AND ce.patient_id=? AND ce.all_day=0 AND COALESCE(ce.needs_patient,0)=0
      AND NOT EXISTS (SELECT 1 FROM appointment_google_events g WHERE g.owner_id=ce.owner_id
        AND g.calendar_id=ce.calendar_id AND g.event_id=ce.google_event_id)`)
      .bind(ownerId, patientId, ownerId, patientId).all<import("@/lib/niza-last-visit").VisitRow>(),
    import("@/app/whatsapp-answers-db").then(m => m.loadWhatsAppAnswers(ownerId)),
    import("@/app/appointment-mail-db").then(m => m.declinedEvents(ownerId)),
  ]);
  return lastVisit(rows.results, patientId, new Set([...answers.declined, ...mail]), new Date().toISOString());
}

export async function loadBoxAppointments(ownerId: string, from: string, to: string): Promise<BoxAppointment[]> {
  const db = await database();
  // La asistencia, los tiempos y las dos fuentes de rechazo son lecturas independientes.
  const [attendance,times,waDeclined,mailDeclined] = await Promise.all([
    ensureAttendance(db as never).then(()=>db.prepare("SELECT source, ref_id, status FROM appointment_attendance WHERE owner_id = ?").bind(ownerId).all<{ source: string; ref_id: number; status: string }>()),
    import("@/app/cycle-db").then(m=>m.loadCycleTimes(ownerId)),
    import("@/app/whatsapp-answers-db").then(m => m.loadWhatsAppAnswers(ownerId)).then(a => a.declined).catch(() => [] as number[]),
    import("@/app/appointment-mail-db").then(m => m.declinedEvents(ownerId)).catch(() => [] as number[]),
  ]);
  const statuses = new Map<string, AttendanceStatus>();
  for (const row of attendance.results)
    if (isAttendanceStatus(row.status)) statuses.set(`${row.source}:${row.ref_id}`, row.status);
  const timesFor = (...keys: string[]) => { for (const key of keys) { const t = times.get(key); if (t) return t; } return { arrivedAt: null, inBoxAt: null, doneAt: null }; };
  type AppRow = { id: number; patient_id: number | null; day: string; time: string; reason: string; minutes: number | null; box_id: number | null; professional: string | null; professional_id: number | null; pro_name: string | null; pro_color: string | null; name: string | null; phone: string | null; cal_id: number | null; cal_status: string | null };
  let linked = true;
  let appRows: AppRow[];
  try {
    appRows = (await db.prepare("SELECT a.id, a.patient_id, a.day, a.time, a.reason, a.minutes, a.box_id, a.professional, a.professional_id, pr.name AS pro_name, pr.color AS pro_color, p.name, p.phone, ce.id AS cal_id, ce.status AS cal_status FROM appointments a LEFT JOIN patients p ON p.id = a.patient_id AND p.owner_id = a.owner_id LEFT JOIN professionals pr ON pr.id = a.professional_id AND pr.owner_id = a.owner_id LEFT JOIN appointment_google_events g ON g.owner_id = a.owner_id AND g.appointment_id = a.id LEFT JOIN calendar_events ce ON ce.owner_id = a.owner_id AND ce.calendar_id = g.calendar_id AND ce.google_event_id = g.event_id WHERE a.owner_id = ? AND a.day >= ? AND a.day <= ? ORDER BY a.day, a.time LIMIT 1000")
      .bind(ownerId, from, to).all<AppRow>()).results;
  } catch { // sin conexión a Google nunca: no existen las tablas de enlace
    linked = false;
    appRows = (await db.prepare("SELECT a.id, a.patient_id, a.day, a.time, a.reason, a.minutes, a.box_id, a.professional, a.professional_id, pr.name AS pro_name, pr.color AS pro_color, p.name, p.phone, NULL AS cal_id, NULL AS cal_status FROM appointments a LEFT JOIN patients p ON p.id = a.patient_id AND p.owner_id = a.owner_id LEFT JOIN professionals pr ON pr.id = a.professional_id AND pr.owner_id = a.owner_id WHERE a.owner_id = ? AND a.day >= ? AND a.day <= ? ORDER BY a.day, a.time LIMIT 1000")
      .bind(ownerId, from, to).all<AppRow>()).results;
  }
  const releasedStatuses = new Set(["cancelada", "reagendada"]);
  appRows.sort((a, b) => a.day.localeCompare(b.day) || Number(releasedStatuses.has(statuses.get(`app:${a.id}`) ?? "")) - Number(releasedStatuses.has(statuses.get(`app:${b.id}`) ?? "")) || a.time.localeCompare(b.time));
  const declined = new Set<number>([...waDeclined,...mailDeclined]);
  const out: BoxAppointment[] = [];
  const seen = new Set<string>();
  const seenNativeIds = new Set<number>();
  for (const r of appRows) {
    if (seenNativeIds.has(r.id)) continue;
    seenNativeIds.add(r.id);
    const status = statuses.get(`app:${r.id}`) ?? (r.cal_id ? statuses.get(`cal:${r.cal_id}`) : undefined) ?? (r.cal_status === "cancelled" ? "cancelada" : "agendada");
    out.push({ key: `app:${r.id}`, source: "app", id: r.id, patientId: r.patient_id, patientName: r.name ?? "Paciente", phone: r.phone ?? "", day: r.day, start: r.time, minutes: r.minutes && r.minutes > 0 ? r.minutes : 30, reason: r.reason, boxId: r.box_id ?? null, professional: r.pro_name ?? r.professional ?? "", professionalId: r.professional_id ?? null, professionalColor: r.pro_color ?? null, status, google: Boolean(r.cal_id), needsPatient: false, declined: declined.has(-r.id) || (r.cal_id !== null && declined.has(r.cal_id)), calendarEventId: r.cal_id ?? null, ...timesFor(`app:${r.id}`, ...(r.cal_id ? [`cal:${r.cal_id}`] : [])) });
    if (!releasedStatuses.has(status)) seen.add(`${r.patient_id}|${r.day}|${r.time}`);
  }
  if (!linked) return out;
  // Eventos de Google sin cita en la app (p. ej. «Sin paciente – asignar»): se ven en «Sin box».
  const fromIso = new Date(Date.parse(from + "T00:00:00Z") - 86400000).toISOString();
  const toIso = new Date(Date.parse(to + "T00:00:00Z") + 2 * 86400000).toISOString();
  type CalRow = { id: number; calendar_id: string; google_event_id: string; title: string; start_at: string; end_at: string; status: string; patient_id: number | null; needs_patient: number | null; name: string | null; phone: string | null };
  const calRows = (await db.prepare("SELECT ce.id, ce.calendar_id, ce.google_event_id, ce.title, ce.start_at, ce.end_at, ce.status, ce.patient_id, ce.needs_patient, p.name, p.phone FROM calendar_events ce LEFT JOIN patients p ON p.id = ce.patient_id AND p.owner_id = ce.owner_id LEFT JOIN appointment_google_events g ON g.owner_id = ce.owner_id AND g.calendar_id = ce.calendar_id AND g.event_id = ce.google_event_id WHERE ce.owner_id = ? AND ce.all_day = 0 AND ce.start_at >= ? AND ce.start_at < ? AND g.appointment_id IS NULL ORDER BY ce.start_at LIMIT 500")
    .bind(ownerId, fromIso, toIso).all<CalRow>().catch(() => ({ results: [] as CalRow[] }))).results;
  for (const r of calRows) {
    const when = chileDayTime(r.start_at);
    if (!when || when.day < from || when.day > to) continue;
    if (r.status === "cancelled" && !statuses.has(`cal:${r.id}`)) continue;
    if (r.patient_id !== null && seen.has(`${r.patient_id}|${when.day}|${when.time}`)) continue;
    const minutes = Math.max(15, Math.round((Date.parse(r.end_at) - Date.parse(r.start_at)) / 60000) || 30);
    out.push({ key: `cal:${r.id}`, source: "cal", id: r.id, googleCalendarKey: r.calendar_id, googleEventKey: r.google_event_id, patientId: r.patient_id, patientName: r.name ?? r.title, phone: r.phone ?? "", day: when.day, start: when.time, minutes, reason: r.name ? r.title : "", boxId: null, professional: "", professionalId: null, professionalColor: null, status: statuses.get(`cal:${r.id}`) ?? "agendada", google: true, needsPatient: r.needs_patient === 1, declined: declined.has(r.id), ...timesFor(`cal:${r.id}`) });
  }
  return out;
}

/** Estado desde la tarjeta: se guarda en la cita de la app y en su evento de Google enlazado (Dashboard y agenda semanal lo ven igual). */
export async function setBoxStatus(ownerId: string, source: "app" | "cal", id: number, status: AttendanceStatus): Promise<boolean> {
  const { setAttendance } = await import("@/app/attendance-db");
  if (!(await setAttendance(ownerId, source, id, status))) return false;
  if (source === "app") {
    const db = await database();
    const linked = await db.prepare("SELECT ce.id FROM appointment_google_events g JOIN calendar_events ce ON ce.owner_id = g.owner_id AND ce.calendar_id = g.calendar_id AND ce.google_event_id = g.event_id WHERE g.owner_id = ? AND g.appointment_id = ?").bind(ownerId, id).first<{ id: number }>().catch(() => null);
    if (linked) await setAttendance(ownerId, "cal", linked.id, status).catch(() => false);
  }
  return true;
}

type NewAppointment = { patientId?: unknown; newPatient?: { name?: unknown; phone?: unknown; rut?: unknown }; day: unknown; time: unknown; minutes?: unknown; boxId?: unknown; reason?: unknown; professionalId?: unknown };
/** «Detalle cita»: nueva cita en un box (con paciente existente o nuevo); se escribe en Google con el box en «lugar». */
export async function createBoxAppointment(ownerId: string, input: NewAppointment, seed: OwnerSeed): Promise<{ ok: true; appointment: BoxAppointment; calendar: string } | { ok: false; error: string }> {
  const db = await database();
  if (!isIsoDay(input.day) || !isClock(input.time)) return { ok: false, error: "Revisa la fecha y la hora." };
  const day = String(input.day), time = String(input.time);
  const minutes = isAppointmentMinutes(input.minutes) ? Number(input.minutes) : 30;
  const boxes = await listBoxes(ownerId);
  const boxId = input.boxId === null || input.boxId === undefined || input.boxId === "" ? null : Number(input.boxId);
  const box: TreatmentBox | undefined = boxId === null ? undefined : boxes.find(b => b.id === boxId && b.enabled);
  if (boxId !== null && !box) return { ok: false, error: "Ese box no está disponible." };

  let patient: { id: number | null; name: string; phone: string };
  if (input.newPatient) {
    const name = text(input.newPatient.name, 120);
    if (name.length < 3) return { ok: false, error: "Escribe el nombre del paciente nuevo." };
    patient = { id: null, name, phone: text(input.newPatient.phone, 30) };
  } else {
    const id = Number(input.patientId);
    const row = Number.isSafeInteger(id) && id > 0 ? await db.prepare("SELECT id, name, phone FROM patients WHERE id = ? AND owner_id = ?").bind(id, ownerId).first<{ id: number; name: string; phone: string }>() : null;
    if (!row) return { ok: false, error: "Elige un paciente o crea uno nuevo." };
    patient = row;
  }
  const reason = text(input.reason, 500) || "Atención";
  const pro = await pickProfessional(ownerId, input.professionalId, seed);
  if (!pro.ok) return pro;
  const conflict = await validateAppointmentBooking(ownerId, { patientId: patient.id, day, time, minutes, reason, boxId: box?.id ?? null, professionalId: pro.id });
  if (conflict) return { ok: false, error: conflict };

  if (patient.id === null) {
    const stamp = now();
    const row = await db.prepare("INSERT INTO patients (owner_id, name, phone, created_at, updated_at) VALUES (?, ?, ?, ?, ?) RETURNING id").bind(ownerId, patient.name, patient.phone, stamp, stamp).first<{ id: number }>();
    if (!row) return { ok: false, error: "No se pudo crear el paciente." };
    patient = { ...patient, id: row.id };
  }
  const professional = pro.name;
  const guard = agendaBlockWriteGuard(ownerId, { day, time, minutes, boxId, professionalId: pro.id });
  const row = await db.prepare(`INSERT INTO appointments (owner_id, patient_id, day, time, reason, created_at, minutes, box_id, professional, professional_id) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard.sql} RETURNING id`)
    .bind(ownerId, patient.id, day, time, reason, now(), minutes, box?.id ?? null, professional, pro.id, ...guard.params).first<{ id: number }>();
  if (!row) return { ok: false, error: AGENDA_BLOCK_RACE_ERROR };
  const { pushAppointmentToGoogle } = await import("@/app/drive-oauth");
  const calendar = await pushAppointmentToGoogle(ownerId, { id: row.id, day, time, reason, minutes, professional, ...(box ? { box: box.name } : {}) }, patient.name, patient.id ?? undefined).catch(() => "error" as const);
  return { ok: true, calendar, appointment: { key: `app:${row.id}`, source: "app", id: row.id, patientId: patient.id, patientName: patient.name, phone: patient.phone, day, start: time, minutes, reason, boxId: box?.id ?? null, professional, professionalId: pro.id, professionalColor: pro.color, status: "agendada", google: calendar === "ok", needsPatient: false, arrivedAt: null, inBoxAt: null, doneAt: null } };
}

/** Mover una cita de la app a otro box (y/u otra hora/duración). Si está en Google, se actualiza el evento (lugar incluido). */
export async function updateBoxAppointment(ownerId: string, id: number, change: { boxId?: unknown; time?: unknown; day?: unknown; minutes?: unknown; professionalId?: unknown }, options: { allowOverlap?: boolean; retain?: (task: Promise<unknown>) => void } = {}): Promise<{ ok: true } | { ok: false; error: string }> {
  const db = await database();
  const current = await db.prepare("SELECT id, patient_id, day, time, reason, minutes, box_id, professional_id FROM appointments WHERE id = ? AND owner_id = ?").bind(id, ownerId).first<{ id: number; patient_id: number | null; day: string; time: string; reason: string; minutes: number | null; box_id: number | null; professional_id: number | null }>();
  if (!current) return { ok: false, error: "Cita no encontrada." };
  let boxId = current.box_id;
  if (change.boxId !== undefined) {
    boxId = change.boxId === null || change.boxId === "" ? null : Number(change.boxId);
    if (boxId !== null && !(await listBoxes(ownerId)).some(b => b.id === boxId && b.enabled)) return { ok: false, error: "Ese box no está disponible." };
  }
  const day = change.day === undefined ? current.day : isIsoDay(change.day) ? change.day : null;
  const time = change.time === undefined ? current.time : isClock(change.time) ? change.time : null;
  if (!day || !time) return { ok: false, error: "Revisa la fecha y la hora." };
  const minutes = change.minutes === undefined ? current.minutes : isAppointmentMinutes(change.minutes) ? Number(change.minutes) : current.minutes;
  let professionalId: number | null = null, professional: string | null = null;
  if (change.professionalId !== undefined) {
    const id2 = Number(change.professionalId);
    const pro = Number.isSafeInteger(id2) && id2 > 0 ? await getProfessional(ownerId, id2) : null;
    if (!pro || !pro.active) return { ok: false, error: "Elige un profesional activo." };
    professionalId = pro.id; professional = pro.name;
  }
  const conflict = await validateAppointmentBooking(ownerId, {
    patientId: current.patient_id, day, time, minutes: minutes ?? 30, reason: current.reason, boxId,
    professionalId: change.professionalId === undefined ? current.professional_id : professionalId,
    ...(options.allowOverlap ? { allowOverlap: true } : {}),
  }, id);
  if (conflict) return { ok: false, error: conflict };
  const twoWay = await import("@/app/calendar-two-way");
  const link = await db.prepare("SELECT appointment_id FROM appointment_google_events WHERE owner_id = ? AND appointment_id = ?").bind(ownerId, id).first<{ appointment_id: number }>().catch(() => null);
  if (link) await twoWay.markAppChanged(ownerId, id).catch(() => undefined);
  const guard = agendaBlockWriteGuard(ownerId, { day, time, minutes, boxId, professionalId: professionalId ?? current.professional_id });
  const changed = await db.prepare(`UPDATE appointments SET box_id = ?, day = ?, time = ?, minutes = ?, professional_id = COALESCE(?, professional_id), professional = COALESCE(?, professional) WHERE id = ? AND owner_id = ? AND professional_id IS ? AND ${guard.sql} RETURNING id`).bind(boxId, day, time, minutes, professionalId, professional, id, ownerId, current.professional_id, ...guard.params).first<{ id: number }>();
  if (!changed) return { ok: false, error: AGENDA_BLOCK_RACE_ERROR };
  if (day !== current.day) {
    const { controlFollowsAppointment } = await import("@/app/followup-db");
    await controlFollowsAppointment(ownerId, id, { day }).catch(() => undefined);
  }
  if (link) {
    // Se escribe en Google a través de la cola: si falla, queda «pendiente de sincronizar» y se reintenta sola.
    await twoWay.enqueuePending(ownerId, id, "upsert", "cambio de box/hora").catch(() => undefined);
    const { processPendingWrites } = await import("@/app/drive-oauth");
    const job = processPendingWrites(ownerId).catch(() => undefined);
    // Con `retain` la cola ya quedó escrita: Google se actualiza después de responder.
    if (options.retain) options.retain(job); else await job;
  }
  return { ok: true };
}

/** Profesional elegido (activo y del espacio) o, si no se eligió, el por defecto (el dueño). */
async function pickProfessional(ownerId: string, value: unknown, seed: OwnerSeed): Promise<{ ok: true; id: number | null; name: string; color: string | null } | { ok: false; error: string }> {
  const id = Number(value);
  if (value !== undefined && value !== null && value !== "") {
    const pro = Number.isSafeInteger(id) && id > 0 ? await getProfessional(ownerId, id) : null;
    if (!pro || !pro.active) return { ok: false, error: "Elige un profesional activo." };
    return { ok: true, id: pro.id, name: pro.name, color: pro.color };
  }
  const fallback = await defaultProfessional(ownerId, seed);
  return { ok: true, id: fallback?.id ?? null, name: fallback?.name ?? seed.name, color: fallback?.color ?? null };
}
