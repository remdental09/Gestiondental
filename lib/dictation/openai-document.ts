import { isReasoningModel, OPENAI_CORRECTION_MODEL } from "./openai-structure.ts";
import { normalizeDocumentDictation, type DictatableDocumentKind } from "../document-dictation.ts";

const RECETA_PROMPT = `Eres asistente de un cirujano dentista chileno. Recibirás un dictado para completar una receta médica. Organiza únicamente lo que el profesional dijo en los campos del formulario.
Responde un JSON con estas claves:
medicamentos: arreglo de medicamentos, uno por cada fármaco que se nombró. Cada elemento usa estas claves de texto:
- nombre: medicamento y concentración solo si fueron dictados.
- dosis: pauta textual solo si fue dictada; si los campos estructurados bastan, puede quedar vacía.
- via: vía solo si se dijo.
- cantidad: dejar vacía; la aplicación la calcula cuando hay datos suficientes.
- posologia: cantidad por toma, solo si se dijo.
- unidad: unidad exacta que se dijo y que pertenezca a una de estas opciones: ampolla, aplicación, cápsula, comprimido, gota, gr, ml, mg, u.i., parche, pomo, puff, sobre, supositorio, tableta, cucharadita, enjuague, unidad. Si no corresponde a una opción o no se dijo, dejar vacía.
- cada y cadaUnidad: intervalo solo si se dijo; cadaUnidad debe ser hora, día, semana, mes o año.
- duracion y duracionUnidad: duración solo si se dijo; duracionUnidad debe ser hora, día, semana, mes o año.
- indicaciones: instrucciones específicas del medicamento solo si se dictaron.
prescripcion: texto libre adicional que no corresponda a un medicamento estructurado; "" si no hay.
instrucciones: indicaciones generales al paciente; "" si no hay.
Reglas estrictas: no inventes ni completes nombre, concentración, presentación, dosis, unidad, vía, frecuencia, duración, cantidad, diagnóstico ni instrucciones. No calcules la cantidad a dispensar; la app la calcula solo si los datos dictados bastan. Si falta un dato, déjalo vacío. Si se dicta un esquema que no cabe en campos estructurados, conserva la pauta literal en dosis. No conviertas una posibilidad en instrucción. Mantén español de Chile y corrige solo errores evidentes de reconocimiento, sin cambiar el contenido clínico.`;

const CERTIFICADO_PROMPT = `Eres asistente de un cirujano dentista chileno. Recibirás el dictado (transcripción de voz, a veces coloquial o desordenada) de un CERTIFICADO MÉDICO u odontológico que se presentará a recursos humanos, a un empleador o a una aseguradora. No basta con ordenar lo dictado: REDÁCTALO de nuevo como un documento formal.
Responde un JSON con estas claves (texto; "" si no se dijo):
motivo: lo que se certifica, en una sola frase breve, clara y formal en lenguaje clínico (por ejemplo «Cirugía de implantes dentales», «Reposo por intervención odontológica», «Atención odontológica de urgencia»). Si el profesional no dijo el motivo con esas palabras, deduce el tema central de lo que dictó y escríbelo aquí, sin agregar hechos que no dijo.
observaciones: el cuerpo del certificado, en uno o dos párrafos de prosa formal, impersonal y en tercera persona. Comienza con «Se certifica que el paciente» o «Se certifica que la paciente» según se desprenda del dictado (si no se sabe, «Se certifica que el(la) paciente»). Relata en orden cronológico lo dictado (motivo de consulta, atención o procedimientos realizados, piezas, estado actual del tratamiento, indicaciones), reemplazando las expresiones coloquiales por su término clínico y enlazando las ideas con redacción cuidada. Cierra en un párrafo aparte con «Se extiende el presente certificado a petición del interesado, para los fines que estime convenientes.» (con «de la interesada» cuando corresponda).
vigencia: solo si se dijo una fecha, plazo o duración (por ejemplo «Reposo por 3 días», «Vigente hasta el 15 de diciembre de 2026»).
Estilo: afirmaciones precisas, sin muletillas ni ambigüedades. Nunca escribas alternativas como «recibió o se encuentra»: si no está claro si un tratamiento terminó o sigue, usa una forma neutra como «en el contexto de un tratamiento de…».
Reglas: no inventes ni completes. Mejorar la redacción no autoriza a agregar hechos: no agregues diagnósticos, síntomas, días de reposo, incapacidad laboral, pronóstico, fechas, procedimientos, piezas ni nombres que no se dijeron. Conserva los números de pieza tal como se dictaron. Corrige solo errores evidentes de reconocimiento de voz en términos odontológicos y médicos (p. ej. «alvéolo» y no «velo»). Usa «cirujano dentista» y nunca «odontólogo». No incluyas datos del paciente ni del profesional (nombre, RUT): el documento ya los trae. Escribe en español de Chile.`;

const PROMPTS: Record<DictatableDocumentKind, string> = { certificado: CERTIFICADO_PROMPT, receta: RECETA_PROMPT };

/** Se agrega cuando el clínico escribió el texto y pidió «Mejorar redacción con IA». */
const WRITTEN_NOTES: Record<DictatableDocumentKind, string> = {
  certificado: `Esta vez no es un dictado: es el texto que el profesional ESCRIBIÓ en los campos del certificado (donde las reglas dicen «dictado» o «lo dictado», entiende este texto). Mejora la redacción y deja cada cosa en su campo. Conserva TODOS los hechos, fechas, plazos, cifras, piezas, procedimientos e indicaciones escritos: no omitas ninguno ni cambies su sentido. Quita encabezados o rótulos sueltos (por ejemplo «OBSERVACIONES») y frases repetidas. «observaciones» no puede superar 1700 caracteres.`,
  receta: `Esta vez es texto ya escrito por el profesional. Mejora la claridad sin cambiar el medicamento, concentración, presentación, dosis, unidad, vía, frecuencia, duración, cantidad ni instrucciones. No agregues datos ni calcules dosis o cantidades. Conserva cualquier dato que no quepa en los campos estructurados como texto literal en prescripcion o instrucciones.`,
};

/** Ordena el dictado (o mejora el texto escrito, con `written`) en los campos del documento. No guarda nada: el clínico revisa y corrige. */
export async function structureDocumentDictation(kind: DictatableDocumentKind, transcript: string, apiKey: string, options: { model?: string; fetcher?: typeof fetch; written?: boolean } = {}): Promise<Record<string, string>> {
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
      messages: [{ role: "system", content: options.written ? `${PROMPTS[kind]}\n${WRITTEN_NOTES[kind]}` : PROMPTS[kind] }, { role: "user", content: `${options.written ? "Texto escrito por el profesional" : "Dictado"}:\n«${transcript.trim()}»` }],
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
