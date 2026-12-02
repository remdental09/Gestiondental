import { isReasoningModel, OPENAI_CORRECTION_MODEL } from "./openai-structure.ts";
import { normalizeDocumentDictation, type DictatableDocumentKind } from "../document-dictation.ts";

const CERTIFICADO_PROMPT = `Eres asistente de un cirujano dentista chileno. Recibirás el dictado (transcripción de voz, a veces coloquial o desordenada) de un CERTIFICADO MÉDICO u odontológico. Ordénalo en los campos del certificado.
Responde un JSON con estas claves (texto; "" si no se dijo):
motivo: lo que se certifica, en una frase clara y formal en lenguaje clínico (por ejemplo «Cirugía de implantes dentales», «Reposo por intervención odontológica», «Atención odontológica realizada el día de hoy»). Si el profesional no dijo el motivo con esas palabras, deduce el tema central de lo que dictó y escríbelo aquí, sin agregar hechos que no dijo.
observaciones: antecedentes o detalles que el profesional dejó consignados (procedimiento, pieza, indicaciones, condición del paciente), redactados con claridad y sin repetir el motivo.
vigencia: solo si se dijo una fecha, plazo o duración (por ejemplo «Reposo por 3 días», «Vigente hasta el 15 de diciembre de 2026»).
Reglas: no inventes ni completes. No agregues diagnósticos, días de reposo, fechas, procedimientos, piezas ni nombres que no se dijeron. Corrige solo errores evidentes de reconocimiento de voz en términos odontológicos y médicos (p. ej. «alvéolo» y no «velo»). Usa «cirujano dentista» y nunca «odontólogo». No incluyas datos del paciente ni del profesional (nombre, RUT): el documento ya los trae. Escribe en español de Chile.`;

const PROMPTS: Record<DictatableDocumentKind, string> = { certificado: CERTIFICADO_PROMPT };

/** Ordena el dictado en los campos del documento. No guarda nada: el clínico revisa y corrige. */
export async function structureDocumentDictation(kind: DictatableDocumentKind, transcript: string, apiKey: string, options: { model?: string; fetcher?: typeof fetch } = {}): Promise<Record<string, string>> {
  const fetcher = options.fetcher ?? fetch;
  const model = options.model || OPENAI_CORRECTION_MODEL;
  const reasoning = isReasoningModel(model);
  const response = await fetcher("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(reasoning ? 40_000 : 20_000),
    body: JSON.stringify({
      model,
      ...(reasoning ? { max_completion_tokens: 6000, reasoning_effort: "low" } : { temperature: 0, max_tokens: 1500 }),
      response_format: { type: "json_object" },
      messages: [{ role: "system", content: PROMPTS[kind] }, { role: "user", content: `Dictado:\n«${transcript.trim()}»` }],
    }),
  });
  if (!response.ok) throw new Error(`OpenAI respondió HTTP ${response.status}.`);
  const payload = await response.json() as { choices?: Array<{ message?: { content?: unknown } }> };
  const content = payload.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) throw new Error("OpenAI no devolvió contenido.");
  let parsed: unknown;
  try { parsed = JSON.parse(content); } catch { throw new Error("La respuesta de OpenAI no tenía el formato esperado."); }
  return normalizeDocumentDictation(kind, parsed);
}
