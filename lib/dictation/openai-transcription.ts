import { readProviderFailure, logProviderFailure, validTranscriptionKeywords } from "./openai-request-policy.ts";
import { AUDIO_PROVIDER_TIMEOUT_MS } from "./audio-policy.ts";
import { dentalDictionary, transcriptionKeywords, type TranscriptionVocabulary } from "./dental-lexicon.ts";
import { CLINICAL_GLOSSARY, spokenFormsPrompt } from "./clinical-glossary.ts";
import { IMPLANT_BRANDS } from "./implant-brands.ts";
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

const GENERAL_TRANSCRIPTION_PROMPT = "Dictado odontológico en español de Chile. Puede incluir hallazgos, procedimientos, piezas, superficies, pagos y datos administrativos como RUN/RUT, dígito verificador, fecha de nacimiento, correo y teléfono. Conserva nombres, cifras, ceros y unidades tal como se oyen. Un número dental sin etiqueta corresponde a numeración chilena. Usa FDI con punto solo si se dicta FDI, ISO o el punto. No deduzcas equivalencias, dosis ni datos de contacto. En rehabilitación se usan los términos desdentamiento, edéntulo. " + spokenFormsPrompt();
/** La vista en vivo escribe con las mismas reglas que la transcripción final. */
export const LIVE_TRANSCRIPTION_PROMPT = GENERAL_TRANSCRIPTION_PROMPT;
const PRIORITY_TERMS = ["destartraje subgingival", "dígito verificador", "mesial", "distal", "oclusal", "incisal", "vestibular", "palatino", "lingual", "sondaje", "sextante", "gingival", "periodontitis", "caries", "resina", "restauración", "endodoncia", "conductos", "pulpectomía", "pulpotomía", "anestesia", "lidocaína", "articaína", "implante dental", "pilar de cicatrización", "torque", "injerto óseo", "sutura", "zirconio", "disilicato de litio", "cone beam", "tomografía cone beam", "CBCT", "oclusión", "presupuesto", "abono", "RUT", "fecha de nacimiento", "edéntulo", "desdentamiento", "Neoss"];
/**
 * Cada pista viaja como una parte del formulario y OpenAI rechaza el formulario completo cerca de las 1.000 partes
 * (HTTP 400 sin parámetro). Con ~1.160 pistas se rechazaba todo; con 64 se perdía casi todo el glosario.
 */
export const MAX_TRANSCRIPTION_KEYWORDS = 900;
/** Lista corta para reintentar cuando OpenAI rechaza la amplia. */
export const COMPACT_TRANSCRIPTION_KEYWORDS = 64;

const foldKeyword = (term: string) => term.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
let ranks: { glossary: Set<string>; brandNames: Set<string>; brandTerms: Set<string> } | null = null;
/** Orden de utilidad: pistas curadas, glosario clínico, nombres de marcas, resto del diccionario y variantes de marcas. */
function byUsefulness(common: readonly string[]): string[] {
  ranks ??= {
    glossary: new Set(Object.values(CLINICAL_GLOSSARY).flat().map(foldKeyword)),
    brandNames: new Set(IMPLANT_BRANDS.map(({ brand }) => foldKeyword(brand))),
    brandTerms: new Set(dentalDictionary().marcas_y_empresas_de_implantes.map(foldKeyword)),
  };
  const curated = new Set(transcriptionKeywords("base").map(foldKeyword));
  const { glossary, brandNames, brandTerms } = ranks;
  const tiers: string[][] = [[], [], [], [], []];
  for (const term of common) {
    const key = foldKeyword(term);
    tiers[brandNames.has(key) ? 2 : brandTerms.has(key) ? 4 : curated.has(key) ? 0 : glossary.has(key) ? 1 : 3].push(term);
  }
  return tiers.flat();
}

/** Envía una selección acotada de pistas y conserva primero el vocabulario personal. */
export function boundedTranscriptionKeywords(common: readonly string[], personal: readonly string[] = [], limit = MAX_TRANSCRIPTION_KEYWORDS): string[] {
  const commonByKey = new Map(common.map(term => [foldKeyword(term), term]));
  const prioritized = PRIORITY_TERMS.map(term => commonByKey.get(foldKeyword(term))).filter((term): term is string => !!term);
  // Las palabras del usuario nunca ocupan toda la lista.
  const candidates = [...personal.slice(0, Math.min(120, Math.floor(limit * 0.4))), ...prioritized, ...byUsefulness(common)];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const term of validTranscriptionKeywords(candidates)) {
    const normalized = foldKeyword(term);
    if (term.length > 80 || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(term);
    if (result.length >= limit) break;
  }
  return result;
}

/** Los términos que no cupieron como pistas se nombran en el contexto, que admite texto largo. */
function remainingTermsPrompt(common: readonly string[], keywords: readonly string[]): string {
  const sent = new Set(keywords.map(foldKeyword));
  const rest = common.filter(term => !sent.has(foldKeyword(term)));
  return rest.length ? ` Otros términos posibles, solo si se oyen: ${rest.join(", ")}.` : "";
}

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
export class EmptyRecoverySpeech extends Error {
  override name = "EmptyRecoverySpeech";
}

