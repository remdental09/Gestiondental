import { env } from "cloudflare:workers";
import { getChatGPTUser, personalIdOf } from "@/app/chatgpt-auth";
import { aiLimitResponse, trackAi } from "@/app/ai-guard";
import { AUDIO_BODY_TIMEOUT_MS, recordingSeconds } from "@/lib/dictation/audio-policy";
import { acquireAudioLease, releaseAudioLease } from "@/lib/dictation/audio-lease";
import { parseTranscriptionVocabulary } from "@/lib/dictation/dental-lexicon";
import { activeTerms, type GlossaryDb } from "@/lib/dictation/personal-glossary-store";
import { AUDIO_TRANSCRIPTION_MODEL, AUDIO_COMPATIBILITY_MODEL, MAX_AUDIO_BYTES, MAX_RECORDING_MS, transcribeDentalAudio } from "@/lib/dictation/openai-transcription";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request) {
  if (!(await getChatGPTUser())) return json({ error: "Inicia sesión para usar el dictado." }, 401);
  let model = env.OPENAI_TRANSCRIPTION_MODEL?.trim() || AUDIO_TRANSCRIPTION_MODEL;
  const available = !!env.OPENAI_API_KEY?.trim();
  let modelAccess: string | undefined;
  // Diagnóstico autenticado sin enviar audio ni consumir una transcripción.
  // Una clave restringida puede permitir audio sin permitir leer /models.
  if (available && new URL(request.url).searchParams.get("probe") === "1") {
    try {
      let response = await fetch(`https://api.openai.com/v1/models/${encodeURIComponent(model)}`, { headers: { Authorization: `Bearer ${env.OPENAI_API_KEY!.trim()}` }, signal: AbortSignal.timeout(8_000) });
      if (response.status === 404 && model === AUDIO_TRANSCRIPTION_MODEL) {
        model = AUDIO_COMPATIBILITY_MODEL;
        response = await fetch(`https://api.openai.com/v1/models/${encodeURIComponent(model)}`, { headers: { Authorization: `Bearer ${env.OPENAI_API_KEY!.trim()}` }, signal: AbortSignal.timeout(8_000) });
      }
      modelAccess = response.ok ? "available" : `unverified_http_${response.status}`;
    } catch { modelAccess = "unverified_network"; }
  }
  return json({ available, provider: "openai", model, maxRecordingMs: MAX_RECORDING_MS, ...(modelAccess ? { modelAccess } : {}) });
}

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return json({ error: "Inicia sesión para transcribir audio." }, 401);
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Origen no permitido." }, 403);
  if (!env.OPENAI_API_KEY?.trim()) return json({ error: "Falta configurar OPENAI_API_KEY en el Worker de Cloudflare para transcribir audio." }, 503);
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data")) return json({ error: "Envía una grabación de audio." }, 415);
  const owner = personalIdOf(user);
  const limited = await aiLimitResponse(user.userId, "audio");
  if (limited) return limited;
  const db = env.DB;
  if (!db) return json({ error: "El servicio de dictado no está disponible. Reintenta en unos momentos." }, 503);
  const token = crypto.randomUUID();
  let leased = false;
  try {
    // Límite real del cuerpo, incluso si no hay Content-Length.
    const limit = MAX_AUDIO_BYTES + 64 * 1024;
    if (Number(request.headers.get("content-length")) > limit) return json({ error: "La grabación supera 10 MB." }, 413);
    const reader = request.body?.getReader();
    if (!reader) return json({ error: "No se recibió audio." }, 400);
    const chunks: Uint8Array[] = [];
    let size = 0;
    let bodyExpired = false;
    const bodyTimer = setTimeout(() => { bodyExpired = true; void reader.cancel().catch(() => {}); }, AUDIO_BODY_TIMEOUT_MS);
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (bodyExpired) return json({ error: "La subida del audio tardó demasiado. Reintenta la grabación." }, 408);
        if (done) break;
        size += value.byteLength;
        if (size > limit) { await reader.cancel(); return json({ error: "La grabación supera 10 MB." }, 413); }
        chunks.push(value);
      }
    } finally { clearTimeout(bodyTimer); }
    const body = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
    const form = await new Response(body, { headers: { "Content-Type": request.headers.get("content-type")! } }).formData();
    const audio = form.get("audio");
    if (!(audio instanceof File)) return json({ error: "No se recibió una grabación de audio." }, 400);
    let seconds: number;
    try { seconds = recordingSeconds(form.get("durationMs"), audio.size); }
    catch { return json({ error: "Duración de grabación inválida. Vuelve a dictar." }, 400); }
    try { leased = await acquireAudioLease(db, owner, token); }
    catch { return json({ error: "El servicio de dictado no está disponible. Reintenta en unos momentos." }, 503); }
    if (!leased) return json({ error: "Ya hay una transcripción en curso. Espera que termine." }, 429);
    // Recheck after acquisition: a previous request may have just consumed the quota.
    const limitedAfterLease = await aiLimitResponse(user.userId, "audio");
    if (limitedAfterLease) return limitedAfterLease;
    const purpose = form.get("purpose");
    // Palabras que este usuario enseñó a su dictado (solo el dictado general; si falla, se sigue sin ellas).
    const personalKeywords = purpose === "perio" || purpose === "tooth_command" ? [] : (await activeTerms(db as unknown as GlossaryDb, personalIdOf(user)).catch(() => [])).map((term) => term.written);
    const result = await transcribeDentalAudio(audio, env.OPENAI_API_KEY.trim(), { model: env.OPENAI_TRANSCRIPTION_MODEL, signal: request.signal, purpose: purpose === "perio" || purpose === "tooth_command" ? purpose : undefined, vocabulary: parseTranscriptionVocabulary(env.DICTATION_VOCABULARY?.trim()), personalKeywords });
    await trackAi(user.userId, { calls: 1, audioSeconds: seconds });
    return json({ ...result, provider: "openai" });
  } catch (cause) {
    return json({ error: cause instanceof Error && cause.name !== "AbortError" && cause.name !== "TimeoutError" ? cause.message : "La transcripción tardó demasiado. Reintenta la grabación." }, 502);
  } finally {
    if (leased) await releaseAudioLease(db, owner, token).catch(() => { /* lease expires automatically */ });
  }
}
