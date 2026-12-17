import { SPACE_ADMIN_ONLY, getChatGPTUser, managesSpace, spaceRoleOf } from "@/app/chatgpt-auth";
import { beginGoogleDriveConnect, googleInboxOAuthMode } from "@/app/drive-oauth";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return new Response("Se requiere iniciar sesión.", { status: 401 });
  if (googleInboxOAuthMode(request)) {
    if (!["titular","admin","dentista"].includes(spaceRoleOf(user))) return new Response(SPACE_ADMIN_ONLY, {status:403});
  } else if (!managesSpace(user)) return new Response(SPACE_ADMIN_ONLY, { status: 403 });
  return beginGoogleDriveConnect(request, user);
}
