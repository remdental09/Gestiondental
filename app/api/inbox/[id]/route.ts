import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { DOC_KINDS } from "@/lib/report-reading";
import { fileDisposition } from "@/lib/word-report";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const fail = (error: string, status = 400) => Response.json({ error }, { status });
type Context = { params: Promise<{ id: string }> };
type Row = { id: number; object_key: string; name: string; content_type: string };

async function owned(id: string, ownerId: string): Promise<Row | null> {
  const key = Number(id);
  if (!Number.isSafeInteger(key) || key < 1 || !env.DB) return null;
  return await env.DB.prepare("SELECT id, object_key, name, content_type FROM report_inbox WHERE id = ? AND owner_id = ?").bind(key, ownerId).first<Row>();
}

export async function GET(_request: Request, context: Context) {
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión.", 401);
  if (!env.BUCKET) return fail("Almacenamiento no disponible.", 503);
  const row = await owned((await context.params).id, user.personalId ?? user.userId);
  if (!row) return fail("Informe no encontrado.", 404);
  const object = await env.BUCKET.get(row.object_key);
  if (!object) return fail("Informe no disponible.", 404);
  return new Response(object.body, { headers: { "Content-Type": row.content_type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": fileDisposition(row.content_type, row.name) } });
}

/** Cambia el tipo de un archivo: así pasa de «Imagenología recibida» a «Exámenes y pases», o al revés. */
export async function PATCH(request: Request, context: Context) {
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión.", 401);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return fail("Origen no permitido.", 403);
  const body = await request.json().catch(() => null) as { docKind?: unknown } | null;
  const docKind = DOC_KINDS.find(kind => kind === body?.docKind);
  if (!docKind) return fail("Tipo de archivo inválido.");
  if (!env.DB) return fail("Base de datos no disponible.", 503);
  const ownerId = user.personalId ?? user.userId;
  const row = await owned((await context.params).id, ownerId);
  if (!row) return fail("Informe no encontrado.", 404);
  try {
    // El estado de lectura no cambia: si falló, se puede reintentar. La lectura respeta el tipo elegido a mano.
    await env.DB.prepare("UPDATE report_inbox SET doc_kind = ? WHERE id = ? AND owner_id = ?").bind(docKind, row.id, ownerId).run();
    return Response.json({ ok: true });
  } catch { return fail("No se pudo cambiar el tipo.", 503); }
}

/** Quita el informe de la bandeja: al guardarlo en una ficha o al descartarlo. */
export async function DELETE(request: Request, context: Context) {
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión.", 401);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return fail("Origen no permitido.", 403);
  if (!env.BUCKET || !env.DB) return fail("Almacenamiento no disponible.", 503);
  const ownerId = user.personalId ?? user.userId;
  const row = await owned((await context.params).id, ownerId);
  if (!row) return fail("Informe no encontrado.", 404);
  try {
    await env.BUCKET.delete(row.object_key);
    await env.DB.prepare("DELETE FROM report_inbox WHERE id = ? AND owner_id = ?").bind(row.id, ownerId).run();
    return Response.json({ ok: true });
  } catch { return fail("No se pudo quitar el informe.", 503); }
}
