import { env } from "cloudflare:workers";
import { loadAttendance } from "@/app/attendance-db";
import { chileLocalToIso } from "@/lib/appointment-events";

type Statement = { bind(...values: unknown[]): Statement; run(): Promise<unknown>; first<T>(): Promise<T | null>; all<T>(): Promise<{ results: T[] }> };
export type MailDb = { prepare(sql: string): Statement };
export const mailDb = () => (env as unknown as { DB?: MailDb }).DB;
const need = () => { const db = mailDb(); if (!db) throw new Error("La base de datos no está disponible."); return db; };

export type MailSender = { owner_id: string; google_sub: string; google_email: string; refresh_token_ciphertext: string; base_url: string; enabled: number; send_hour: number; connected_at: string; last_run_at: string | null; last_result: string | null; custom_message?: string | null };
export type Reminder = { owner_id: string; event_id: number; start_at: string; token_hash: string; to_email: string; sent_at: string; response: string | null; responded_at: string | null };

let ready = false;
export async function ensureMailTables(db: MailDb = need()) {
  if (ready) return;
  await db.prepare("CREATE TABLE IF NOT EXISTS mail_senders (owner_id TEXT PRIMARY KEY, google_sub TEXT NOT NULL, google_email TEXT NOT NULL, refresh_token_ciphertext TEXT NOT NULL, base_url TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0, send_hour INTEGER NOT NULL DEFAULT 9, connected_at TEXT NOT NULL, last_run_at TEXT, last_result TEXT)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS appointment_reminders (owner_id TEXT NOT NULL, event_id INTEGER NOT NULL, start_at TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, to_email TEXT NOT NULL, sent_at TEXT NOT NULL, response TEXT, responded_at TEXT, PRIMARY KEY (owner_id, event_id, start_at))").run();
  try { await db.prepare("ALTER TABLE mail_senders ADD COLUMN custom_message TEXT").run(); } catch { /* la columna ya existe */ }
  // Aviso al clínico de la respuesta del paciente: pendiente hasta que Gmail lo acepte (se reintenta cada hora).
  try { await db.prepare("ALTER TABLE appointment_reminders ADD COLUMN notify_pending INTEGER NOT NULL DEFAULT 0").run(); } catch { /* la columna ya existe */ }
  try { await db.prepare("ALTER TABLE appointment_reminders ADD COLUMN notify_error TEXT").run(); } catch { /* la columna ya existe */ }
  ready = true;
}

export async function getSender(ownerId: string): Promise<MailSender | null> {
  const db = need(); await ensureMailTables(db);
  return db.prepare("SELECT * FROM mail_senders WHERE owner_id = ?").bind(ownerId).first<MailSender>();
}
export async function listEnabledSenders(): Promise<MailSender[]> {
  const db = need(); await ensureMailTables(db);
  return (await db.prepare("SELECT * FROM mail_senders WHERE enabled = 1").bind().all<MailSender>()).results;
}
export async function saveSender(ownerId: string, sub: string, email: string, ciphertext: string, baseUrl: string) {
  const db = need(); await ensureMailTables(db);
  // Conectar otra cuenta apaga el envío hasta que el clínico lo active de nuevo.
  await db.prepare(
    "INSERT INTO mail_senders (owner_id, google_sub, google_email, refresh_token_ciphertext, base_url, enabled, send_hour, connected_at) VALUES (?, ?, ?, ?, ?, 0, 9, ?) " +
    "ON CONFLICT(owner_id) DO UPDATE SET google_sub = excluded.google_sub, google_email = excluded.google_email, refresh_token_ciphertext = excluded.refresh_token_ciphertext, base_url = excluded.base_url, " +
    "enabled = CASE WHEN mail_senders.google_sub = excluded.google_sub THEN mail_senders.enabled ELSE 0 END, connected_at = excluded.connected_at"
  ).bind(ownerId, sub, email, ciphertext, baseUrl, new Date().toISOString()).run();
}
export async function updateSettings(ownerId: string, settings: { enabled?: boolean; sendHour?: number; message?: string }) {
  const db = need(); await ensureMailTables(db);
  if (typeof settings.enabled === "boolean") await db.prepare("UPDATE mail_senders SET enabled = ? WHERE owner_id = ?").bind(settings.enabled ? 1 : 0, ownerId).run();
  if (typeof settings.message === "string") await db.prepare("UPDATE mail_senders SET custom_message = ? WHERE owner_id = ?").bind(settings.message.trim() || null, ownerId).run();
  if (typeof settings.sendHour === "number") await db.prepare("UPDATE mail_senders SET send_hour = ? WHERE owner_id = ?").bind(settings.sendHour, ownerId).run();
}
export async function removeSender(ownerId: string) {
  const db = need(); await ensureMailTables(db);
  await db.prepare("DELETE FROM mail_senders WHERE owner_id = ?").bind(ownerId).run();
}
export async function recordRun(ownerId: string, detail: string) {
  const db = need(); await ensureMailTables(db);
  await db.prepare("UPDATE mail_senders SET last_run_at = ?, last_result = ? WHERE owner_id = ?").bind(new Date().toISOString(), detail.slice(0, 300), ownerId).run();
}

