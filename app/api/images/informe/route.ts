// Lee el centro radiológico, las fechas y el tipo de examen de un informe (PDF o imagen). No guarda nada ni lee fichas:
// a OpenAI va el archivo del informe, sin el nombre del paciente que el profesional haya escrito aparte.
import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { aiWithinLimit, trackAi } from "@/app/ai-guard";
import { OPENAI_STRUCTURE_MODEL, isReasoningModel } from "@/lib/dictation/openai-structure";
import { REPORT_MAX_BYTES, REPORT_PROMPT, REPORT_SCHEMA, REPORT_TYPES, parseReport } from "@/lib/report-reading";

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
  const key = env.OPENAI_API_KEY?.trim();
  if (!key) return unavailable("La lectura con IA no está configurada.");
  if (!(await aiWithinLimit(user.userId, "text", user.email))) return unavailable("Llegaste al límite diario de IA.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const dataUrl = `data:${file.type};base64,${btoa(binary)}`;
  const model = (env as unknown as Record<string, string | undefined>).OPENAI_VISION_MODEL?.trim() || OPENAI_STRUCTURE_MODEL;
  const part = file.type === "application/pdf"
    ? { type: "file", file: { filename: "informe.pdf", file_data: dataUrl } }
    : { type: "image_url", image_url: { url: dataUrl, detail: "high" } };
  try {
    void trackAi(user.userId, { calls: 1 });
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(45_000),
      body: JSON.stringify({
        model, store: false,
        messages: [{ role: "system", content: REPORT_PROMPT }, { role: "user", content: [{ type: "text", text: "Lee los datos de identificación de este informe." }, part] }],
        response_format: { type: "json_schema", json_schema: { name: "datos_informe", strict: true, schema: REPORT_SCHEMA } },
        ...(isReasoningModel(model) ? { max_completion_tokens: 3000, reasoning_effort: "low" } : { temperature: 0, max_tokens: 300 }),
      }),
    });
    if (!response.ok) return unavailable("La IA no respondió.");
    const data = await response.json() as { choices?: Array<{ message?: { content?: string } }>; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    void trackAi(user.userId, { calls: 0, inputTokens: data.usage?.prompt_tokens, outputTokens: data.usage?.completion_tokens });
    const result = parseReport(JSON.parse(data.choices?.[0]?.message?.content ?? "null"));
    return result ? json({ result }) : unavailable("La IA no entregó una respuesta legible.");
  } catch { return unavailable("La IA no respondió."); }
}
