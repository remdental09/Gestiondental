// Reconoce el TIPO de una imagen antes de guardarla como radiografía. No lee fichas ni guarda nada: a OpenAI va solo
// una copia reducida de la imagen, sin el nombre del paciente ni lo que pidió el profesional.
import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { aiWithinLimit, trackAi } from "@/app/ai-guard";
import { OPENAI_STRUCTURE_MODEL, isReasoningModel } from "@/lib/dictation/openai-structure";
import { RECOGNITION_MAX_BYTES, RECOGNITION_PROMPT, RECOGNITION_SCHEMA, parseRecognition } from "@/lib/radiograph-recognition";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const unavailable = (notice: string) => json({ result: null, notice });

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return json({ error: "Inicia sesión para verificar la imagen." }, 401);
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Origen no permitido." }, 403);
  const image = (await request.formData().catch(() => null))?.get("image");
  if (!(image instanceof File) || image.type !== "image/jpeg" || !image.size || image.size > RECOGNITION_MAX_BYTES) return json({ error: "Imagen no válida." }, 400);
  const key = env.OPENAI_API_KEY?.trim();
  if (!key) return unavailable("La verificación con IA no está configurada.");
  if (!(await aiWithinLimit(user.userId, "text", user.email))) return unavailable("Llegaste al límite diario de IA.");
  const bytes = new Uint8Array(await image.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const model = (env as unknown as Record<string, string | undefined>).OPENAI_VISION_MODEL?.trim() || OPENAI_STRUCTURE_MODEL;
  try {
    void trackAi(user.userId, { calls: 1 });
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({
        model, store: false,
        messages: [
          { role: "system", content: RECOGNITION_PROMPT },
          { role: "user", content: [{ type: "text", text: "Clasifica esta imagen." }, { type: "image_url", image_url: { url: `data:image/jpeg;base64,${btoa(binary)}`, detail: "high" } }] },
        ],
        response_format: { type: "json_schema", json_schema: { name: "tipo_imagen", strict: true, schema: RECOGNITION_SCHEMA } },
        ...(isReasoningModel(model) ? { max_completion_tokens: 2000, reasoning_effort: "low" } : { temperature: 0, max_tokens: 100 }),
      }),
    });
    if (!response.ok) return unavailable("La IA no respondió.");
    const data = await response.json() as { choices?: Array<{ message?: { content?: string } }>; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    void trackAi(user.userId, { calls: 0, inputTokens: data.usage?.prompt_tokens, outputTokens: data.usage?.completion_tokens });
    const result = parseRecognition(JSON.parse(data.choices?.[0]?.message?.content ?? "null"));
    return result ? json({ result }) : unavailable("La IA no entregó una respuesta legible.");
  } catch { return unavailable("La IA no respondió."); }
}
