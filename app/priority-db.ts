import { ensureAttendance } from "@/app/attendance-db";
import { ensureTwoWay } from "@/app/calendar-two-way";
import { chileDayTime } from "@/lib/calendar-two-way";
import { chileDay } from "@/lib/chile-day";
import { cleanRemindDays, cleanRepeatEvery, type PriorityItem } from "@/lib/priority";

/**
 * Citas prioritarias (todo filtra por owner_id). Misma clave que la asistencia: `source` «app» (appointments.id) o
 * «cal» (calendar_events.id). Una cita de la ficha escrita en Google se guarda siempre como «app», que sigue a la
 * cita aunque cambie de día; en la agenda se reconoce también por el id de su evento. Un evento movido a otro
 * calendario de Google queda en otra fila con el mismo `google_event_id`: todas son la misma cita.
 */
export const PRIORITY_DDL = "CREATE TABLE IF NOT EXISTS appointment_priorities (owner_id TEXT NOT NULL, source TEXT NOT NULL, ref_id INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', remind_days INTEGER NOT NULL, ready_at TEXT, updated_at TEXT NOT NULL, repeat_every INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (owner_id, source, ref_id))";

/** Tabla creada antes de la repetición (en producción la columna la pone la migración 0057). */
export const PRIORITY_REPEAT = "ALTER TABLE appointment_priorities ADD COLUMN repeat_every INTEGER NOT NULL DEFAULT 0";

/** Para encontrar las otras filas del mismo evento sin recorrer toda la agenda. */
export const PRIORITY_INDEX = "CREATE INDEX IF NOT EXISTS calendar_events_owner_event_idx ON calendar_events (owner_id, google_event_id)";

let ready: Promise<unknown> | null = null;
async function database() {
  const db = await ensureTwoWay();
  await ensureAttendance(db);
  ready ??= (async () => { await db.prepare(PRIORITY_DDL).run(); await db.prepare(PRIORITY_REPEAT).run().catch(() => undefined); await db.prepare(PRIORITY_INDEX).run(); })().catch(cause => { ready = null; throw cause; });
  await ready;
  return db;
}
type Db = Awaited<ReturnType<typeof database>>;
type Key = { source: "app" | "cal"; refId: number };

/** Las claves de una cita de la agenda (la primera es la que se guarda); vacío si no es del espacio. */
async function keysFor(db: Db, ownerId: string, eventId: number): Promise<Key[]> {
  let appId: number | null = null, calId: number | null = null, googleId: string | null = null;
  if (eventId < 0) {
    const own = await db.prepare("SELECT a.id AS id, l.event_id AS google FROM appointments a LEFT JOIN appointment_google_events l ON l.owner_id = a.owner_id AND l.appointment_id = a.id WHERE a.owner_id = ? AND a.id = ?").bind(ownerId, -eventId).first<{ id: number; google: string | null }>();
    if (!own) return [];
    appId = own.id; googleId = own.google;
  } else {
    const own = await db.prepare("SELECT id, google_event_id AS google FROM calendar_events WHERE owner_id = ? AND id = ?").bind(ownerId, eventId).first<{ id: number; google: string }>();
    if (!own) return [];
    calId = own.id; googleId = own.google;
    appId = (await db.prepare("SELECT a.id AS id FROM appointment_google_events l JOIN appointments a ON a.owner_id = l.owner_id AND a.id = l.appointment_id WHERE l.owner_id = ? AND l.event_id = ?").bind(ownerId, googleId).first<{ id: number }>())?.id ?? null;
  }
  const rows = googleId ? (await db.prepare("SELECT id FROM calendar_events WHERE owner_id = ? AND google_event_id = ? ORDER BY status = 'cancelled', imported_at DESC").bind(ownerId, googleId).all<{ id: number }>()).results : [];
  const calIds = [...new Set([...(calId ? [calId] : []), ...rows.map(row => row.id)])];
  return [...(appId ? [{ source: "app" as const, refId: appId }] : []), ...calIds.map(refId => ({ source: "cal" as const, refId }))];
}

const remove = (db: Db, ownerId: string, key: Key) => db.prepare("DELETE FROM appointment_priorities WHERE owner_id = ? AND source = ? AND ref_id = ?").bind(ownerId, key.source, key.refId).run();

