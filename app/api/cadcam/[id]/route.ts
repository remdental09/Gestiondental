import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { driveAccessFor } from "@/app/drive-oauth";
import { openDriveFile } from "@/app/cadcam-drive";
import { downloadHeaders, fail, ownedFile, sameOrigin } from "@/app/cadcam-server";
import { cadcamFileName, cadcamItem, parseCadcamMeta, type CadcamKind, type CadcamRow } from "@/lib/cadcam";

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

// Compare the complete original row inside the update/delete as well as in the review.
const condition = " AND patient_id IS ? AND kind IS ? AND name IS ? AND format IS ? AND size IS ? AND taken_on IS ? AND arch IS ? AND source IS ? AND job IS ? AND software IS ? AND teeth IS ? AND status IS ? AND note IS ? AND added_at IS ? AND storage IS ? AND drive_id IS ? AND is_folder IS ? AND object_key IS ?";
const values = (f:CadcamRow) => [f.patient_id,f.kind,f.name,f.format,f.size,f.taken_on,f.arch,f.source,f.job,f.software,f.teeth,f.status,f.note,f.added_at,f.storage,f.drive_id,f.is_folder,f.object_key];
const matches = (f:CadcamRow,expected:unknown) => expected===undefined || JSON.stringify(cadcamItem(f))===JSON.stringify(expected);

/** Corrige los datos del archivo (nombre, fecha, arcada, trabajo, estado…). */
export async function PATCH(request: Request, context: Context) {
  const ownerId = (await getChatGPTUser())?.userId;
  if (!ownerId) return fail("Inicia sesión.", 401);
  if (!sameOrigin(request)) return fail("Origen no permitido.", 403);
  const file = await ownedFile((await context.params).id, ownerId);
  if (!file || !env.DB) return fail("Archivo no encontrado.", 404);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return fail("Solicitud no válida.");
  if(!matches(file,body.expectedSnapshot))return fail("El archivo cambió. Prepara otra revisión.",409);
  const meta = parseCadcamMeta(file.kind as CadcamKind, body);
  // El nombre de un archivo conserva su extensión real (dice qué formato es); el de una carpeta o enlace es libre.
  const typed = cadcamFileName(body.name);
  const name = file.is_folder === 1 || file.storage === "enlace" || typed.toLowerCase().endsWith(`.${file.format}`) ? typed : `${typed}.${file.format}`;
  const guarded=body.expectedSnapshot!==undefined;
  const result=await env.DB.prepare("UPDATE cadcam_files SET name = ?, taken_on = ?, arch = ?, source = ?, job = ?, software = ?, teeth = ?, status = ?, note = ? WHERE id = ? AND owner_id = ?"+(guarded?condition:""))
    .bind(name, meta.takenOn, meta.arch, meta.source, meta.job, meta.software, meta.teeth, meta.status, meta.note, file.id, ownerId,...(guarded?values(file):[])).run();
  if(result.meta.changes!==1)return fail("El archivo cambió. Prepara otra revisión.",409);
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
  const body=await request.json().catch(()=>null) as {expectedSnapshot?:unknown}|null;
  if(!matches(file,body?.expectedSnapshot))return fail("El archivo cambió. Prepara otra revisión.",409);
  try {
    const guarded=body?.expectedSnapshot!==undefined;
    const removed=await env.DB.prepare("DELETE FROM cadcam_files WHERE id = ? AND owner_id = ?"+(guarded?condition:"")).bind(file.id,ownerId,...(guarded?values(file):[])).run();
    if(removed.meta.changes!==1)return fail("El archivo cambió. Prepara otra revisión.",409);
    if (file.storage === "app" && file.object_key) await env.BUCKET.delete(file.object_key);
    return Response.json({ ok: true, keptInDrive: file.storage !== "app" });
  } catch { return fail("No se pudo quitar el archivo.", 503); }
}
