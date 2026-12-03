import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { cadcamFileName, cadcamItem, parseCadcamMeta, type CadcamKind, type CadcamRow } from "@/lib/cadcam";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const fail = (error: string, status = 400) => Response.json({ error }, { status });
type Context = { params: Promise<{ id: string }> };
type Owned = { id: number; kind: string; object_key: string; name: string; format: string };
async function owned(id: string, ownerId: string) {
  const key = Number(id);
  if (!env.DB || !Number.isSafeInteger(key) || key < 1) return null;
  return env.DB.prepare("SELECT id, kind, object_key, name, format FROM cadcam_files WHERE id = ? AND owner_id = ?").bind(key, ownerId).first<Owned>();
}
const sameOrigin = (request: Request) => request.headers.get("origin") === new URL(request.url).origin;

/** El archivo tal como se subió. Siempre como descarga genérica: nunca se interpreta en el navegador. */
export async function GET(_request: Request, context: Context) {
  const ownerId = (await getChatGPTUser())?.userId;
  if (!ownerId) return fail("Inicia sesión.", 401);
  if (!env.BUCKET) return fail("Almacenamiento no disponible.", 503);
  const file = await owned((await context.params).id, ownerId);
  if (!file) return fail("Archivo no encontrado.", 404);
  const object = await env.BUCKET.get(file.object_key);
  if (!object) return fail("Archivo no disponible.", 404);
  const ascii = file.name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return new Response(object.body, { headers: { "Content-Type": "application/octet-stream", "Content-Length": String(object.size), "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff", "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name)}` } });
}

/** Corrige los datos del archivo (nombre, fecha, arcada, trabajo, estado…). */
export async function PATCH(request: Request, context: Context) {
  const ownerId = (await getChatGPTUser())?.userId;
  if (!ownerId) return fail("Inicia sesión.", 401);
  if (!sameOrigin(request)) return fail("Origen no permitido.", 403);
  const file = await owned((await context.params).id, ownerId);
  if (!file || !env.DB) return fail("Archivo no encontrado.", 404);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return fail("Solicitud no válida.");
  const meta = parseCadcamMeta(file.kind as CadcamKind, body);
  // El nombre conserva la extensión real: es lo que dice qué formato es el archivo.
  const typed = cadcamFileName(body.name);
  const name = typed.toLowerCase().endsWith(`.${file.format}`) ? typed : `${typed}.${file.format}`;
  await env.DB.prepare("UPDATE cadcam_files SET name = ?, taken_on = ?, arch = ?, source = ?, job = ?, software = ?, teeth = ?, status = ?, note = ? WHERE id = ? AND owner_id = ?")
    .bind(name, meta.takenOn, meta.arch, meta.source, meta.job, meta.software, meta.teeth, meta.status, meta.note, file.id, ownerId).run();
  const row = await env.DB.prepare("SELECT id, patient_id, kind, name, format, size, taken_on, arch, source, job, software, teeth, status, note, added_at FROM cadcam_files WHERE id = ? AND owner_id = ?").bind(file.id, ownerId).first<CadcamRow>();
  return Response.json({ item: row ? cadcamItem(row) : null });
}

export async function DELETE(request: Request, context: Context) {
  const ownerId = (await getChatGPTUser())?.userId;
  if (!ownerId) return fail("Inicia sesión.", 401);
  if (!sameOrigin(request)) return fail("Origen no permitido.", 403);
  if (!env.BUCKET || !env.DB) return fail("Almacenamiento no disponible.", 503);
  const file = await owned((await context.params).id, ownerId);
  if (!file) return fail("Archivo no encontrado.", 404);
  try {
    await env.BUCKET.delete(file.object_key);
    await env.DB.prepare("DELETE FROM cadcam_files WHERE id = ? AND owner_id = ?").bind(file.id, ownerId).run();
    return Response.json({ ok: true });
  } catch { return fail("No se pudo quitar el archivo.", 503); }
}
