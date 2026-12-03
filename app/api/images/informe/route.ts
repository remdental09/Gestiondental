// Lee el centro radiológico, el radiólogo, las fechas, el tipo de examen y el nombre del paciente de un informe (PDF o imagen).
// No guarda nada ni lee fichas: a OpenAI va solo el archivo, sin datos de la ficha.
import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { aiWithinLimit, trackAi } from "@/app/ai-guard";
import { readReportWithAi, type ReportAiEnv } from "@/app/report-ai";
import { REPORT_MAX_BYTES, REPORT_TYPES } from "@/lib/report-reading";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const unavailable = (notice: string) => json({ result: null, notice });

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return json({ error: "Inicia sesión para leer el informe." }, 401);
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Origen no permitido." }, 403);
  const file = (await request.formData().catch(() => null))?.get("file");
  if (!(file instanceof File) || !(REPORT_TYPES as readonly string[]).includes(file.type) || !file.size || file.size > REPORT_MAX_BYTES) return json({ error: "Archivo no válido." }, 400);
  if (!(await aiWithinLimit(user.userId, "text", user.email))) return unavailable("Llegaste al límite diario de IA.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  void trackAi(user.userId, { calls: 1 });
  const { reading, notice, inputTokens, outputTokens } = await readReportWithAi(env as unknown as ReportAiEnv, bytes, file.type);
  void trackAi(user.userId, { calls: 0, inputTokens, outputTokens });
  return reading ? json({ result: reading }) : unavailable(notice);
}
