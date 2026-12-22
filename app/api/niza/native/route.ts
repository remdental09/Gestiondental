import { env } from "cloudflare:workers";
import { getChatGPTUser, personalIdOf, spaceRoleOf } from "@/app/chatgpt-auth";
import { aiWithinLimit, trackAi } from "@/app/ai-guard";
import { silentJson, silentResponse } from "@/lib/niza-silent-api";

export const runtime = "edge";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user || !["titular", "admin", "dentista"].includes(spaceRoleOf(user)))
    return silentJson({ error: "Acceso no permitido" }, 403);
  const owner = personalIdOf(user);
  return silentResponse(request, {
    key: env.OPENAI_API_KEY?.trim() ?? "",
    allowed: (kind) => aiWithinLimit(owner, kind, user.email),
    track: async (usage) => {
      await trackAi(owner, usage);
    },
  });
}
