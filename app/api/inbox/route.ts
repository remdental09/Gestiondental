import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { INBOX_KEEP_DAYS, INBOX_MAX_BYTES, INBOX_MAX_PENDING, INBOX_UPLOAD_SUBJECT, SIGNATURE_CHECK_MAX_BYTES, isSignatureImage, pickInboxFiles } from "@/lib/inbound-mail";
import { wordAttachmentsAsPdf } from "@/lib/word-report";
import { checkUploadQuota, type QuotaDb } from "@/lib/space-quota";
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
    // Logos y firmas que llegaron antes de que el correo los filtrara: se quitan solos. Solo imágenes chicas recibidas por correo.
    const small = await env.DB.prepare("SELECT id, object_key FROM report_inbox WHERE owner_id = ? AND from_email <> '' AND content_type IN ('image/png', 'image/jpeg') AND size <= ?").bind(ownerId, SIGNATURE_CHECK_MAX_BYTES).all<{ id: number; object_key: string }>();
    for (const row of small.results) {
      const object = await env.BUCKET!.get(row.object_key).catch(() => null);
      if (!object || !isSignatureImage(new Uint8Array(await object.arrayBuffer()))) continue;
      await env.BUCKET!.delete(row.object_key);
      await env.DB.prepare("DELETE FROM report_inbox WHERE id = ? AND owner_id = ?").bind(row.id, ownerId).run();
    }
    const rows = await env.DB.prepare("SELECT id, name, content_type, size, subject, received_at, read_status, doc_kind, patient_name, center, radiologist, report_date, exam_date, exam, patient_rut, summary FROM report_inbox WHERE owner_id = ? ORDER BY id DESC LIMIT 100").bind(ownerId)
      .all<{ id: number; name: string; content_type: string; size: number; subject: string; received_at: string; read_status: string; doc_kind: string; patient_name: string; center: string; radiologist: string; report_date: string; exam_date: string; exam: string; patient_rut: string; summary: string }>();
    return Response.json({ items: rows.results.map(row => ({ id: row.id, name: row.name, contentType: row.content_type, size: row.size, subject: row.subject, receivedOn: chileDay(row.received_at), readStatus: row.read_status, docKind: row.doc_kind, patientName: row.patient_name, center: row.center, radiologist: row.radiologist, reportDate: row.report_date, examDate: row.exam_date, exam: row.exam, patientRut: row.patient_rut, summary: row.summary })) }, { headers: { "Cache-Control": "no-store" } });
  } catch { return fail("No se pudo leer la bandeja.", 503); }
}

/**
 * Sube a la bandeja un archivo desde el equipo (no todo llega por correo). Queda igual que lo recibido: la lectura
 * con IA se pide después con /leer y el profesional confirma a qué paciente va. `kind` fija en qué bandeja aparece.
 */
export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión.", 401);
  if (request.headers.get("origin") !== new URL(request.url).origin) return fail("Origen no permitido.", 403);
  if (!env.DB || !env.BUCKET) return fail("Almacenamiento no disponible.", 503);
  const ownerId = user.personalId ?? user.userId;
  let key = "";
  try {
    const data = await request.formData();
    const file = data.get("file"), kind = String(data.get("kind") ?? "");
    if (!(file instanceof Blob) || !["", "examen", "pase"].includes(kind)) return fail("Archivo no válido.");
    if (!file.size || file.size > INBOX_MAX_BYTES) return fail("Usa un archivo de hasta 10 MB.", 413);
    // Se mira el contenido real, no solo la extensión: la misma regla que para los adjuntos del correo.
    // Word, LibreOffice, RTF o texto se pasan a PDF con su texto.
    const [picked] = pickInboxFiles(await wordAttachmentsAsPdf([{ filename: String(data.get("name") ?? ""), content: await file.arrayBuffer() }]));
    if (!picked) return fail("Usa un archivo PDF, Word, LibreOffice, RTF, texto, JPG, PNG o WebP.");
    const pending = await env.DB.prepare("SELECT COUNT(*) AS n FROM report_inbox WHERE owner_id = ?").bind(ownerId).first<{ n: number }>();
    if ((pending?.n ?? 0) >= INBOX_MAX_PENDING) return fail("Tienes muchos archivos sin asignar. Asigna o descarta algunos.", 409);
    const quota = await checkUploadQuota(env.DB as unknown as QuotaDb, ownerId, picked.bytes.length);
    if (quota) return fail(quota, 413);
    key = `inbox/${ownerId}/${crypto.randomUUID()}`;
    await env.BUCKET.put(key, picked.bytes, { httpMetadata: { contentType: picked.contentType } });
    const saved = await env.DB.prepare("INSERT INTO report_inbox (owner_id, message_id, from_email, subject, object_key, name, content_type, size, received_at, mail_body, mail_date, doc_kind) VALUES (?, ?, '', ?, ?, ?, ?, ?, ?, '', '', ?)")
      .bind(ownerId, crypto.randomUUID(), INBOX_UPLOAD_SUBJECT, key, picked.name, picked.contentType, picked.bytes.length, new Date().toISOString(), kind).run();
    if (!saved.meta.last_row_id) throw new Error("sin registro");
    return Response.json({ id: saved.meta.last_row_id }, { status: 201 });
  } catch {
    if (key) await env.BUCKET.delete(key).catch(() => undefined);
    return fail("No se pudo subir el archivo. Intenta otra vez.", 503);
  }
}
