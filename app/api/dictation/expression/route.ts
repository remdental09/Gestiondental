import { env } from "cloudflare:workers";
import { getChatGPTUser, personalIdOf, spaceRoleOf } from "@/app/chatgpt-auth";
import { json, sameOrigin } from "@/app/followup-http";
import { writesClinical } from "@/lib/role-policy";
import { ensureGlossaryTables, type GlossaryDb } from "@/lib/dictation/personal-glossary-store";
import { recordExpression, validReceipt } from "@/lib/dictation/expression-store";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({accepted:false},403);
  const user = await getChatGPTUser();
  if (!user?.userId) return json({accepted:false},401);
  if (!writesClinical(spaceRoleOf(user))) return json({accepted:false},403);
  const db = (env as unknown as { DB?:GlossaryDb }).DB;
  if (!db) return json({accepted:false},503);
  try {
    const raw = await request.text();
    if (raw.length>1024) return json({accepted:false},413);
    const receipt = JSON.parse(raw);
    if (!validReceipt(receipt)) return json({accepted:false},400);
    await ensureGlossaryTables(db);
    return json({accepted:await recordExpression(db,user.userId,personalIdOf(user),receipt)});
  } catch (error) {
    return json({accepted:false},error instanceof SyntaxError ? 400 : 503);
  }
}
