/**
 * Respuestas del paciente por el enlace del mensaje de WhatsApp (Confirmar / Anular). Tabla aditiva por espacio.
 * Confirmar deja la cita «Confirmada por WhatsApp». Anular NO cancela ni libera la hora: solo avisa en la agenda
 * hasta que alguien del equipo cambie el estado de la cita.
 */
import { env } from "cloudflare:workers";
import { ensureAttendance, setAttendance } from "@/app/attendance-db";
import { setConfirmation } from "@/app/appointment-confirmations-db";
import { chileLocalToIso } from "@/lib/appointment-events";
import type { AppointmentRef } from "@/lib/enlace-confirmacion";
import type { AttendanceStatus } from "@/lib/dashboard";

type Stmt = { bind(...values: unknown[]): Stmt; run(): Promise<unknown>; first<T>(): Promise<T | null>; all<T>(): Promise<{ results: T[] }> };
type Db = { prepare(sql: string): Stmt };
const database = () => { const db = (env as unknown as { DB?: Db }).DB; if (!db) throw new Error("La base de datos no está disponible."); return db; };

let ready: Promise<unknown> | null = null;
async function ensure() {
  const db = database();
  ready ??= (async () => {
    await db.prepare("CREATE TABLE IF NOT EXISTS appointment_whatsapp_links (token_hash TEXT PRIMARY KEY, owner_id TEXT NOT NULL, source TEXT NOT NULL, ref_id INTEGER NOT NULL, start_at TEXT NOT NULL, created_at TEXT NOT NULL, response TEXT, responded_at TEXT, handled_at TEXT, app_id INTEGER, event_id INTEGER)").run();
    await db.prepare("CREATE INDEX IF NOT EXISTS appointment_whatsapp_links_owner ON appointment_whatsapp_links (owner_id, response, handled_at)").run();
  })().catch(cause => { ready = null; throw cause; });
  await ready;
  return db;
}

const minuteOf = (iso: string | null) => { const t = iso ? Date.parse(iso) : NaN; return Number.isFinite(t) ? Math.floor(t / 60000) : null; };
const sameMinute = (a: string | null, b: string | null) => minuteOf(a) !== null && minuteOf(a) === minuteOf(b);
/** Estados en que la respuesta del paciente todavía tiene sentido. */
const OPEN = new Set<string>(["agendada", "notificada_whatsapp", "notificada_email", "confirmada", "confirmada_email", "confirmada_whatsapp"]);

export const isOpenStatus = (status: string) => OPEN.has(status);

type AppRow = { id: number; patient_id: number; day: string; time: string; minutes?: number | null };
type EventRow = { id: number; patient_id: number | null; start_at: string; end_at: string; status: string };
export type TargetAppointment = { appId: number | null; eventId: number | null; startAt: string; endAt: string; status: AttendanceStatus; cancelled: boolean };

