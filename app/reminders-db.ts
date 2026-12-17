import { env } from "cloudflare:workers";
import { anchorOf, chileParts, cleanEventRepeat, firstReminderAt, nextReminderAt, rescheduleReminder, rollRepeatingReminder, snoozeReminderAt, type Reminder, type ReminderInput } from "@/lib/reminders";

/**
 * Recordatorios personales del profesional (migración 0061; también se crea aquí con IF NOT EXISTS).
 * Todo filtra por owner_id (el espacio) y person_id (quien lo anotó): cada uno ve solo los suyos.
 */
type Stmt = { bind(...values: unknown[]): Stmt; run(): Promise<unknown>; first<T>(): Promise<T | null>; all<T>(): Promise<{ results: T[] }> };
type Db = { prepare(sql: string): Stmt };
const database = () => { const db = (env as unknown as { DB?: Db }).DB; if (!db) throw new Error("La base de datos no está disponible."); return db; };

export const REMINDERS_DDL = [
  "CREATE TABLE IF NOT EXISTS reminders (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, person_id TEXT NOT NULL, text TEXT NOT NULL, patient_id INTEGER, patient_name TEXT NOT NULL DEFAULT '', event_day TEXT NOT NULL, remind_time TEXT NOT NULL, remind_days INTEGER NOT NULL DEFAULT 0, repeat_every INTEGER NOT NULL DEFAULT 0, next_at TEXT, done_at TEXT, last_shown_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, removed_at TEXT)",
  "CREATE INDEX IF NOT EXISTS reminders_person_idx ON reminders (owner_id, person_id, removed_at)",
];
let ready: Promise<unknown> | null = null;
async function ensure() {
  const db = database();
  // event_repeat y event_anchor (eventos que se repiten) vienen de la migración drizzle/0070, que corre antes de publicar.
  ready ??= (async () => { for (const sql of REMINDERS_DDL) await db.prepare(sql).run(); })().catch(cause => { ready = null; throw cause; });
  await ready;
  return db;
}

type Row = { id: number; text: string; patient_id: number | null; patient_name: string; event_day: string; remind_time: string; remind_days: number; repeat_every: number; next_at: string | null; done_at: string | null; last_shown_at: string | null; created_at: string; event_repeat: string | null; event_anchor: number | null };
const fromRow = (row: Row): Reminder => ({ id: row.id, text: row.text, patientId: row.patient_id, patientName: row.patient_name, eventDay: row.event_day, time: row.remind_time, remindDays: row.remind_days, repeatEvery: row.repeat_every, nextAt: row.next_at, doneAt: row.done_at, lastShownAt: row.last_shown_at, createdAt: row.created_at, eventRepeat: cleanEventRepeat(row.event_repeat), eventAnchor: row.event_anchor || 0 });
const COLUMNS = "id, text, patient_id, patient_name, event_day, remind_time, remind_days, repeat_every, next_at, done_at, last_shown_at, created_at, event_repeat, event_anchor";

export type Who = { ownerId: string; personId: string };

/** Vigentes, notas sin fecha y recurrentes (incluso hechos), y los demás terminados de los últimos 7 días. */
export async function listReminders(who: Who, now = new Date()): Promise<Reminder[]> {
  const db = await ensure();
  await rollRepeating(db, who, now);
  const since = new Date(now.getTime() - 7 * 86_400_000).toISOString().slice(0, 10);
  const rows = await db.prepare(`SELECT ${COLUMNS} FROM reminders WHERE owner_id = ? AND person_id = ? AND removed_at IS NULL AND (event_day = '' OR event_repeat != '' OR event_day >= ? OR (done_at IS NULL AND next_at IS NOT NULL)) ORDER BY event_day = '', event_day, remind_time, id LIMIT 200`).bind(who.ownerId, who.personId, since).all<Row>();
  return rows.results.map(fromRow);
}

/** Los que se repiten y ya pasaron su día avanzan a la próxima fecha y vuelven a quedar pendientes (ver rollRepeatingReminder). */
async function rollRepeating(db: Db, who: Who, now: Date) {
  const today = chileParts(now).day;
  const rows = await db.prepare(`SELECT ${COLUMNS} FROM reminders WHERE owner_id = ? AND person_id = ? AND removed_at IS NULL AND event_repeat != '' AND event_day != '' AND event_day < ? LIMIT 200`).bind(who.ownerId, who.personId, today).all<Row>();
  for (const item of rows.results.map(fromRow)) {
    const rolled = rollRepeatingReminder(item, now);
    if (!rolled) continue;
    // Condición sobre el día anterior: si otra pestaña ya lo movió, no se mueve dos veces.
    await db.prepare("UPDATE reminders SET event_day = ?, next_at = ?, done_at = NULL, last_shown_at = NULL, updated_at = ? WHERE owner_id = ? AND person_id = ? AND id = ? AND event_day = ?")
      .bind(rolled.eventDay, rolled.nextAt, now.toISOString(), who.ownerId, who.personId, item.id, item.eventDay).run();
  }
}

