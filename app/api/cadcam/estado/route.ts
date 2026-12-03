import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { driveConnectedEmail, drivePickerEnabled } from "@/app/drive-oauth";
import { fail } from "@/app/cadcam-server";
import { getQuotaStatus } from "@/lib/space-quota";

export const runtime = "edge";
export const dynamic = "force-dynamic";

/** Espacio que usa la cuenta en la app y si hay un Drive conectado donde guardar los archivos CAD/CAM. */
export async function GET() {
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión.", 401);
  if (!env.DB) return fail("Base de datos no disponible.", 503);
  const [quota, email] = await Promise.all([getQuotaStatus(env.DB, user.userId), driveConnectedEmail(user).catch(() => null)]);
  return Response.json({ usedBytes: quota.usedBytes, quotaBytes: quota.quotaBytes, pct: quota.pct, warning: quota.warning, exceeded: quota.exceeded, drive: { connected: Boolean(email), email, picker: Boolean(email) && drivePickerEnabled() } }, { headers: { "Cache-Control": "no-store" } });
}
