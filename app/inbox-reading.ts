// Lectura con IA de un archivo de la bandeja de correo: rellena la tabla (tipo, centro, quien firma, fechas, examen, paciente, RUT y, en exámenes y pases, lo que dice).
import { aiWithinLimit, trackAi } from "@/app/ai-guard";
import { readReportWithAi, type ReportAiEnv } from "@/app/report-ai";
import { REPORT_MAX_BYTES } from "@/lib/report-reading";

export type InboxReadEnv = ReportAiEnv & { DB: D1Database; BUCKET: R2Bucket };
type Row = { object_key: string; content_type: string; subject: string; name: string; mail_body: string; mail_date: string };

/** true si el archivo quedó leído; si la IA no responde o no hay cupo, queda «fallido» y se puede reintentar desde la tabla. */
export async function readInboxItem(env: InboxReadEnv, ownerId: string, id: number, email?: string | null): Promise<boolean> {
  const row = await env.DB.prepare("SELECT object_key, content_type, subject, name, mail_body, mail_date FROM report_inbox WHERE id = ? AND owner_id = ?").bind(id, ownerId).first<Row>();
  if (!row) return false;
  const fail = async () => { await env.DB.prepare("UPDATE report_inbox SET read_status = 'fallido' WHERE id = ? AND owner_id = ?").bind(id, ownerId).run(); return false; };
  if (!(await aiWithinLimit(ownerId, "text", email))) return fail();
  const object = await env.BUCKET.get(row.object_key);
  if (!object) return fail();
  const bytes = new Uint8Array(await object.arrayBuffer());
  if (!bytes.length || bytes.length > REPORT_MAX_BYTES) return fail();
  void trackAi(ownerId, { calls: 1 });
  const { reading, inputTokens, outputTokens } = await readReportWithAi(env, bytes, row.content_type, undefined, { subject: row.subject, fileName: row.name, body: row.mail_body, date: row.mail_date });
  void trackAi(ownerId, { calls: 0, inputTokens, outputTokens });
  if (!reading) return fail();
  await env.DB.prepare("UPDATE report_inbox SET read_status = 'leido', doc_kind = CASE WHEN doc_kind = '' THEN ? ELSE doc_kind END, patient_name = ?, center = ?, radiologist = ?, report_date = ?, exam_date = ?, exam = ?, patient_rut = ?, summary = ? WHERE id = ? AND owner_id = ?")
    .bind(reading.tipoDocumento, reading.paciente, reading.centro, reading.radiologo, reading.fechaInforme || (reading.fechaExamen ? "" : row.mail_date), reading.fechaExamen, reading.examen, reading.rut, reading.resumen, id, ownerId).run();
  return true;
}
