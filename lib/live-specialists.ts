/** Capacidades que Niza delega a los motores y catálogos de SpeakDent. Todas son de lectura o propuesta. */
export const liveSpecialistNames = new Set(["review_patient_image", "consult_dental_knowledge", "consult_clinical_catalog", "structure_patient_anamnesis", "structure_document_dictation"]);

/** Nunca abrir una propuesta de anamnesis en otra ficha ni reemplazar un formulario en edición. */
export function canReceiveAnamnesisProposal(requestId: unknown, patientId: number, alreadyOpen: boolean, proposal: unknown): boolean {
  return Number.isSafeInteger(requestId) && requestId === patientId && !alreadyOpen && !!proposal && typeof proposal === "object" && !Array.isArray(proposal);
}

export const LIVE_SPECIALIST_INSTRUCTION = "Actúas como coordinadora de los motores de SpeakDent. Para recuperar el original de una imagen de ficha, abre primero la imagen exacta y usa review_patient_image con recover. No confundas retrieved=true con analyzed=true. Si el profesional pide expresamente revisar calidad de una fotografía, usa photo_quality; para observaciones preliminares de una radiografía o captura CBCT 2D solicitadas expresamente usa clinical_description, pide autorización de envío a OpenAI y exige revisión profesional. No diagnostiques ni afirmes revisar un volumen 3D. No repitas automáticamente. Para una evolución nueva abre la ficha y delega una vez en structure_clinical_evolution; para anamnesis dictada o entrevista usa structure_patient_anamnesis; para recetas y certificados dictados usa structure_document_dictation, que prepara el formulario sin guardar; para términos, diagnósticos CIE-11, prestaciones y marcas consulta consult_clinical_catalog. Usa las funciones propias de la app para fichas, agenda, odontograma y documentos. No repitas con otro modelo el análisis que ya hizo el motor. Si devuelve error o dudas sin resolver, explica el límite, pregunta solo lo necesario y usa las herramientas habituales como respaldo con lo que se dijo literalmente; no inventes datos clínicos. Ninguna propuesta se considera guardada hasta que SpeakDent lo confirme.";

export const liveSpecialistFunctions = [
  {
    type: "function" as const, name: "review_patient_image", strict: false,
    description: "Recupera el original autorizado de una imagen ya asociada a la ficha abierta. Lista y abre antes el ID exacto con list_patient_images y open_patient_record. Usa recover para verificar el archivo; photo_quality solo ante solicitud expresa de calidad técnica de una fotografía, no diagnóstico. Para observaciones preliminares de una radiografía o captura CBCT 2D usa clinical_description con autorización explícita de envío a OpenAI. No interpreta volúmenes 3D ni confirma diagnósticos. No guarda.",
    parameters: {type:"object",properties:{patientId:{type:"integer",minimum:1},imageId:{type:"integer",minimum:1},mode:{type:"string",enum:["recover","photo_quality","clinical_description"]}},required:["patientId","imageId","mode"],additionalProperties:false},
  },
  {
    type: "function" as const, name: "consult_clinical_catalog", strict: false,
    description: "Consulta los catálogos odontológicos existentes de SpeakDent: arancel sin precios, diagnósticos CIE-11 verificados, marcas de implantes o vocabulario. Confirma coincidencias, no registra prestaciones ni diagnostica al paciente.",
    parameters: { type: "object", properties: {catalog: {type:"string",enum:["prestacion","diagnostico","marca_implante","termino"]},query: {type:"string"}}, required:["catalog","query"],additionalProperties:false},
  },
  {
    type: "function" as const, name: "consult_dental_knowledge", strict: false,
    description: "Consulta la base de conocimiento odontológico de SpeakDent para verificar terminología, materiales, marcas y especialidades. Devuelve coincidencias, no inventa un diagnóstico para el paciente.",
    parameters: { type: "object", properties: { query: { type: "string", description: "Término o frase clínica a consultar" } }, required: ["query"], additionalProperties: false },
  },
  {
    type: "function" as const, name: "structure_patient_anamnesis", strict: false,
    description: "Delega la entrevista o el dictado de anamnesis al motor especializado de SpeakDent y abre la propuesta directamente en el formulario de la ficha identificada y abierta. Los campos dudosos se destacan para revisión. No guarda; no conviertas inferencias en diagnósticos confirmados.",
    parameters: { type: "object", properties: { patientId: {type:"integer",minimum:1,description:"ID de la ficha identificada y abierta"}, transcript: { type: "string", description: "Relato literal" }, mode: { type: "string", enum: ["interview", "dictation"], description: "Entrevista con el paciente o dictado del profesional" } }, required: ["patientId", "transcript", "mode"], additionalProperties: false },
  },
  {
    type: "function" as const, name: "structure_document_dictation", strict: false,
    description: "Ordena con el motor especializado de documentos una receta o certificado dictado y coloca los campos directamente en el formulario de la ficha abierta para revisión, sin guardar. Si el motor falla, usa fill_clinical_document solo con datos literales dictados.",
    parameters: { type: "object", properties: { patientId: { type: "integer", minimum: 1, description: "ID único resuelto por find_patient. Desde otra sección abre automáticamente la ficha para preparar o consultar. Para guardar, emitir o enviar debe estar abierta." }, kind: { type: "string", enum: ["receta", "certificado"] }, transcript: { type: "string", description: "Texto literal dictado" } }, required: ["kind", "transcript"], additionalProperties: false },
  },
];
