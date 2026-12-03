import { getChatGPTUser } from "@/app/chatgpt-auth";
import { drivePickerFor } from "@/app/drive-oauth";
import { fail } from "@/app/cadcam-server";

export const runtime = "edge";
export const dynamic = "force-dynamic";

/** Lo que el navegador necesita para abrir el selector de archivos de Google Drive. El token dura cerca de una hora y solo vale para drive.file. */
export async function GET() {
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión.", 401);
  const picker = await drivePickerFor(user).catch(() => null);
  if (!picker) return fail("El selector de Drive no está disponible. Revisa que Google Drive esté conectado.", 409);
  return Response.json(picker, { headers: { "Cache-Control": "no-store" } });
}
