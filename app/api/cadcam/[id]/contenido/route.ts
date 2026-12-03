import { getChatGPTUser } from "@/app/chatgpt-auth";
import { driveAccessFor } from "@/app/drive-oauth";
import { folderTree } from "@/app/cadcam-drive";
import { fail, ownedFile } from "@/app/cadcam-server";
import { cadcamFormat, cadcamViewable } from "@/lib/cadcam";

export const runtime = "edge";
export const dynamic = "force-dynamic";

/** Archivos que hay dentro de una carpeta que la app subió a Drive (con sus subcarpetas). */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión.", 401);
  const file = await ownedFile((await context.params).id, user.userId);
  if (!file || file.is_folder !== 1) return fail("Carpeta no encontrada.", 404);
  if (file.storage !== "drive") return fail("Esta carpeta está solo vinculada: ábrela en Drive para ver su contenido.", 400);
  const access = await driveAccessFor(user).catch(() => null);
  if (!access) return fail("Conecta de nuevo Google Drive en Configuración para ver esta carpeta.", 409);
  try {
    const { entries, truncated } = await folderTree(access.accessToken, file.drive_id);
    return Response.json({ entries: entries.map(entry => ({ ...entry, viewable: cadcamViewable(cadcamFormat(entry.name)) })), truncated }, { headers: { "Cache-Control": "no-store" } });
  } catch { return fail("No se pudo leer la carpeta en Drive. Revisa que siga en tu Drive.", 502); }
}
