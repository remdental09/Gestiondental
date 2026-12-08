import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { INBOX_KEEP_DAYS } from "@/lib/inbound-mail";
import { chileDay } from "@/lib/chile-day";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const fail = (error: string, status = 400) => Response.json({ error }, { status });

/** Informes recibidos por correo y aún sin asignar, de la cuenta de quien los envió. Los de más de 30 días se borran. */
export async function GET(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión.", 401);
  const summaryOnly = new URL(request.url).searchParams.get("summary") === "1";
  if (!env.DB || (!env.BUCKET && !summaryOnly)) return Response.json(summaryOnly ? { count: 0, medical: 0 } : { items: [] }, { headers: { "Cache-Control": "no-store" } });
  const ownerId = user.personalId ?? user.userId;
  try {
    const limit = new Date(Date.now() - INBOX_KEEP_DAYS * 86_400_000).toISOString();
    if (summaryOnly) {
      // Dos contadores: lo de imagenología (incluye lo que aún se está leyendo) y los exámenes y pases.
      const total = await env.DB.prepare("SELECT COUNT(DISTINCT CASE WHEN doc_kind IN ('examen', 'pase') THEN NULL ELSE message_id END) AS count, COUNT(DISTINCT CASE WHEN doc_kind IN ('examen', 'pase') THEN message_id END) AS medical FROM report_inbox WHERE owner_id = ? AND received_at >= ?").bind(ownerId, limit).first<{ count: number; medical: number }>();
      return Response.json({ count: Number(total?.count ?? 0), medical: Number(total?.medical ?? 0) }, { headers: { "Cache-Control": "no-store" } });
    }
    const old = await env.DB.prepare("SELECT id, object_key FROM report_inbox WHERE owner_id = ? AND received_at < ?").bind(ownerId, limit).all<{ id: number; object_key: string }>();
    for (const row of old.results) {
      await env.BUCKET!.delete(row.object_key);
      await env.DB.prepare("DELETE FROM report_inbox WHERE id = ? AND owner_id = ?").bind(row.id, ownerId).run();
    }
    const rows = await env.DB.prepare("SELECT id, name, content_type, size, subject, received_at, read_status, doc_kind, patient_name, center, radiologist, report_date, exam_date, exam, patient_rut, summary FROM report_inbox WHERE owner_id = ? ORDER BY id DESC LIMIT 100").bind(ownerId)
      .all<{ id: number; name: string; content_type: string; size: number; subject: string; received_at: string; read_status: string; doc_kind: string; patient_name: string; center: string; radiologist: string; report_date: string; exam_date: string; exam: string; patient_rut: string; summary: string }>();
    return Response.json({ items: rows.results.map(row => ({ id: row.id, name: row.name, contentType: row.content_type, size: row.size, subject: row.subject, receivedOn: chileDay(row.received_at), readStatus: row.read_status, docKind: row.doc_kind, patientName: row.patient_name, center: row.center, radiologist: row.radiologist, reportDate: row.report_date, examDate: row.exam_date, exam: row.exam, patientRut: row.patient_rut, summary: row.summary })) }, { headers: { "Cache-Control": "no-store" } });
  } catch { return fail("No se pudo leer la bandeja.", 503); }
}