export async function sentKeys(ownerId: string): Promise<Set<string>> {
  const db = need(); await ensureMailTables(db);
  const { results } = await db.prepare("SELECT event_id, start_at FROM appointment_reminders WHERE owner_id = ?").bind(ownerId).all<{ event_id: number; start_at: string }>();
  return new Set(results.map(row => `${row.event_id}|${row.start_at}`));
}
export async function insertReminder(ownerId: string, eventId: number, startAt: string, tokenHash: string, toEmail: string): Promise<boolean> {
  const db = need(); await ensureMailTables(db);
  try {
    await db.prepare("INSERT INTO appointment_reminders (owner_id, event_id, start_at, token_hash, to_email, sent_at) VALUES (?, ?, ?, ?, ?, ?)").bind(ownerId, eventId, startAt, tokenHash, toEmail, new Date().toISOString()).run();
    return true;
  } catch { return false; }
}
/** Envío manual: reemplaza el recordatorio anterior de la misma cita (el enlace antiguo deja de valer). */
export async function replaceReminder(ownerId: string, eventId: number, startAt: string, tokenHash: string, toEmail: string, past = false) {
  const db = need(); await ensureMailTables(db);
  if (past) {
    // Conservar la respuesta original, su hora y cualquier aviso pendiente al profesional.
    await db.prepare(`INSERT INTO appointment_reminders (owner_id,event_id,start_at,token_hash,to_email,sent_at)
      VALUES (?,?,?,?,?,?) ON CONFLICT(owner_id,event_id,start_at) DO UPDATE SET
      token_hash=excluded.token_hash,to_email=excluded.to_email,sent_at=excluded.sent_at`)
      .bind(ownerId,eventId,startAt,tokenHash,toEmail,new Date().toISOString()).run();
    return;
  }
  await db.prepare("INSERT OR REPLACE INTO appointment_reminders (owner_id, event_id, start_at, token_hash, to_email, sent_at, response, responded_at) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL)").bind(ownerId, eventId, startAt, tokenHash, toEmail, new Date().toISOString()).run();
}
export async function deleteReminder(ownerId: string, eventId: number, startAt: string) {
  const db = need(); await ensureMailTables(db);
  await db.prepare("DELETE FROM appointment_reminders WHERE owner_id = ? AND event_id = ? AND start_at = ?").bind(ownerId, eventId, startAt).run();
}
export async function reminderByHash(tokenHash: string): Promise<Reminder | null> {
  const db = need(); await ensureMailTables(db);
  return db.prepare("SELECT * FROM appointment_reminders WHERE token_hash = ?").bind(tokenHash).first<Reminder>();
}
export async function setResponse(tokenHash: string, response: "confirmed" | "declined") {
  const db = need(); await ensureMailTables(db);
  // Si la respuesta cambió, queda pendiente avisarle al clínico (en el UPDATE, «response» es el valor anterior).
  await db.prepare("UPDATE appointment_reminders SET notify_pending = CASE WHEN response IS ? THEN notify_pending ELSE 1 END, response = ?, responded_at = ? WHERE token_hash = ?").bind(response, response, new Date().toISOString(), tokenHash).run();
}
type Reply = Pick<Reminder, "event_id" | "sent_at" | "response" | "responded_at">;
type OwnReply = Reply & { start_at: string; day: string; time: string };

// Un fallo transitorio de una lectura compartida no debe vaciar varias marcas.
// Repetir una vez sólo la consulta fallida, nunca envíos ni escrituras.
async function selectWithRetry<T>(select: () => Promise<T>) {
  try { return await select(); } catch { return select(); }
}

function readOnce<T>(read: () => Promise<T>) {
  let pending: Promise<T> | undefined;
  return () => pending ??= read();
}

/** Una lectura por solicitud y espacio. Las consultas independientes comparten las promesas,
 * nunca el estado entre peticiones. Cada fuente sigue pudiendo fallar por separado. */
export function reminderRead(ownerId: string) {
  return createReminderRead(ownerId);
}

