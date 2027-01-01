import { env } from "cloudflare:workers";
import { getChatGPTUser, personalIdOf } from "@/app/chatgpt-auth";
import { aiLimitResponse, trackAi } from "@/app/ai-guard";
import { boundedTranscriptionKeywords, LIVE_TRANSCRIPTION_PROMPT } from "@/lib/dictation/openai-transcription";
import { activeTerms, type GlossaryDb } from "@/lib/dictation/personal-glossary-store";
import { logProviderFailure, readProviderFailure } from "@/lib/dictation/openai-request-policy";
import { transcriptionKeywords } from "@/lib/dictation/dental-lexicon";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * La duración real ocurre fuera del Worker. Se descuenta un minuto por sesión: reservar los cuatro posibles
 * agotaba el cupo diario (y con él la transcripción final) a los ~48 dictados de un minuto.
 */
const LIVE_RESERVED_SECONDS = 60;
/** Con glosario y palabras del usuario; «básica» es la configuración corta de respaldo. */
const LIVE_KEYWORDS = 300;
const BASIC_KEYWORDS = 32;
const BASIC_PROMPT = "Dictado clínico odontológico en español de Chile. Conserva piezas, superficies, cifras, unidades y negaciones.";

/** Credencial efímera solo para la vista previa. La nota final usa el audio completo. */
export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return json({ error: "Inicia sesión para dictar." }, 401);
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Origen no permitido." }, 403);
  const key = env.OPENAI_API_KEY?.trim();
  if (!key) return json({ error: "Dictado en vivo no disponible." }, 503);
  const limited = await aiLimitResponse(user.userId, "audio");
  if (limited) return limited;
  // Identificador estable y opaco. Nunca se envían datos de la ficha en el contexto.
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(personalIdOf(user)));
  const safetyId = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
  // Palabras que este usuario enseñó a su dictado: las mismas que recibe la transcripción final.
  const personal = env.DB ? (await activeTerms(env.DB as unknown as GlossaryDb, personalIdOf(user)).catch(() => [])).map(term => term.written) : [];
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(12_000)]);
  const createSecret = (basic: boolean) => fetch("https://api.openai.com/v1/realtime/client_secrets", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "OpenAI-Safety-Identifier": safetyId },
      body: JSON.stringify({
        expires_after: { anchor: "created_at", seconds: 60 },
        session: {
          type: "transcription",
          audio: { input: {
            transcription: {
              // «medium» da al modelo más contexto antes de escribir, por unas décimas de segundo.
              model: "gpt-live-transcribe", languages: ["es"], delay: basic ? "low" : "medium",
              prompt: basic ? BASIC_PROMPT : LIVE_TRANSCRIPTION_PROMPT,
              keywords: basic ? boundedTranscriptionKeywords(transcriptionKeywords("base"), [], BASIC_KEYWORDS)
                : boundedTranscriptionKeywords(transcriptionKeywords("amplio"), personal, LIVE_KEYWORDS),
            },
            turn_detection: null,
          } },
        },
      }),
      signal,
    });
  try {
    const basic = new URL(request.url).searchParams.get("basico") === "1";
    let response = await createSecret(basic);
    if (!response.ok) {
      const retry = !basic && response.status === 400;
      logProviderFailure("live-transcription", await readProviderFailure(response), retry);
      if (retry) {
        response = await createSecret(true);
        if (!response.ok) logProviderFailure("live-transcription", await readProviderFailure(response), false);
      }
    }
    if (!response.ok) return json({ error: "La vista en vivo no está disponible. Se conserva la grabación." }, 503);
    const data = await response.json() as { value?: unknown };
    if (typeof data.value !== "string" || !data.value.startsWith("ek_")) return json({ error: "No se pudo iniciar la vista en vivo." }, 503);
    await trackAi(user.userId, { calls: 1, audioSeconds: LIVE_RESERVED_SECONDS });
    return json({ value: data.value });
  } catch {
    return json({ error: "No se pudo iniciar la vista en vivo." }, 503);
  }
}
