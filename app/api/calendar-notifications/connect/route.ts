import { SPACE_ADMIN_ONLY, getChatGPTUser, managesSpace } from "@/app/chatgpt-auth";
import { beginCalendarNotificationsConnect } from "@/app/drive-oauth";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return new Response("Se requiere iniciar sesión.", { status: 401 });
  if (!managesSpace(user)) return new Response(SPACE_ADMIN_ONLY, { status: 403 });
  if (request.headers.get("origin") !== new URL(request.url).origin) return new Response("Origen no permitido.", { status: 403 });
  const form = await request.formData().catch(() => null);
  const account = form?.get("account");
  if (typeof account !== "string") return new Response("Cuenta inválida.", { status: 400 });
  return beginCalendarNotificationsConnect(request, user, account);
}
