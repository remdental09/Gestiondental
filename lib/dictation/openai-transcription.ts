import { readProviderFailure, logProviderFailure, validTranscriptionKeywords } from "./openai-request-policy.ts";
import { TOOTH_NUMBERING_PROMPT } from "./clinical-writing.ts";
import { AUDIO_PROVIDER_TIMEOUT_MS } from "./audio-policy.ts";
import { transcriptionKeywords, type TranscriptionVocabulary } from "./dental-lexicon.ts";
import { spokenFormsPrompt } from "./clinical-glossary.ts";
import { PERIO_TRANSCRIPTION_KEYWORDS, PERIO_TRANSCRIPTION_PROMPT } from "./perio-voice.ts";
import { voiceReviewApprovalPhrase } from "./voice-answer.ts";

export const AUDIO_TRANSCRIPTION_MODEL = "gpt-transcribe";
/** Respaldo si la cuenta aún no expone gpt-transcribe. */
export const AUDIO_COMPATIBILITY_MODEL = "gpt-4o-transcribe";
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
export const MAX_RECORDING_MS = 4 * 60 * 1000;
const EXTENSIONS: Record<string, string> = { "audio/webm": "webm", "video/webm": "webm", "audio/mp4": "m4a", "video/mp4": "mp4", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav" };
const TOOTH_COMMAND_KEYWORDS = ["correcto", "correcta", "rectificar", "repetir", "mesial", "distal", "palatino", "oclusal", "incisal", "guardar diagnóstico y plan"];
const TOOTH_COMMAND_PROMPT = `Orden breve de un odontólogo en español de Chile, después de escuchar una respuesta sobre una sola pieza dental. Transcribe literalmente la orden corta. «Correcto» por sí solo confirma la respuesta: después del diagnóstico pasa al plan; después del plan prepara la propuesta; y en la confirmación final guarda el diagnóstico y el plan. Otras órdenes: «rectificar», «repetir», «mesial», «distal», «palatino», «oclusal» e «incisal». No completes ni deduzcas una orden que no se oiga. El silencio no es confirmación. La frase de aprobación esperada es «${voiceReviewApprovalPhrase("diagnosis").toLowerCase()}».`;

/** Las palabras que el usuario enseñó van primero, sin repetir las del diccionario común. */
export function withPersonalKeywords(common: readonly string[], personal: readonly string[] = []): string[] {
  const seen = new Set(common.map((term) => term.toLowerCase()));
  const own = [...new Set(personal.map((term) => term.trim()).filter((term) => term && !seen.has(term.toLowerCase())))].slice(0, 120);
  return [...own, ...common];
}

export function audioExtension(type: string): string | null {
  return EXTENSIONS[type.split(";")[0].trim().toLowerCase()] ?? null;
}

/** Solo audio y vocabulario general: nunca se añade identidad ni ficha previa al contexto. */
export async function transcribeDentalAudio(audio: Blob, apiKey: string, options: { model?: string; fetcher?: typeof fetch; signal?: AbortSignal; /** Contexto opcional para respuestas breves del periodontograma o para órdenes de revisión de una pieza. */ purpose?: "perio" | "tooth_command"; /** Vocabulario del transcriptor: «amplio» (diccionario completo, por defecto) o «base» (solo pistas curadas). */ vocabulary?: TranscriptionVocabulary; /** Palabras del glosario personal del usuario: van primero en las pistas del dictado general. */ personalKeywords?: readonly string[] } = {}): Promise<{ text: string; model: string; vocabulary?: TranscriptionVocabulary }> {
  const deadline = AbortSignal.timeout(AUDIO_PROVIDER_TIMEOUT_MS);
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  return transcribeAttempt(audio, apiKey, { ...options, signal });
}

async function transcribeAttempt(audio: Blob, apiKey: string, options: NonNullable<Parameters<typeof transcribeDentalAudio>[2]> & { signal: AbortSignal }): Promise<{ text: string; model: string; vocabulary?: TranscriptionVocabulary }> {
  options.signal.throwIfAborted();
  const perio = options.purpose === "perio";
  const toothCommand = options.purpose === "tooth_command";
  const extension = audioExtension(audio.type);
  if (!extension || !audio.size || audio.size > MAX_AUDIO_BYTES) throw new Error("Audio vacío, demasiado grande o en un formato no compatible.");
  const model = options.model?.trim() || AUDIO_TRANSCRIPTION_MODEL;
  const form = new FormData();
  form.append("file", audio, `dictado.${extension}`);
  form.append("model", model);
  form.append("response_format", "json");
  form.append("prompt", perio ? PERIO_TRANSCRIPTION_PROMPT : toothCommand ? TOOTH_COMMAND_PROMPT : TOOTH_NUMBERING_PROMPT + "\n\nConsulta odontológica en español de Chile. El dictado puede incluir procedimientos, hallazgos, piezas dentales, superficies, medidas, presupuestos, pagos y datos administrativos explícitos como RUN/RUT, dígito verificador, fecha de nacimiento, correo electrónico y teléfono. Transcribe cada nombre, cifra y cero en el orden pronunciado; no completes ni deduzcas identidades, números o datos de contacto. Terminología: mesial, distal, palatino, lingual, vestibular, oclusal, incisal, cervical, destartraje, detartraje, supragingival, subgingival, pulpa, encía, pulpectomía, pulpotomía, ligamento periodontal, sondaje, seis grupos periodontales, pulido coronario, cirugía bucal, flapless, colgajo mucoperióstico, odontosección, alveoloplastia, sutura Vicryl o poliglactina 910, Vicryl Rapide, Monocryl, PDS, Prolene, nylon, poliamida, seda quirúrgica, calibres 3-0 y 4-0, injerto óseo, membrana, vidrio ionómero, desdentado, desdentamiento, edéntulo, edentulismo, brecha edéntula, disilicato de litio, zirconio, carillas, hilo retractor, silicona por adición, poste de fibra, perno muñón, pilar de cicatrización, tornillo de cobertura, torque de inserción en Newton centímetro, MTA, Biodentine, Bio-Oss, cone beam, CBCT, hemostasia, tubos de anestesia, tubete anestésico, lidocaína, articaína, paciente abonó, dejó la mitad, 50 por ciento del presupuesto, monto pagado. Conserva nombres de materiales, marcas de implantes y cifras tal como se dictaron; no completes dosis ni calibres. " + spokenFormsPrompt());
  if (model === "gpt-transcribe") {
    form.append("languages[]", "es");
    for (const phrase of validTranscriptionKeywords(perio ? PERIO_TRANSCRIPTION_KEYWORDS : toothCommand ? TOOTH_COMMAND_KEYWORDS : withPersonalKeywords(transcriptionKeywords(options.vocabulary ?? "amplio"), options.personalKeywords))) form.append("keywords[]", phrase);
  } else {
    form.append("language", "es");
  }
  const response = await (options.fetcher ?? fetch)("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: form,
    signal: options.signal,
  });
  // No devolver cuerpos del proveedor, que podrían contener datos del dictado.
  if (!response.ok) {
    const failure = await readProviderFailure(response);
    // Reducir el vocabulario solo si el proveedor identifica esa lista como causa.
    const retryKeywords = failure.status === 400 && failure.param === "keywords" &&
      ["invalid_value", "invalid_parameter", "array_above_max_length", "string_above_max_length", "invalid_request_error"].includes(failure.code) &&
      model === "gpt-transcribe" && !perio && !toothCommand && (options.vocabulary ?? "amplio") === "amplio";
    const retryModel = response.status === 404 && model === AUDIO_TRANSCRIPTION_MODEL;
    logProviderFailure("transcription", failure, retryKeywords || retryModel);
    if (retryKeywords) {
      return transcribeAttempt(audio, apiKey, { ...options, vocabulary: "base" });
    }
    if (retryModel) {
      return transcribeAttempt(audio, apiKey, { ...options, model: AUDIO_COMPATIBILITY_MODEL });
    }
    if (response.status === 401 || response.status === 403) throw new Error("La clave de OpenAI no tiene acceso a la transcripción de audio.");
    if (response.status === 429) throw new Error("OpenAI alcanzó su límite o no tiene saldo disponible. Puedes reintentar la grabación.");
    if (response.status === 400 || response.status === 404) throw new Error("OpenAI no aceptó el audio o el modelo de transcripción configurado.");
    throw new Error("OpenAI no pudo transcribir el audio. Puedes reintentar la grabación.");
  }
  const data = await response.json() as { text?: unknown };
  if (typeof data.text !== "string" || !data.text.trim()) throw new Error("No se reconoció voz en la grabación. Intenta dictar de nuevo.");
  if (data.text.length > 8_000) throw new Error("El dictado supera 8.000 caracteres. Divide la atención en grabaciones más cortas.");
  return { text: data.text.trim(), model, ...(!perio && !toothCommand && model === "gpt-transcribe" ? { vocabulary: options.vocabulary ?? "amplio" } : {}) };
}
