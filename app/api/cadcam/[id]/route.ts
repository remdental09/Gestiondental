import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { driveAccessFor } from "@/app/drive-oauth";
import { openDriveFile } from "@/app/cadcam-drive";
import { downloadHeaders, fail, ownedFile, sameOrigin } from "@/app/cadcam-server";
import { cadcamFileName, cadcamItem, parseCadcamMeta, type CadcamKind } from "@/lib/cadcam";

export const runtime = "edge";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

/** El archivo tal como se subió. Siempre como descarga genérica: nunca se interpreta en el navegador. */
export async function GET(_request: Request, context: Context) {
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión.", 401);
  const file = await ownedFile((await context.params).id, user.userId);
  if (!file) return fail("Archivo no encontrado.", 404);
  if (file.is_folder === 1 || file.storage === "enlace") return fail("Esto es una carpeta: abre sus archivos uno por uno.", 400);
  if (file.storage === "drive") {
    const access = await driveAccessFor(user).catch(() => null);
    if (!access) return fail("Conecta de nuevo Google Drive en Configuración para abrir este archivo.", 409);
    const response = await openDriveFile(access.accessToken, file.drive_id);
    if (!response) return fail("El archivo ya no está en tu Drive (¿lo borraste o lo moviste?).", 404);
    return new Response(response.body, { headers: downloadHeaders(file.name, file.size) });
  }
  if (!env.BUCKET) return fail("Almacenamiento no disponible.", 503);
  const object = await env.BUCKET.get(file.object_key);
  if (!object) return fail("Archivo no disponible.", 404);
  return new Response(object.body, { headers: downloadHeaders(file.name, object.size) });
}

/** Corrige los datos del archivo (nombre, fecha, arcada, trabajo, estado…). */
export async function PATCH(request: Request, context: Context) {
  const ownerId = (await getChatGPTUser())?.userId;
  if (!ownerId) return fail("Inicia sesión.", 401);
  if (!sameOrigin(request)) return fail("Origen no permitido.", 403);
  const file = await ownedFile((await context.params).id, ownerId);
  if (!file || !env.DB) return fail("Archivo no encontrado.", 404);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return fail("Solicitud no válida.");
  const meta = parseCadcamMeta(file.kind as CadcamKind, body);
  // El nombre de un archivo conserva su extensión real (dice qué formato es); el de una carpeta o enlace es libre.
  const typed = cadcamFileName(body.name);
  const name = file.is_folder === 1 || file.storage === "enlace" || typed.toLowerCase().endsWith(`.${file.format}`) ? typed : `${typed}.${file.format}`;
  await env.DB.prepare("UPDATE cadcam_files SET name = ?, taken_on = ?, arch = ?, source = ?, job = ?, software = ?, teeth = ?, status = ?, note = ? WHERE id = ? AND owner_id = ?")
    .bind(name, meta.takenOn, meta.arch, meta.source, meta.job, meta.software, meta.teeth, meta.status, meta.note, file.id, ownerId).run();
  const row = await ownedFile(String(file.id), ownerId);
  return Response.json({ item: row ? cadcamItem(row) : null });
}

/** Quita el registro. Lo guardado en el Drive del profesional no se borra: es suyo y lo gestiona él en Drive. */
export async function DELETE(request: Request, context: Context) {
  const ownerId = (await getChatGPTUser())?.userId;
  if (!ownerId) return fail("Inicia sesión.", 401);
  if (!sameOrigin(request)) return fail("Origen no permitido.", 403);
  if (!env.BUCKET || !env.DB) return fail("Almacenamiento no disponible.", 503);
  const file = await ownedFile((await context.params).id, ownerId);
  if (!file) return fail("Archivo no encontrado.", 404);
  try {
    if (file.storage === "app" && file.object_key) await env.BUCKET.delete(file.object_key);
    await env.DB.prepare("DELETE FROM cadcam_files WHERE id = ? AND owner_id = ?").bind(file.id, ownerId).run();
    return Response.json({ ok: true, keptInDrive: file.storage !== "app" });
  } catch { return fail("No se pudo quitar el archivo.", 503); }
}