/** Marca (o cambia) una cita como prioritaria. Conserva el «listo» solo si lo que hay que asegurar no cambió. */
export async function savePriority(ownerId: string, eventId: number, input: { note: string; remindDays: unknown; repeatEvery?: unknown }): Promise<boolean> {
  const db = await database();
  const keys = await keysFor(db, ownerId, eventId);
  if (!keys.length) return false;
  const [target, ...others] = keys;
  // Sin nota propia se recuerda el motivo de la cita: se compara lo que se ve, no lo guardado.
  const reason = target.source === "app" ? (await db.prepare("SELECT reason FROM appointments WHERE owner_id = ? AND id = ?").bind(ownerId, target.refId).first<{ reason: string }>())?.reason ?? "" : "";
  let done: string | null = null;
  for (const key of keys) {
    const previous = await db.prepare("SELECT note, ready_at FROM appointment_priorities WHERE owner_id = ? AND source = ? AND ref_id = ?").bind(ownerId, key.source, key.refId).first<{ note: string; ready_at: string | null }>();
    if (previous?.ready_at && (previous.note || reason) === (input.note || reason)) done = previous.ready_at;
  }
  // Primero se guarda y después se limpian las claves repetidas: un corte a medias nunca pierde la estrella.
  await db.prepare("INSERT INTO appointment_priorities (owner_id, source, ref_id, note, remind_days, ready_at, updated_at, repeat_every) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_id, source, ref_id) DO UPDATE SET note = excluded.note, remind_days = excluded.remind_days, ready_at = excluded.ready_at, updated_at = excluded.updated_at, repeat_every = excluded.repeat_every")
    .bind(ownerId, target.source, target.refId, input.note, cleanRemindDays(input.remindDays), done, new Date().toISOString(), cleanRepeatEvery(input.repeatEvery)).run();
  for (const key of others) await remove(db, ownerId, key);
  return true;
}

export async function setPriorityReady(ownerId: string, eventId: number, ready: boolean): Promise<boolean> {
  const db = await database();
  const keys = await keysFor(db, ownerId, eventId);
  const stamp = new Date().toISOString();
  for (const key of keys) await db.prepare("UPDATE appointment_priorities SET ready_at = ?, updated_at = ? WHERE owner_id = ? AND source = ? AND ref_id = ?").bind(ready ? stamp : null, stamp, ownerId, key.source, key.refId).run();
  return keys.length > 0;
}

export async function removePriority(ownerId: string, eventId: number): Promise<boolean> {
  const db = await database();
  const keys = await keysFor(db, ownerId, eventId);
  for (const key of keys) await remove(db, ownerId, key);
  return keys.length > 0;
}

const MAILS_DDL = "CREATE TABLE IF NOT EXISTS appointment_priority_mails (owner_id TEXT NOT NULL, event_id INTEGER NOT NULL, day TEXT NOT NULL, remind_days INTEGER NOT NULL, sent_at TEXT NOT NULL, PRIMARY KEY (owner_id, event_id, day, remind_days))";
async function mailsTable() {
  const db = await database();
  await db.prepare(MAILS_DDL).run();
  return db;
}

/** Espacios con alguna cita marcada. */
export async function priorityOwners(): Promise<string[]> {
  const db = await database();
  return (await db.prepare("SELECT DISTINCT owner_id FROM appointment_priorities").bind().all<{ owner_id: string }>()).results.map(row => row.owner_id);
}

/** Avisos por correo ya enviados, como `priorityMailKey`. */
export async function sentPriorityMails(ownerId: string): Promise<Map<string, string>> {
  const db = await mailsTable();
  const rows = (await db.prepare("SELECT event_id, day, remind_days, sent_at FROM appointment_priority_mails WHERE owner_id = ?").bind(ownerId).all<{ event_id: number; day: string; remind_days: number; sent_at: string }>()).results;
  return new Map(rows.map(row => [`${row.event_id}|${row.day}|${row.remind_days}`, chileDay(row.sent_at)]));
}

export async function notePriorityMails(ownerId: string, items: PriorityItem[], now = new Date()) {
  const db = await mailsTable();
  for (const item of items) await db.prepare("INSERT INTO appointment_priority_mails (owner_id, event_id, day, remind_days, sent_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(owner_id, event_id, day, remind_days) DO UPDATE SET sent_at = excluded.sent_at").bind(ownerId, item.eventId, item.day, item.remindDays, now.toISOString()).run();
}

/** Estados que cierran el aviso. «Reagendada» no: la misma cita suele moverse de día y hay que seguir avisando. */
const CLOSED = "('atendida', 'inasistida', 'cancelada')";
const open = (app: string, cal: string) => `NOT EXISTS (SELECT 1 FROM appointment_attendance t WHERE t.owner_id = p.owner_id AND t.status IN ${CLOSED} AND ((t.source = 'app' AND t.ref_id = ${app}) OR (t.source = 'cal' AND t.ref_id = ${cal})))`;

