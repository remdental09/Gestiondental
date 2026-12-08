import { ensureAttendance } from "@/app/attendance-db";
import { ensureTwoWay } from "@/app/calendar-two-way";
import { chileDayTime } from "@/lib/calendar-two-way";
import { cleanRemindDays, type PriorityItem } from "@/lib/priority";

/**
 * Citas prioritarias (todo filtra por owner_id). Misma clave que la asistencia: `source` «app» (appointments.id) o
 * «cal» (calendar_events.id). Una cita de la ficha escrita en Google se guarda siempre como «app», que sigue a la
 * cita aunque cambie de día; en la agenda se reconoce también por el id de su evento.
 */
export const PRIORITY_DDL = "CREATE TABLE IF NOT EXISTS appointment_priorities (owner_id TEXT NOT NULL, source TEXT NOT NULL, ref_id INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', remind_days INTEGER NOT NULL, ready_at TEXT, updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, source, ref_id))";

async function database() {
  const db = await ensureTwoWay();
  await ensureAttendance(db);
  await db.prepare(PRIORITY_DDL).run();
  return db;
}
type Db = Awaited<ReturnType<typeof database>>;
type Key = { source: "app" | "cal"; refId: number };

const LINKED = "FROM appointment_google_events l JOIN calendar_events e ON e.owner_id = l.owner_id AND e.calendar_id = l.calendar_id AND e.google_event_id = l.event_id";

/** Las claves de una cita de la agenda (la primera es la que se guarda); vacío si no es del espacio. */
async function keysFor(db: Db, ownerId: string, eventId: number): Promise<Key[]> {
  let appId: number | null = null, calId: number | null = null;
  if (eventId < 0) {
    const own = await db.prepare("SELECT id FROM appointments WHERE owner_id = ? AND id = ?").bind(ownerId, -eventId).first<{ id: number }>();
    if (!own) return [];
    appId = own.id;
    calId = (await db.prepare(`SELECT e.id AS id ${LINKED} WHERE l.owner_id = ? AND l.appointment_id = ?`).bind(ownerId, appId).first<{ id: number }>())?.id ?? null;
  } else {
    const own = await db.prepare("SELECT id FROM calendar_events WHERE owner_id = ? AND id = ?").bind(ownerId, eventId).first<{ id: number }>();
    if (!own) return [];
    calId = own.id;
    appId = (await db.prepare(`SELECT a.id AS id ${LINKED} JOIN appointments a ON a.owner_id = l.owner_id AND a.id = l.appointment_id WHERE e.owner_id = ? AND e.id = ?`).bind(ownerId, calId).first<{ id: number }>())?.id ?? null;
  }
  return [...(appId ? [{ source: "app" as const, refId: appId }] : []), ...(calId ? [{ source: "cal" as const, refId: calId }] : [])];
}

const remove = (db: Db, ownerId: string, key: Key) => db.prepare("DELETE FROM appointment_priorities WHERE owner_id = ? AND source = ? AND ref_id = ?").bind(ownerId, key.source, key.refId).run();

/** Marca (o cambia) una cita como prioritaria. Conserva el «listo» solo si lo que hay que asegurar no cambió. */
export async function savePriority(ownerId: string, eventId: number, input: { note: string; remindDays: unknown }): Promise<boolean> {
  const db = await database();
  const keys = await keysFor(db, ownerId, eventId);
  if (!keys.length) return false;
  let ready: string | null = null;
  for (const key of keys) {
    const previous = await db.prepare("SELECT note, ready_at FROM appointment_priorities WHERE owner_id = ? AND source = ? AND ref_id = ?").bind(ownerId, key.source, key.refId).first<{ note: string; ready_at: string | null }>();
    if (previous?.ready_at && previous.note === input.note) ready = previous.ready_at;
    await remove(db, ownerId, key);
  }
  await db.prepare("INSERT INTO appointment_priorities (owner_id, source, ref_id, note, remind_days, ready_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(ownerId, keys[0].source, keys[0].refId, input.note, cleanRemindDays(input.remindDays), ready, new Date().toISOString()).run();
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

const CLOSED = new Set(["atendida", "inasistida", "cancelada", "reagendada"]);
type Row = { source: string; ref_id: number; note: string; remind_days: number; ready_at: string | null };

/** Prioritarias de hoy en adelante que siguen en pie, ordenadas por fecha. */
export async function listPriorities(ownerId: string, today: string): Promise<PriorityItem[]> {
  const db = await database();
  const { results } = await db.prepare("SELECT source, ref_id, note, remind_days, ready_at FROM appointment_priorities WHERE owner_id = ?").bind(ownerId).all<Row>();
  const items: PriorityItem[] = [];
  for (const row of results) {
    const keys = await keysFor(db, ownerId, row.source === "app" ? -row.ref_id : row.ref_id);
    if (!keys.length) continue; // la cita se borró
    let closed = false;
    for (const key of keys) {
      const status = await db.prepare("SELECT status FROM appointment_attendance WHERE owner_id = ? AND source = ? AND ref_id = ?").bind(ownerId, key.source, key.refId).first<{ status: string }>();
      if (status && CLOSED.has(status.status)) closed = true;
    }
    if (closed) continue;
    const app = keys.find(key => key.source === "app"), cal = keys.find(key => key.source === "cal");
    let when: { day: string; time: string } | null = null, who = "", reason = "", patientId: number | null = null;
    if (app) {
      const found = await db.prepare("SELECT a.day, a.time, a.reason, a.patient_id, p.name FROM appointments a LEFT JOIN patients p ON p.id = a.patient_id AND p.owner_id = a.owner_id WHERE a.owner_id = ? AND a.id = ?").bind(ownerId, app.refId).first<{ day: string; time: string; reason: string; patient_id: number; name: string | null }>();
      if (found) { when = { day: found.day, time: found.time }; who = found.name || "Paciente"; reason = found.reason; patientId = found.patient_id; }
    } else if (cal) {
      const found = await db.prepare("SELECT e.title, e.start_at, e.status, e.patient_id, p.name FROM calendar_events e LEFT JOIN patients p ON p.id = e.patient_id AND p.owner_id = e.owner_id WHERE e.owner_id = ? AND e.id = ?").bind(ownerId, cal.refId).first<{ title: string; start_at: string; status: string; patient_id: number | null; name: string | null }>();
      if (found && found.status !== "cancelled") { when = chileDayTime(found.start_at); who = found.name || found.title; patientId = found.patient_id; }
    }
    if (!when || when.day < today) continue;
    const eventIds = [...(app ? [-app.refId] : []), ...(cal ? [cal.refId] : [])];
    items.push({ eventId: eventIds[0], eventIds, ...when, who, patientId, reason, note: row.note, remindDays: row.remind_days, readyAt: row.ready_at });
  }
  return items.sort((a, b) => `${a.day} ${a.time}`.localeCompare(`${b.day} ${b.time}`));
}