/** La cita (y su pareja: la de la ficha y su evento de Google son la misma hora). null si no existe o no es del espacio. */
export async function findAppointment(ownerId: string, ref: AppointmentRef): Promise<TargetAppointment | null> {
  const db = database();
  const optional = <T,>(query: () => Promise<T>) => query().catch(() => null); // sin Google conectado no hay tablas de enlace
  const appById = (id: number) => db.prepare("SELECT * FROM appointments WHERE id = ? AND owner_id = ?").bind(id, ownerId).first<AppRow>();
  const eventById = (id: number) => db.prepare("SELECT id, patient_id, start_at, end_at, status FROM calendar_events WHERE id = ? AND owner_id = ?").bind(id, ownerId).first<EventRow>();
  let app: AppRow | null = null, event: EventRow | null = null;
  if (ref.source === "app") {
    app = await appById(ref.refId);
    if (!app) return null;
    const startAt = chileLocalToIso(app.day, app.time);
    const linked = await optional(() => db.prepare("SELECT ce.id, ce.patient_id, ce.start_at, ce.end_at, ce.status FROM appointment_google_events g JOIN calendar_events ce ON ce.owner_id = g.owner_id AND ce.calendar_id = g.calendar_id AND ce.google_event_id = g.event_id WHERE g.owner_id = ? AND g.appointment_id = ?").bind(ownerId, app!.id).first<EventRow>());
    event = linked ?? (await optional(async () => (await db.prepare("SELECT id, patient_id, start_at, end_at, status FROM calendar_events WHERE owner_id = ? AND patient_id = ? AND status = 'confirmed'").bind(ownerId, app!.patient_id).all<EventRow>()).results.find(row => sameMinute(row.start_at, startAt)) ?? null));
  } else {
    event = await optional(() => eventById(ref.refId));
    if (!event) return null;
    const linked = await optional(() => db.prepare("SELECT g.appointment_id AS id FROM appointment_google_events g JOIN calendar_events ce ON ce.owner_id = g.owner_id AND ce.calendar_id = g.calendar_id AND ce.google_event_id = g.event_id WHERE g.owner_id = ? AND ce.id = ?").bind(ownerId, event!.id).first<{ id: number }>());
    app = linked ? await appById(linked.id) : null;
    if (!app && event.patient_id !== null) {
      const rows = (await db.prepare("SELECT * FROM appointments WHERE owner_id = ? AND patient_id = ?").bind(ownerId, event.patient_id).all<AppRow>()).results;
      app = rows.find(row => sameMinute(chileLocalToIso(row.day, row.time), event!.start_at)) ?? null;
    }
  }
  // La hora vigente es la de la cita elegida; la pareja solo cuenta si está a esa misma hora.
  const startAt = ref.source === "app" ? chileLocalToIso(app!.day, app!.time) : event!.start_at;
  if (!startAt) return null;
  if (ref.source === "app" && event && !sameMinute(event.start_at, startAt)) event = null;
  if (ref.source === "cal" && app && !sameMinute(chileLocalToIso(app.day, app.time), startAt)) app = null;
  const minutes = app?.minutes && app.minutes > 0 ? app.minutes : 30;
  const endAt = event?.end_at ?? new Date(Date.parse(startAt) + minutes * 60000).toISOString();
  await ensureAttendance(db as never);
  const statusOf = async (source: "app" | "cal", id: number | undefined) => id ? (await db.prepare("SELECT status FROM appointment_attendance WHERE owner_id = ? AND source = ? AND ref_id = ?").bind(ownerId, source, id).first<{ status: AttendanceStatus }>())?.status : undefined;
  const found = [await statusOf("app", app?.id), await statusOf("cal", event?.id)].filter((s): s is AttendanceStatus => Boolean(s));
  // Si una de las dos marcas ya está cerrada (llegó, atendida, cancelada…), manda esa.
  const status = found.find(s => !OPEN.has(s)) ?? found[0] ?? "agendada";
  return { appId: app?.id ?? null, eventId: event?.id ?? null, startAt, endAt, status, cancelled: Boolean(event && event.status !== "confirmed") };
}

