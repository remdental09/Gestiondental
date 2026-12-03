import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { driveAccessFor } from "@/app/drive-oauth";
import { childFolder, driveFileInfo, insideFolder, openDriveFile, uploadStreamToDrive } from "@/app/cadcam-drive";
import { downloadHeaders, fail, ownedFile, sameOrigin } from "@/app/cadcam-server";
import { CADCAM_MAX_BYTES, cleanRelativePath } from "@/lib/cadcam";

export const runtime = "edge";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

/** Un archivo de dentro de una carpeta subida a Drive (?f=<id en Drive>). Solo si de verdad está dentro de esa carpeta. */
export async function GET(request: Request, context: Context) {
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión.", 401);
  const folder = await ownedFile((await context.params).id, user.userId);
  const fileId = new URL(request.url).searchParams.get("f") ?? "";
  if (!folder || folder.is_folder !== 1 || folder.storage !== "drive" || !/^[A-Za-z0-9_-]{10,}$/.test(fileId)) return fail("Archivo no encontrado.", 404);
  const access = await driveAccessFor(user).catch(() => null);
  if (!access) return fail("Conecta de nuevo Google Drive en Configuración para abrir este archivo.", 409);
  if (!(await insideFolder(access.accessToken, fileId, folder.drive_id))) return fail("Archivo no encontrado.", 404);
  const [info, response] = await Promise.all([driveFileInfo(access.accessToken, fileId), openDriveFile(access.accessToken, fileId)]);
  if (!response) return fail("El archivo ya no está en tu Drive.", 404);
  return new Response(response.body, { headers: downloadHeaders(info?.name ?? "archivo", Number(info?.size) || undefined) });
}

/** Sube un archivo a la carpeta (?path=<ruta relativa dentro de la carpeta>); el cuerpo es el archivo. Se llama una vez por archivo. */
export async function POST(request: Request, context: Context) {
  const user = await getChatGPTUser();
  const ownerId = user?.userId;
  if (!user || !ownerId) return fail("Inicia sesión.", 401);
  if (!sameOrigin(request)) return fail("Origen no permitido.", 403);
  if (!env.DB) return fail("Base de datos no disponible.", 503);
  const folder = await ownedFile((await context.params).id, ownerId);
  if (!folder || folder.is_folder !== 1 || folder.storage !== "drive") return fail("Carpeta no encontrada.", 404);
  const parts = cleanRelativePath(new URL(request.url).searchParams.get("path"));
  if (!parts) return fail("La ruta del archivo no es válida.");
  const size = Number(request.headers.get("content-length"));
  if (!request.body || !Number.isSafeInteger(size) || size < 1) return fail("No se recibió el archivo (o está vacío).", 411);
  if (size > CADCAM_MAX_BYTES) return fail(`El archivo supera el máximo de ${CADCAM_MAX_BYTES / 1024 / 1024} MB.`, 413);
  const access = await driveAccessFor(user).catch(() => null);
  if (!access) return fail("Conecta de nuevo Google Drive en Configuración.", 409);
  try {
    let parent = folder.drive_id;
    for (const segment of parts.slice(0, -1)) parent = await childFolder(access.accessToken, parent, segment);
    await uploadStreamToDrive(access.accessToken, parent, parts[parts.length - 1], size, request.body);
    await env.DB.prepare("UPDATE cadcam_files SET size = size + ? WHERE id = ? AND owner_id = ?").bind(size, folder.id, ownerId).run();
    return Response.json({ ok: true });
  } catch (error) { return fail(error instanceof Error ? error.message : "No se pudo subir el archivo a Drive.", 502); }
}