async function readOne(db: Db, who: Who, id: number): Promise<Reminder | null> {
  const row = await db.prepare(`SELECT ${COLUMNS} FROM reminders WHERE owner_id = ? AND person_id = ? AND id = ? AND removed_at IS NULL`).bind(who.ownerId, who.personId, id).first<Row>();
  return row ? fromRow(row) : null;
}

export async function createReminder(who: Who, input: ReminderInput, now = new Date()): Promise<Reminder> {
  const db = await ensure();
  const at = now.toISOString();
  const row = await db.prepare(`INSERT INTO reminders (owner_id, person_id, text, patient_id, patient_name, event_day, remind_time, remind_days, repeat_every, event_repeat, event_anchor, next_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING ${COLUMNS}`)
    .bind(who.ownerId, who.personId, input.text, input.patientId, input.patientName, input.eventDay, input.time, input.remindDays, input.repeatEvery, input.eventDay ? input.eventRepeat ?? "" : "", anchorOf(input.eventDay), firstReminderAt(input, now), at, at).first<Row>();
  if (!row) throw new Error("No se pudo guardar el recordatorio.");
  return fromRow(row);
}

async function write(db: Db, who: Who, id: number, set: Record<string, unknown>, now: Date) {
  const keys = Object.keys(set);
  await db.prepare(`UPDATE reminders SET ${keys.map(key => `${key} = ?`).join(", ")}, updated_at = ? WHERE owner_id = ? AND person_id = ? AND id = ?`)
    .bind(...keys.map(key => set[key]), now.toISOString(), who.ownerId, who.personId, id).run();
  return readOne(db, who, id);
}

/** Cambia texto, fecha, hora, plazo o frecuencia; recalcula el próximo aviso. */
export async function updateReminder(who: Who, id: number, input: ReminderInput, now = new Date()): Promise<Reminder | null> {
  const db = await ensure();
  const current = await readOne(db, who, id);
  if (!current) return null;
  // Si no se dijo si el evento se repite (p. ej. «Frecuencia y días» de la ventana amarilla), se conserva lo que tenía.
  const eventRepeat = input.eventDay ? input.eventRepeat ?? current.eventRepeat : "";
  const merged = { ...current, ...input, eventRepeat };
  return write(db, who, id, { text: input.text, patient_id: input.patientId, patient_name: input.patientName, event_day: input.eventDay, remind_time: input.time, remind_days: input.remindDays, repeat_every: input.repeatEvery, event_repeat: eventRepeat, // Misma fecha (p. ej. «Frecuencia y días»): se conserva el ancla; un 28-feb que venía del 31 sigue volviendo al 31.
    event_anchor: input.eventDay === current.eventDay && current.eventAnchor ? current.eventAnchor : anchorOf(input.eventDay), next_at: rescheduleReminder(merged, now) }, now);
}

/**
 * Lo que se hace desde la ventana amarilla o el panel:
 * seen = «Entendido» (sigue la frecuencia); snooze = «Más tarde»; done = «Hecho» (no vuelve a avisar); undo = reabrir.
 */
export async function actOnReminder(who: Who, id: number, action: "seen" | "snooze" | "done" | "undo", minutes = 60, now = new Date()): Promise<Reminder | null> {
  const db = await ensure();
  const current = await readOne(db, who, id);
  if (!current) return null;
  const at = now.toISOString();
  if (action === "seen") return write(db, who, id, { last_shown_at: at, next_at: nextReminderAt(current, now) }, now);
  if (action === "snooze") return write(db, who, id, { last_shown_at: at, next_at: snoozeReminderAt(current, minutes, now) }, now);
  if (action === "done") return write(db, who, id, { done_at: at, next_at: null }, now);
  // Al reabrir se parte de cero: lo avisado antes no debe impedir que vuelva a sonar.
  return write(db, who, id, { done_at: null, last_shown_at: null, next_at: rescheduleReminder({ ...current, doneAt: null, lastShownAt: null }, now) }, now);
}

export async function removeReminder(who: Who, id: number, now = new Date()): Promise<boolean> {
  const db = await ensure();
  if (!await readOne(db, who, id)) return false;
  await write(db, who, id, { removed_at: now.toISOString(), next_at: null }, now);
  return true;
}