function createReminderRead(ownerId: string, response?: "declined" | "confirmed") {
  const database = readOnce(async () => {
    const db = need();
    await ensureMailTables(db);
    return db;
  });
  const attendance = readOnce(() => selectWithRetry(() => loadAttendance(ownerId)));
  const calendar = readOnce(async () => {
    const db = await database();
    // Los lectores de solo rechazos (por ejemplo, la agenda por box) no necesitan todos los correos.
    const query = () => db.prepare(
      "SELECT r.event_id, r.sent_at, r.response, r.responded_at FROM appointment_reminders r JOIN calendar_events e ON e.id = r.event_id AND e.owner_id = r.owner_id AND e.start_at = r.start_at WHERE r.owner_id = ? AND e.status = 'confirmed'"
      + (response ? " AND r.response = ?" : "")
    ).bind(...(response ? [ownerId, response] : [ownerId])).all<Reply>();
    return (await selectWithRetry(query)).results;
  });
  const own = readOnce(async () => {
    const db = await database();
    const { results } = await selectWithRetry(() => db.prepare(
      "SELECT r.event_id, r.start_at, r.sent_at, r.response, r.responded_at, a.day, a.time FROM appointment_reminders r JOIN appointments a ON a.id = -r.event_id AND a.owner_id = r.owner_id WHERE r.owner_id = ? AND r.event_id < 0"
    ).bind(ownerId).all<OwnReply>());
    if (!results.length) return [];
    const statuses = await attendance();
    return results.filter(row => chileLocalToIso(row.day, row.time) === row.start_at)
      .map(row => ({ ...row, status: statuses[`app:${-row.event_id}`] ?? "agendada" }));
  });
  const ownConfirmed = readOnce(async () => Object.fromEntries((await own())
    .filter(row => row.response === "confirmed" && row.status.startsWith("confirmada"))
    .map(row => [row.event_id, row.responded_at ?? row.sent_at])));
  return {
    attendance, ownConfirmed,
    async confirmed() {
      const [events, native] = await Promise.all([calendar(), ownConfirmed()]);
      return { ...Object.fromEntries(events.filter(row => row.response === "confirmed").map(row => [row.event_id, row.responded_at ?? row.sent_at])), ...native };
    },
    async declined() {
      const [events, native] = await Promise.all([calendar(), own()]);
      return [
        ...events.filter(row => row.response === "declined").map(row => row.event_id),
        ...native.filter(row => row.response === "declined" && (row.status === "agendada" || row.status === "notificada_email")).map(row => row.event_id),
      ];
    },
    async sent() {
      const [events, native] = await Promise.all([calendar(), own()]);
      return Object.fromEntries([...events, ...native].map(row => [row.event_id, row.sent_at]));
    },
  };
}

export async function declinedEvents(ownerId: string): Promise<number[]> {
  return createReminderRead(ownerId, "declined").declined();
}

export async function sentReminders(ownerId: string): Promise<Record<number, string>> {
  return reminderRead(ownerId).sent();
}

export async function confirmedOwnByMail(ownerId: string): Promise<Record<number, string>> {
  return reminderRead(ownerId).ownConfirmed();
}

export async function confirmedByMail(ownerId: string): Promise<Record<number, string>> {
  return createReminderRead(ownerId, "confirmed").confirmed();
}

export type PendingNotice = Reminder & { notify_error: string | null };
/** Respuestas de pacientes cuyo aviso al clínico aún no sale (de los últimos 14 días). Con tokenHash, solo esa. */
export async function pendingNotices(ownerId: string | null, tokenHash?: string): Promise<PendingNotice[]> {
  const db = need(); await ensureMailTables(db);
  const since = new Date(Date.now() - 14 * 86400000).toISOString();
  const where = ["notify_pending = 1", "response IS NOT NULL", "responded_at >= ?", ...(ownerId ? ["owner_id = ?"] : []), ...(tokenHash ? ["token_hash = ?"] : [])];
  return (await db.prepare(`SELECT * FROM appointment_reminders WHERE ${where.join(" AND ")} ORDER BY responded_at LIMIT 100`).bind(since, ...(ownerId ? [ownerId] : []), ...(tokenHash ? [tokenHash] : [])).all<PendingNotice>()).results;
}
/** El aviso salió (o ya no corresponde): deja de estar pendiente. Si falló, guarda el motivo y sigue pendiente. */
export async function markNotice(tokenHash: string, response: string, error: string | null) {
  const db = need(); await ensureMailTables(db);
  if (error === null) await db.prepare("UPDATE appointment_reminders SET notify_pending = 0, notify_error = NULL WHERE token_hash = ? AND response = ?").bind(tokenHash, response).run();
  else await db.prepare("UPDATE appointment_reminders SET notify_error = ? WHERE token_hash = ?").bind(error.slice(0, 200), tokenHash).run();
}