export async function transcribeDentalAudio(audio: Blob, apiKey: string, options: { recoverySeconds?: number; model?: string; fetcher?: typeof fetch; signal?: AbortSignal; /** Contexto opcional para respuestas breves del periodontograma o para órdenes de revisión de una pieza. */ purpose?: "perio" | "tooth_command"; /** Vocabulario del transcriptor: «amplio» (diccionario completo, por defecto) o «base» (solo pistas curadas). */ vocabulary?: TranscriptionVocabulary; /** Palabras del glosario personal del usuario: van primero en las pistas del dictado general. */ personalKeywords?: readonly string[] } = {}): Promise<{ text: string; model: string; vocabulary?: TranscriptionVocabulary }> {
  const deadline = AbortSignal.timeout(AUDIO_PROVIDER_TIMEOUT_MS);
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  // En respuestas breves evitar el formulario amplio y su posible degradación por HTTP 400.
  const brief = options.recoverySeconds !== undefined && options.recoverySeconds <= 8;
  return transcribeAttempt(audio, apiKey, { ...options, vocabulary: brief ? "base" : options.vocabulary, signal });
}

async function transcribeAttempt(audio: Blob, apiKey: string, options: NonNullable<Parameters<typeof transcribeDentalAudio>[2]> & { signal: AbortSignal }, minimal = false): Promise<{ text: string; model: string; vocabulary?: TranscriptionVocabulary }> {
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
  let prompt = perio ? PERIO_TRANSCRIPTION_PROMPT : toothCommand ? TOOTH_COMMAND_PROMPT : GENERAL_TRANSCRIPTION_PROMPT;
  if (!minimal && model === "gpt-transcribe") {
    form.append("languages[]", "es");
    const vocabulary = options.vocabulary ?? "amplio";
    let keywords = validTranscriptionKeywords(perio ? PERIO_TRANSCRIPTION_KEYWORDS : TOOTH_COMMAND_KEYWORDS);
    if (!perio && !toothCommand) {
      const common = transcriptionKeywords(vocabulary);
      keywords = boundedTranscriptionKeywords(common, options.personalKeywords, vocabulary === "base" ? COMPACT_TRANSCRIPTION_KEYWORDS : MAX_TRANSCRIPTION_KEYWORDS);
      if (vocabulary === "amplio") prompt += remainingTermsPrompt(common, keywords);
    }
    for (const phrase of keywords) form.append("keywords[]", phrase);
  } else if (!minimal) {
    form.append("language", "es");
  }
  if (!minimal) form.append("prompt", prompt);
  const response = await (options.fetcher ?? fetch)("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: form,
    signal: options.signal,
  });
  // No devolver cuerpos del proveedor, que podrían contener datos del dictado.
  if (!response.ok) {
    const failure = await readProviderFailure(response);
    // Un rechazo sin parámetro también puede corresponder al contexto opcional. Con el mismo audio y modelo
    // se baja por pasos: lista amplia, lista corta y, al final, sin contexto.
    const retryKeywords = !minimal && model === AUDIO_TRANSCRIPTION_MODEL && !perio && !toothCommand &&
      (options.vocabulary ?? "amplio") === "amplio" && failure.status === 400 && ["", "prompt", "keywords"].includes(failure.param) &&
      ["", "invalid_value", "invalid_parameter", "array_above_max_length", "string_above_max_length", "invalid_request_error"].includes(failure.code);
    const retryContext = !minimal && model === AUDIO_TRANSCRIPTION_MODEL && failure.status === 400 &&
      ["", "prompt", "keywords", "languages"].includes(failure.param) &&
      ["", "invalid_request_error", "invalid_value", "invalid_parameter", "unsupported_parameter", "unsupported_value", "array_above_max_length", "string_above_max_length"].includes(failure.code);
    const retryModel = model === AUDIO_TRANSCRIPTION_MODEL && (response.status === 404 ||
      (response.status === 400 && failure.code === "model_not_found"));
    logProviderFailure("transcription", failure, retryKeywords || retryContext || retryModel);
    if (retryKeywords) {
      return transcribeAttempt(audio, apiKey, { ...options, vocabulary: "base" });
    }
    if (retryContext) {
      return transcribeAttempt(audio, apiKey, options, true);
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
  if (options.recoverySeconds !== undefined && typeof data.text === "string" && !data.text.trim())
    throw new EmptyRecoverySpeech();
  if (typeof data.text !== "string" || !data.text.trim()) throw new Error("No se reconoció voz en la grabación. Intenta dictar de nuevo.");
  if (data.text.length > 8_000) throw new Error("El dictado supera 8.000 caracteres. Divide la atención en grabaciones más cortas.");
  return { text: data.text.trim(), model, ...(!minimal && !perio && !toothCommand && model === "gpt-transcribe" ? { vocabulary: options.vocabulary ?? "amplio" } : {}) };
}
