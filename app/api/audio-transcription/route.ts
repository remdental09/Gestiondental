import { env, waitUntil } from "cloudflare:workers";
import { getChatGPTUser, personalIdOf } from "@/app/chatgpt-auth";
import { budgetPdfDigest } from "@/lib/budget-document-proof";
import { aiLimitResponse, trackAi } from "@/app/ai-guard";
import { AUDIO_BODY_TIMEOUT_MS, recordingSeconds } from "@/lib/dictation/audio-policy";
import { AudioLeaseError, withAudioLease, cancelAudioRecovery, validRecoveryRequestId, recoveryLeaseToken, NIZA_RECOVERY_LEASE_MS, NIZA_RECOVERY_SERVER_TIMEOUT_MS } from "@/lib/dictation/audio-lease";
import { parseTranscriptionVocabulary } from "@/lib/dictation/dental-lexicon";
import { activeTerms, type GlossaryDb } from "@/lib/dictation/personal-glossary-store";
import { EmptyRecoverySpeech, AUDIO_TRANSCRIPTION_MODEL, AUDIO_COMPATIBILITY_MODEL, MAX_AUDIO_BYTES, MAX_RECORDING_MS, transcribeDentalAudio } from "@/lib/dictation/openai-transcription";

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

/** A separate, authenticated cancellation survives a browser's aborted audio upload.
 * It cannot cancel another account, a normal dictation, or a different recovery ID. */
export async function DELETE(request:Request){
  const user=await getChatGPTUser();
  if(!user)return json({code:"audio_auth"},401);
  if(request.headers.get("origin")!==new URL(request.url).origin)return json({code:"audio_auth"},403);
  const db=env.DB;if(!db)return json({code:"audio_unavailable"},503);
  const id=new URL(request.url).searchParams.get("recoveryId");
  if(!validRecoveryRequestId(id))return json({code:"audio_invalid"},400);
  const job=Promise.resolve().then(()=>cancelAudioRecovery(db,personalIdOf(user),recoveryLeaseToken(id)));
  waitUntil(job.catch(()=>undefined));
  try{await job;return json({cancelled:true});}catch{return json({code:"audio_unavailable"},503);}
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
    const purpose = form.get("purpose");
    if(purpose==="niza_comparison"&&form.get("scope")!==await budgetPdfDigest(new TextEncoder().encode(JSON.stringify([user.userId,personalIdOf(user)]))))
      return json({error:"Cambió la sesión."},403);
    const recovery=purpose==="niza_recovery";
    const id=form.get("recoveryId");
    if(recovery&&!validRecoveryRequestId(id))return json({error:"Identificador de rescate inválido.",code:"audio_invalid"},400);
    const token=recovery&&validRecoveryRequestId(id)?recoveryLeaseToken(id):crypto.randomUUID();
    if(recovery&&seconds>35)return json({error:"El tramo de rescate excede su duración.",code:"audio_invalid"},400);
    const signal=recovery?AbortSignal.any([request.signal,AbortSignal.timeout(NIZA_RECOVERY_SERVER_TIMEOUT_MS)]):request.signal;
    return await withAudioLease({db,owner,token,signal,retain:waitUntil,leaseMs:recovery?NIZA_RECOVERY_LEASE_MS:undefined,recovery,work:async signal=>{
      // Recheck after acquisition: a previous request may have just consumed the quota.
      const limitedAfterLease = await aiLimitResponse(user.userId, "audio");
      if (limitedAfterLease) return limitedAfterLease;
      signal.throwIfAborted();
      // Palabras que este usuario enseñó a su dictado (solo el dictado general; si falla, se sigue sin ellas).
      const personalKeywords = purpose === "perio" || purpose === "tooth_command" ? [] : (await activeTerms(db as unknown as GlossaryDb, personalIdOf(user)).catch(() => [])).map((term) => term.written);
      signal.throwIfAborted();
      const result = await transcribeDentalAudio(audio, env.OPENAI_API_KEY!.trim(), { recoverySeconds: recovery ? seconds : undefined, model: env.OPENAI_TRANSCRIPTION_MODEL, signal, purpose: purpose === "perio" || purpose === "tooth_command" ? purpose : undefined, vocabulary: parseTranscriptionVocabulary(env.DICTATION_VOCABULARY?.trim()), personalKeywords });
      await trackAi(user.userId, { calls: 1, audioSeconds: seconds });
      return json({ ...result, provider: "openai" });
    }});
  } catch (cause) {
    if(cause instanceof EmptyRecoverySpeech)return json({code:"audio_no_speech"},422);
    if(cause instanceof AudioLeaseError)return cause.kind==="cancelled"?json({code:"audio_cancelled"},499):cause.kind==="busy"
      ?json({error:"Ya hay una transcripción en curso. Espera que termine.",code:"audio_busy"},429)
      :json({error:"El servicio de dictado no está disponible. Reintenta en unos momentos.",code:"audio_unavailable"},503);
    if(request.signal.aborted)return json({error:"La transcripción se canceló.",code:"audio_cancelled"},499);
    if(cause instanceof Error&&cause.name==="TimeoutError")return json({error:"La transcripción tardó demasiado. Reintenta la grabación.",code:"audio_timeout"},408);
    return json({ error: cause instanceof Error && cause.name !== "AbortError" && cause.name !== "TimeoutError" ? cause.message : "La transcripción tardó demasiado. Reintenta la grabación." }, 502);
  }
}