type AppRow = { app_id: number; cal_id: number | null; note: string; remind_days: number; repeat_every: number; ready_at: string | null; day: string; time: string; reason: string; patient_id: number; name: string | null };
type CalRow = { mark_id: number; cal_id: number; note: string; remind_days: number; repeat_every: number; ready_at: string | null; title: string; start_at: string; patient_id: number | null; name: string | null; app_id: number | null; day: string | null; time: string | null; reason: string | null; app_patient: number | null; app_name: string | null };

/** Prioritarias de hoy en adelante que siguen en pie, ordenadas por fecha. Dos consultas, haya las marcas que haya. */
export async function listPriorities(ownerId: string, today: string): Promise<PriorityItem[]> {
  const db = await database();
  const fromApp = (await db.prepare(`SELECT a.id AS app_id, e.id AS cal_id, p.note, p.remind_days, p.repeat_every, p.ready_at, a.day, a.time, a.reason, a.patient_id, pt.name
    FROM appointment_priorities p
    JOIN appointments a ON a.owner_id = p.owner_id AND a.id = p.ref_id
    LEFT JOIN patients pt ON pt.id = a.patient_id AND pt.owner_id = a.owner_id
    LEFT JOIN appointment_google_events l ON l.owner_id = a.owner_id AND l.appointment_id = a.id
    LEFT JOIN calendar_events e ON e.owner_id = l.owner_id AND e.calendar_id = l.calendar_id AND e.google_event_id = l.event_id
    WHERE p.owner_id = ? AND p.source = 'app' AND a.day >= ? AND ${open("a.id", "e.id")}`).bind(ownerId, today).all<AppRow>()).results;
  // Marcas puestas en un evento de Google: se sigue la fila vigente del evento y, si ya tiene ficha, su cita.
  const fromCal = (await db.prepare(`SELECT p.ref_id AS mark_id, c.id AS cal_id, p.note, p.remind_days, p.repeat_every, p.ready_at, c.title, c.start_at, c.patient_id, pt.name,
      a.id AS app_id, a.day, a.time, a.reason, a.patient_id AS app_patient, apt.name AS app_name
    FROM appointment_priorities p
    JOIN calendar_events m ON m.owner_id = p.owner_id AND m.id = p.ref_id
    JOIN calendar_events c ON c.owner_id = m.owner_id AND c.google_event_id = m.google_event_id
    LEFT JOIN patients pt ON pt.id = c.patient_id AND pt.owner_id = c.owner_id
    LEFT JOIN appointment_google_events l ON l.owner_id = c.owner_id AND l.calendar_id = c.calendar_id AND l.event_id = c.google_event_id
    LEFT JOIN appointments a ON a.owner_id = l.owner_id AND a.id = l.appointment_id
    LEFT JOIN patients apt ON apt.id = a.patient_id AND apt.owner_id = a.owner_id
    WHERE p.owner_id = ? AND p.source = 'cal' AND (a.day >= ? OR (a.id IS NULL AND c.status <> 'cancelled' AND c.start_at >= ?))
      AND ${open("a.id", "c.id")} AND ${open("a.id", "m.id")}
    ORDER BY a.id IS NULL, c.status = 'cancelled', c.imported_at DESC`).bind(ownerId, today, today).all<CalRow>()).results;

  const items: PriorityItem[] = [];
  const seen = new Set<string>();
  const add = (keys: string[], eventIds: number[], rest: Omit<PriorityItem, "eventId" | "eventIds">) => {
    if (keys.some(key => seen.has(key))) return;
    keys.forEach(key => seen.add(key));
    items.push({ eventId: eventIds[0], eventIds, ...rest });
  };
  for (const row of fromApp)
    add([`app:${row.app_id}`], [-row.app_id, ...(row.cal_id ? [row.cal_id] : [])], { day: row.day, time: row.time, who: row.name || "Paciente", patientId: row.patient_id, reason: row.reason, note: row.note, remindDays: row.remind_days, repeatEvery: row.repeat_every, readyAt: row.ready_at });
  for (const row of fromCal) {
    const mark = { note: row.note, remindDays: row.remind_days, repeatEvery: row.repeat_every, readyAt: row.ready_at };
    if (row.app_id) add([`mark:${row.mark_id}`, `app:${row.app_id}`], [-row.app_id, row.cal_id], { day: row.day!, time: row.time!, who: row.app_name || "Paciente", patientId: row.app_patient, reason: row.reason ?? "", ...mark });
    else {
      const when = chileDayTime(row.start_at);
      if (when && when.day >= today) add([`mark:${row.mark_id}`, `cal:${row.cal_id}`], [row.cal_id], { ...when, who: row.name || row.title, patientId: row.patient_id, reason: "", ...mark });
    }
  }
  return items.sort((a, b) => `${a.day} ${a.time}`.localeCompare(`${b.day} ${b.time}`));
}