/** Activa el enlace de una cita propia. «changed» = la hora del mensaje ya no es la de la cita. */
export async function createAnswerLink(ownerId: string, ref: AppointmentRef, tokenHash: string, expectedStart: string): Promise<"ok" | "missing" | "changed"> {
  const db = await ensure();
  const appointment = await findAppointment(ownerId, ref);
  if (!appointment) return "missing";
  if (!sameMinute(appointment.startAt, expectedStart)) return "changed";
  await db.prepare("INSERT OR IGNORE INTO appointment_whatsapp_links (token_hash, owner_id, source, ref_id, start_at, created_at, app_id, event_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(tokenHash, ownerId, ref.source, ref.refId, appointment.startAt, new Date().toISOString(), appointment.appId, appointment.eventId).run();
  return "ok";
}

type LinkRow = { token_hash: string; owner_id: string; source: "app" | "cal"; ref_id: number; start_at: string; response: string | null };
/** El enlace vale mientras la cita exista a la misma hora, no haya terminado y siga pendiente de atención. */
export async function openAnswerLink(tokenHash: string) {
  const db = await ensure();
  const link = await db.prepare("SELECT token_hash, owner_id, source, ref_id, start_at, response FROM appointment_whatsapp_links WHERE token_hash = ?").bind(tokenHash).first<LinkRow>();
  if (!link) return null;
  const appointment = await findAppointment(link.owner_id, { source: link.source, refId: link.ref_id });
  if (!appointment || appointment.cancelled || !sameMinute(appointment.startAt, link.start_at) || !OPEN.has(appointment.status) || Date.parse(appointment.endAt) < Date.now()) return null;
  return { link, appointment };
}

/** Registra la respuesta. La última respuesta es la que vale. */
export async function recordAnswer(found: NonNullable<Awaited<ReturnType<typeof openAnswerLink>>>, yes: boolean) {
  const db = await ensure();
  const { link, appointment } = found;
  const owner = link.owner_id;
  // Anular no cambia la cita a «Cancelada»: queda como avisada y con la alerta, para que el equipo decida qué hacer con la hora.
  const status: AttendanceStatus = yes ? "confirmada_whatsapp" : "notificada_whatsapp";
  if (appointment.appId) await setAttendance(owner, "app", appointment.appId, status);
  if (appointment.eventId) {
    await setAttendance(owner, "cal", appointment.eventId, status);
    await setConfirmation(owner, appointment.eventId, yes);
    // Si antes había avisado por correo que no venía y ahora confirma, esa alerta deja de valer.
  }
  // Si antes había avisado por correo que no venía y ahora confirma, esa alerta deja de valer.
  if (yes) for (const id of [appointment.eventId, appointment.appId && -appointment.appId]) {
    if (id) {
      // El «no» del correo queda reemplazado: su aviso pendiente al clínico ya no corresponde (diría que confirmó por correo).
      await (await import("@/app/appointment-mail-db")).ensureMailTables(db as never).catch(() => undefined);
      await db.prepare("UPDATE appointment_reminders SET response = 'confirmed', responded_at = ?, notify_pending = 0 WHERE owner_id = ? AND event_id = ? AND response = 'declined'").bind(new Date().toISOString(), owner, id).run().catch(() => undefined);
    }
  }
  await closeAnswers(owner, appointment.appId, appointment.eventId);
  await db.prepare("UPDATE appointment_whatsapp_links SET response = ?, responded_at = ?, handled_at = NULL, app_id = ?, event_id = ? WHERE token_hash = ? AND owner_id = ?")
    .bind(yes ? "confirmed" : "declined", new Date().toISOString(), appointment.appId, appointment.eventId, link.token_hash, owner).run();
}

/** Las respuestas anteriores dejan de mostrarse: llegó una nueva o el equipo cambió el estado de la cita. */
export async function closeAnswers(ownerId: string, appId: number | null, eventId: number | null) {
  const db = await ensure();
  await db.prepare("UPDATE appointment_whatsapp_links SET handled_at = ? WHERE owner_id = ? AND response IS NOT NULL AND handled_at IS NULL AND (app_id = ? OR event_id = ?)")
    .bind(new Date().toISOString(), ownerId, appId ?? -1, eventId ?? -1).run();
}

/**
 * Respuestas vigentes para pintar la agenda, con los ids de la agenda (evento de Google positivo, cita de la ficha negativo).
 * Solo cuentan si la cita sigue a la misma hora.
 */
export async function loadWhatsAppAnswers(ownerId: string): Promise<{ confirmed: Record<number, string>; declined: number[]; /** Cuándo confirmó por WhatsApp, también en los eventos de Google (solo para saber el canal más reciente). */ confirmedAt: Record<number, string> }> {
  const db = await ensure();
  type Row = {
    response: string; responded_at: string; start_at: string; app_id: number | null; event_id: number | null;
    day: string | null; time: string | null; event_start: string | null;
  };
  // Limitar los enlaces antes de buscar sus citas. Un vínculo obsoleto no debe ocultar la otra copia.
  const read = async (withCalendar: boolean) => db.prepare(`
    SELECT l.response, l.responded_at, l.start_at, l.app_id, l.event_id, a.day, a.time,
           ${withCalendar ? "e.start_at" : "NULL"} AS event_start
    FROM (
      SELECT owner_id, response, responded_at, start_at, app_id, event_id
      FROM appointment_whatsapp_links
      WHERE owner_id = ? AND response IS NOT NULL AND handled_at IS NULL
      ORDER BY responded_at DESC LIMIT 400
    ) l
    LEFT JOIN appointments a ON a.id = l.app_id AND a.owner_id = l.owner_id
    ${withCalendar ? "LEFT JOIN calendar_events e ON e.id = l.event_id AND e.owner_id = l.owner_id" : ""}
    ORDER BY l.responded_at DESC
  `).bind(ownerId).all<Row>();
  const { results: rows } = await read(true).catch(error => {
    if (error instanceof Error && /no such table: (?:main\.)?calendar_events\b/i.test(error.message)) return read(false);
    // Un fallo transitorio del cruce no debe ocultar la respuesta de la ficha.
    return read(true);
  });
  const confirmed: Record<number, string> = {}, confirmedAt: Record<number, string> = {}, declined: number[] = [];
  for (const row of rows) {
    const ids: number[] = [];
    if (row.app_id && row.day && row.time && sameMinute(chileLocalToIso(row.day, row.time), row.start_at)) ids.push(-row.app_id);
    if (row.event_id && sameMinute(row.event_start, row.start_at)) ids.push(row.event_id);
    for (const id of ids) {
      // Los eventos de Google confirmados ya se guardan como confirmación normal; aquí solo faltan las citas de la ficha.
      if (row.response === "declined") declined.push(id);
      else {
        confirmedAt[id] ??= row.responded_at; // filas de la más nueva a la más antigua
        if (id < 0) confirmed[id] = row.responded_at;
      }
    }
  }
  return { confirmed, declined, confirmedAt };
}
