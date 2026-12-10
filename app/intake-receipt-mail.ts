/** Correo al paciente que confirma que su preingreso y declaración de salud llegaron bien.
 * Sale del correo de envío del espacio (Gmail de mail_senders). Si no está conectado o Gmail falla, sale de respaldo desde
 * ingreso@speakdent.cl (Cloudflare Email Service, el mismo que envía los enlaces de preingreso). Si ambos fallan, el acuse
 * queda pendiente y se reintenta cada hora durante 48 horas; el preingreso nunca depende de este correo. */
import { env } from "cloudflare:workers";
import { buildRawMessage, intakeReceiptEmail, isValidEmail } from "@/lib/appointment-mail";
import { ensureMailTables, getSender, mailDb, recordRun, type MailDb, type MailSender } from "@/app/appointment-mail-db";
import { loadProfile } from "@/app/clinician-profile-db";
import { sendMailWithSender } from "@/app/drive-oauth";

const FALLBACK_FROM = "ingreso@speakdent.cl";
const RETRY_HOURS = 48;
const MAX_ATTEMPTS = 12;
const MAX_PER_RUN = 40;
/** Un envío que quedó a medias (el Worker se cortó) se libera después de este tiempo. */
const CLAIM_MINUTES = 10;

let ready = false;
async function ensureTable(db: MailDb) {
  if (ready) return;
  await ensureMailTables(db);
  // Migración 0060_intake_receipt_mails.sql; se repite aquí por si la migración aún no se aplicó en D1.
  await db.prepare("CREATE TABLE IF NOT EXISTS intake_receipt_mails (intake_id INTEGER PRIMARY KEY, owner_id TEXT NOT NULL, to_email TEXT NOT NULL, patient_name TEXT NOT NULL, received_at TEXT NOT NULL, sent_at TEXT, claimed_at TEXT, attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS intake_receipt_mails_pending_idx ON intake_receipt_mails (sent_at, received_at)").run();
  ready = true;
}

const release = (db: MailDb, intakeId: number) => db.prepare("UPDATE intake_receipt_mails SET claimed_at = NULL WHERE intake_id = ?").bind(intakeId).run().catch(() => undefined);

type Pending = { intake_id: number; owner_id: string; to_email: string; patient_name: string; received_at: string; attempts: number };

/** Deja anotado el acuse (una vez por preingreso) e intenta enviarlo de inmediato. Nunca lanza error. */
export async function queueIntakeReceipt(input: { intakeId: number; ownerId: string; email: string; patientName: string; receivedAt: string }): Promise<boolean> {
  try {
    const email = input.email.trim().toLowerCase();
    if (!isValidEmail(email)) return false;
    const db = mailDb();
    if (!db) return false;
    await ensureTable(db);
    await db.prepare("INSERT OR IGNORE INTO intake_receipt_mails (intake_id, owner_id, to_email, patient_name, received_at) VALUES (?, ?, ?, ?, ?)")
      .bind(input.intakeId, input.ownerId, email, input.patientName.slice(0, 180), input.receivedAt).run();
    return (await sendIntakeReceipts(input.intakeId)).sent > 0;
  } catch (error) {
    console.warn("intake-receipt: no se pudo anotar o enviar", error instanceof Error ? error.message : "error");
    return false;
  }
}

/** Envía los acuses pendientes de las últimas 48 horas (o solo el de un preingreso). Lo llama también la revisión de cada hora. */
export async function sendIntakeReceipts(intakeId?: number) {
  const out = { sent: 0, failed: 0, waiting: 0 };
  const db = mailDb();
  if (!db) return out;
  await ensureTable(db);
  const since = new Date(Date.now() - RETRY_HOURS * 3600 * 1000).toISOString();
  const rows = (await db.prepare(
    `SELECT intake_id, owner_id, to_email, patient_name, received_at, attempts FROM intake_receipt_mails WHERE sent_at IS NULL AND attempts < ? AND received_at >= ?${intakeId === undefined ? "" : " AND intake_id = ?"} ORDER BY received_at LIMIT ${MAX_PER_RUN}`,
  ).bind(MAX_ATTEMPTS, since, ...(intakeId === undefined ? [] : [intakeId])).all<Pending>()).results;
  const senders = new Map<string, MailSender | null>();
  const clinics = new Map<string, string>();
  for (const row of rows) {
    // Se reserva la fila antes de enviar: si el envío inmediato y la revisión horaria coinciden, solo uno la obtiene.
    const now = new Date().toISOString();
    const stale = new Date(Date.now() - CLAIM_MINUTES * 60 * 1000).toISOString();
    const claim = await db.prepare("UPDATE intake_receipt_mails SET claimed_at = ? WHERE intake_id = ? AND sent_at IS NULL AND (claimed_at IS NULL OR claimed_at < ?)").bind(now, row.intake_id, stale).run() as { meta?: { changes?: number } };
    if (!claim?.meta?.changes) continue;
    if (!senders.has(row.owner_id)) senders.set(row.owner_id, await getSender(row.owner_id).catch(() => null));
    const sender = senders.get(row.owner_id) ?? null;
    if (!clinics.has(row.owner_id)) clinics.set(row.owner_id, (await loadProfile(row.owner_id).catch(() => null))?.clinicName?.trim() ?? "");
    const clinicName = clinics.get(row.owner_id) || undefined;
    const mail = intakeReceiptEmail({ patientName: row.patient_name, clinicName, receivedAt: row.received_at });
    const failures: string[] = [];
    let via = "";
    if (sender) {
      try {
        await sendMailWithSender(sender, buildRawMessage({ from: sender.google_email, fromName: clinicName, to: row.to_email, replyTo: sender.google_email, ...mail }));
        via = "gmail";
      } catch (error) { failures.push("Gmail: " + (error instanceof Error ? error.message : "error").slice(0, 120)); }
    }
    const binding = (env as unknown as { EMAIL?: { send(message: unknown): Promise<unknown> } }).EMAIL;
    if (!via && binding) {
      try {
        await binding.send({ from: { email: FALLBACK_FROM, name: (clinicName || "SpeakDent").replace(/[\r\n]+/g, " ") }, to: row.to_email, ...(sender ? { replyTo: sender.google_email } : {}), ...mail });
        via = "speakdent";
      } catch (error) { failures.push("speakdent.cl: " + (error instanceof Error ? error.message : "error").slice(0, 120)); }
    }
    if (via) {
      await db.prepare("UPDATE intake_receipt_mails SET sent_at = ?, claimed_at = NULL, attempts = attempts + 1, last_error = NULL WHERE intake_id = ?").bind(new Date().toISOString(), row.intake_id).run();
      out.sent++;
      continue;
    }
    if (!failures.length) { await release(db, row.intake_id); out.waiting++; continue; } // nada con qué enviar: queda pendiente por si conectan el correo pronto
    const detail = failures.join(" · ");
    out.failed++;
    await db.prepare("UPDATE intake_receipt_mails SET claimed_at = NULL, attempts = attempts + 1, last_error = ? WHERE intake_id = ?").bind(detail.slice(0, 200), row.intake_id).run().catch(() => undefined);
    if (sender) await recordRun(row.owner_id, "Error al enviar el acuse de un preingreso (se reintenta cada hora): " + detail.slice(0, 160)).catch(() => undefined);
  }
  return out;
}
