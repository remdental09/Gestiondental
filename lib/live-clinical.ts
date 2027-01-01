import { clinicOperationsTool } from "@/lib/live-clinic-operations";
import { specialtyManageTool, financeManageTool } from "@/lib/live-specialty-actions";
import { appointmentEmailFunction } from "@/lib/live-appointment-email";
import { blockReasonFunction } from "@/lib/niza-block-reason";
import { appointmentWhatsAppFunction } from "@/lib/niza-appointment-message";
import { alertsTool } from "@/lib/niza-alerts-tool";
import { preferenceTool } from "@/lib/niza-preference-tool";
import { visitTool, treatmentTool } from "@/lib/live-clinical-visit";
import { specialtyTool } from "@/lib/live-specialty-read";
import { clinicalContextTool } from "@/lib/live-clinical-context";
import { patientSequenceTool, trackTasksTool } from "@/lib/live-patient-sequence";
import { POST as handleMcp } from "@/app/mcp/route";
import { liveNavigationFunctions } from "@/lib/live-navigation";
import { liveUiFunctions } from "@/lib/live-ui";
import { livePatientFunctions } from "@/lib/live-patient-intake";
import { liveManualFunctions } from "@/lib/niza-manual";
import { liveVademecumFunctions } from "@/lib/vademecum";
import { liveScreenFunctions } from "@/lib/live-screen";
import { liveViewFunctions } from "@/lib/live-view";
import { liveSpecialistFunctions } from "@/lib/live-specialists";
import { listClinicalDocumentsTool } from "@/lib/live-document-catalog";
import { nizaFileTools } from "@/lib/niza-file-tools";
import { liveDocumentFunctions } from "@/lib/live-document";
import { localPrintFunctions } from "@/lib/live-local-print";
import { liveChartFunctions } from "@/lib/live-chart";
import { DECLARED_ANSWER_PROPERTY, declaresAnswer } from "@/lib/niza-declared-answer";
import { DIRECT_WRITES, VOICE_CONFIRM_PROPERTY } from "@/lib/live-voice-confirm";
import { liveReminderFunctions } from "@/lib/live-reminders";
import { liveAdminFunctions } from "@/lib/live-admin";
import { liveTeamFunctions } from "@/lib/live-team";
import { uploadPatientImageTool } from "@/lib/live-image-upload";
import { recordManagementTools } from "@/lib/live-record-management";
import { liveBudgetFunctions } from "@/lib/live-budget";
import { amendClinicalReviewFunction, evolutionGuideFunction } from "@/lib/live-evolution-guide";

export const liveWrites = ["append_clinical_evolution", "set_tooth_status", "set_tooth_surface", "update_patient_contact", "create_appointment", "move_app_appointment", "cancel_app_appointment", "cancel_agenda_event", "move_agenda_event", "set_appointment_status", "save_periodontal_exam", "create_agenda_block", "remove_agenda_block", "set_agenda_block_reason"];
const liveReads = ["list_agenda", "agenda_confirmations", "list_patient_evolutions", "get_evolution", "find_evolutions_by_date", "find_patient", "get_patient_record", "get_dental_chart", "list_received_imaging", "list_received_medical", "list_patient_images", "list_patient_payments", "list_budget_treatments", "get_appointment_availability", "search_agenda_availability", "list_app_appointments", "list_agenda_blocks", "preview_agenda_block"];
export const liveNames = new Set([...liveReads, ...liveWrites]);

export async function clinicalRpc(ownerId: string, method: string, params: unknown) {
  const response = await handleMcp(new Request("https://speakdent.cl/mcp", {
    method: "POST", headers: { "oai-authenticated-user-id": ownerId },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }));
  const payload = await response.json() as {error?: unknown; result: { tools: {name:string;description:string;inputSchema:{properties:Record<string,unknown>}}[]; structuredContent?:unknown; content:unknown }};
  if (payload.error) throw new Error("Falló la consulta clínica");
  return payload.result;
}

/** El catálogo MCP supone numeración chilena; en Niza manda la nomenclatura de Configuración (lib/dental-numbering-preference.ts). */
const MCP_NUMBERING = /En esta aplicación, una referencia dictada como 'pieza 12'[^.]*?FDI 2\.4; no la interpretes como FDI 1\.2\./;
type LiveFunction = { type: "function"; name: string; strict: boolean; description: string; parameters: Record<string, unknown> };

export async function clinicalFunctions(ownerId: string, options: { vademecum?: boolean } = {}): Promise<LiveFunction[]> {
  const catalog = await clinicalRpc(ownerId, "tools/list", {});
  return catalog.tools.filter((tool: {name:string}) => liveNames.has(tool.name) && tool.name !== "append_clinical_evolution")
    .map((tool: {name:string;description:string;inputSchema:{properties:Record<string,unknown>}}) => ({...tool,description:tool.description.replace(MCP_NUMBERING,"Un número de pieza sin etiqueta sigue la nomenclatura dental configurada por el profesional.")}))
    .map((tool: {name:string;description:string;inputSchema:{properties:Record<string,unknown>}}): LiveFunction => ({
      type: "function", name: tool.name, strict: false,
      description: tool.name === "save_periodontal_exam" ? tool.description + " Por voz: solo si nombró periodontograma o sondaje; nunca para el odontograma ni para guardar una evolución. Repasa los datos, no dupliques uno incluido en una revisión clínica y espera confirmationId. No lo dividas en varios exámenes." : tool.name === "get_appointment_availability" ? tool.description + " En Niza devuelve boxes habilitados. Si solo necesitas conocerlos usa boxesOnly=true sin fecha: lectura rápida sin sincronizar Google ni consultar citas. No consultes disponibilidad aparte al reservar una hora concreta: create_appointment ya la comprueba." : tool.description,
      parameters: { ...tool.inputSchema, ...(tool.name === "get_appointment_availability" ? { required: [] } : {}), properties: { ...tool.inputSchema.properties, ...(tool.name === "get_appointment_availability" ? { boxesOnly: { type:"boolean", description:"Solo leer los boxes habilitados; no necesita día ni consulta agenda. Para disponibilidad real indica día y omite boxesOnly." } } : {}), ...(liveReads.includes(tool.name) ? { responseOffset: { type: "integer", minimum: 0, description: "Solo fragmentos del mismo resultado: usa nextResponseOffset; offset/cursor/afterId de registros no cambia." }, responseVersion:{type:"string",description:"Versión devuelta por el fragmento anterior; obligatoria al continuar."} } : {}) } },
    })).concat([{
      type: "function", name: "structure_clinical_evolution", strict: false,
      description: "Motor de dictado de evoluciones: úsalo cuando el profesional te dicta una atención nueva y terminó de dictar, y también para sumar a una atención ya guardada (con evolutionId). Abre primero la ficha identificada con find_patient y open_patient_record. Entrega una sola vez el relato literal completo (todos sus turnos, sin resumir) al revisor clínico de la ficha, que lo ordena en sus secciones y propone diagnósticos y odontograma sin guardar. Devuelve reviewId y, casi siempre, la propuesta lista con saveOffer (si no lo trae, lee get_clinical_review_plan con ese reviewId); di en corto cómo quedó y pregunta una sola vez si la guarda (saveOffer.question, tal cual; nunca leas avisos ni dudas del motor, quedan en pantalla); con el sí, save_clinical_review con saveOffer.confirmationId. Si corrige algo, amend_clinical_review. Nunca crea otra propuesta en paralelo. Solo motorFailed=true confirma el fallo de esa corrección. El mismo reviewId permite ofrecer el dictado literal con confirmación. Sin respuesta no anuncies una caída ni guardes. No guarda ni modifica el odontograma automáticamente.",
      parameters: { type: "object", properties: {
        patientId: { type: "integer", minimum: 1 },
        fullName: { type: "string", description: "Nombre tal como aparece en la ficha identificada" },
        transcript: { type: "string", description: "Relato clínico literal dictado por el profesional" },
        lastVisit: { type: "boolean", description: "Para la última cita, control o atención usa true. La app toma la fecha de la agenda sola; no la preguntes. Si el profesional precisó otra fecha usa solo clinicalDate." },
        clinicalDate: { type: "string", description: "Fecha de atención YYYY-MM-DD; omitir si es hoy" },
        clinicalTime: { type: "string", description: "HH:MM, solo si dijo a qué hora fue la atención; no la preguntes" },
        evolutionId: { type: "integer", minimum: 1, description: "Solo para SUMAR a una atención ya guardada («agrega a la evolución de hoy», «suma a esa sesión», «se me olvidó anotar…»): ID exacto de esa evolución (list_patient_evolutions o get_evolution). Abre «Sumar a esta sesión»: el motor recibe lo ya guardado, no lo repite y lo nuevo se suma a ese mismo registro. Omitir para una atención nueva." },
      }, required: ["patientId", "fullName", "transcript"], additionalProperties: false },
    }, {
      type: "function", name: "get_clinical_review_plan", strict: false,
      description:"Lee la propuesta exacta en la ficha abierta: relato dictado (transcript), evolución ordenada, fecha y cambios aceptados. Devuelve revision y, si está lista, saveOffer: la única pregunta para guardar y su confirmationId. Los avisos del motor no se dicen ni bloquean: quedan en pantalla. Si ready=false (identidad o revisión ocupada), dilo en corto sin escribir. No guarda ni usa IA.",
      parameters:{type:"object",properties:{patientId:{type:"integer",minimum:1},reviewId:{type:"string"}},required:["patientId","reviewId"],additionalProperties:false},
    },{
      type:"function",name:"save_clinical_review",strict:false,
      description:"Usa la propuesta lista y su saveOffer. Tras el sí llama una sola vez con patientId, reviewId, revision y confirmationId, sin volver a consultar el plan. No abre otro borrador ni aprueba cambios dudosos. Devuelve el comprobante de relectura; no reintentes automáticamente.",
      parameters:{type:"object",properties:{patientId:{type:"integer",minimum:1},reviewId:{type:"string"},revision:{type:"string"}},required:["patientId","reviewId","revision"],additionalProperties:false},
    },{
      type: "function", name: "get_clinical_review_status", strict: false,
      description: "Consulta el comprobante del revisor clínico de la ficha abierta tras preparar o guardar. Usa patientId y reviewId exactos devueltos por structure_clinical_evolution. Solo verified=true y saved=true prueban guardado completo. Si partial=true se verificó la evolución pero hay pendientes. Si saving o awaiting_review, todavía no hay resultado final. No escribe ni vuelve a ejecutar IA.",
      parameters: {type:"object",properties:{patientId:{type:"integer",minimum:1},reviewId:{type:"string"}},required:["patientId","reviewId"],additionalProperties:false},
    }, {
      type: "function", name: "get_current_evolution_draft", strict: false,
      description: "Lee el borrador visible con paciente, fecha, texto y revisión. Úsalo antes de corregirlo o guardarlo por voz. No consulta ni altera fichas guardadas.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    }, {
      type: "function",
      name: "save_reviewed_evolution",
      strict: false,
      description: "Guarda exclusivamente el borrador de respaldo de Niza (no el revisor clínico de la ficha) cuando el profesional ordena explícitamente guardarlo por voz. Usa el texto y la fecha que estén actualmente en el editor. No pide pulsar un botón. Lee antes el borrador actual y envía su revisión.",
      parameters: { type: "object", properties: { expectedRevision: { type: "integer", minimum: 1 } }, required: ["expectedRevision"], additionalProperties: false },
    }, {
      type: "function", name: "revise_existing_evolution", strict: false,
      description: "Corrige palabra por palabra el texto de una evolución YA GUARDADA en su mismo registro (erratas o un dato mal escrito que él te dicta exacto). Para AGREGAR contenido clínico a esa atención no la uses: usa structure_clinical_evolution con evolutionId, que pasa por el motor de dictado. Usa find_patient y get_evolution para elegir el ID exacto y leer el texto íntegro. Envía todo el texto corregido y el texto anterior exacto; nunca llames append_clinical_evolution para una corrección. La orden explícita de editar del profesional autoriza la sustitución. Si hay varias evoluciones posibles, pregunta cuál.",
      parameters: { type: "object", properties: {
        patientId: { type: "integer", minimum: 1 }, evolutionId: { type: "integer", minimum: 1 },
        expectedBody: { type: "string", description: "Texto íntegro anterior devuelto por get_evolution" },
        body: { type: "string", description: "Texto íntegro corregido que sustituirá al anterior; conserva todo lo demás" },
        title: { type: "string", description: "Título corregido, si también hay que cambiarlo" },
      }, required: ["patientId", "evolutionId", "expectedBody", "body"], additionalProperties: false },
    }, {
      type: "function", name: "remove_existing_evolution", strict: false,
      description: "Anula o quita una evolución guardada solo por orden expresa. Busca paciente y evolución con list_patient_evolutions y get_evolution. Indica ID exacto y modo annul o delete. Para anular se requiere motivo. Lee la pregunta y ejecuta solo tras el sí con confirmationId. Relee el resultado y revisa los cambios vinculados. Si no está claro cuál evolución o qué modo quiere, pregunta.",
      parameters: { type: "object", properties: {
        patientId: {type:"integer", minimum:1}, evolutionId:{type:"integer",minimum:1},
        mode:{type:"string",enum:["annul","delete"]}, reason:{type:"string"}, expectedBody:{type:"string"}, expectedTitle:{type:"string"}
      }, required:["patientId","evolutionId","mode","expectedBody","expectedTitle"], additionalProperties:false },
    }, {
      type: "function", name: "revise_current_draft", strict: false,
      description: "Corrige el borrador de evolución que Niza está mostrando antes de guardarlo. Reemplaza el texto del mismo borrador; no crea otro registro. Conserva todo el contenido no corregido.",
      parameters: { type: "object", properties: { expectedRevision: { type: "integer", minimum: 1 }, body: { type: "string", description: "Texto íntegro corregido del borrador" }, title: { type: "string", description: "Título corregido, si corresponde" } }, required: ["expectedRevision", "body"], additionalProperties: false },
    }, appointmentWhatsAppFunction, blockReasonFunction, appointmentEmailFunction, patientSequenceTool, trackTasksTool, specialtyTool, specialtyManageTool, financeManageTool, clinicalContextTool, visitTool, treatmentTool, alertsTool, preferenceTool, amendClinicalReviewFunction, evolutionGuideFunction], liveSpecialistFunctions, livePatientFunctions, liveDocumentFunctions, [listClinicalDocumentsTool], localPrintFunctions, liveChartFunctions, liveManualFunctions, options.vademecum ? liveVademecumFunctions : [], liveScreenFunctions, liveViewFunctions, liveNavigationFunctions, liveUiFunctions, liveReminderFunctions, liveAdminFunctions, liveTeamFunctions, liveBudgetFunctions, recordManagementTools, [uploadPatientImageTool, clinicOperationsTool], nizaFileTools).map(withVoiceConfirmation);
}

/** Sin ventanas emergentes: toda función acepta el confirmationId del «sí» hablado (needsVoiceConfirmation). */
function withVoiceConfirmation(fn: LiveFunction): LiveFunction {
  const parameters = fn.parameters as { properties?: Record<string, unknown> };
  if(fn.name==="remove_agenda_block"){
    // El MCP conserva su contrato. Niza aporta el motivo original desde la agenda.
    const required=["day","removeScope"];
    return {...fn,description:"Lista solo la fecha pedida. Para un día basta day y removeScope=single, sin motivo ni confirmación. Para una fecha recurrente usa occurrence con day y occurrenceDay iguales a la fecha pedida. SpeakDent completa los datos técnicos. Solo para series copia el registro exacto y espera la confirmación de la serie completa. No modifica citas.",
      parameters:{...fn.parameters,required,properties:{...parameters.properties,reason:{type:"string",description:"Dato interno del bloqueo original. No lo pidas para desbloquear."},...VOICE_CONFIRM_PROPERTY,...DECLARED_ANSWER_PROPERTY}}};
  }
  // Con la orden completa se hacen de inmediato (orderIsEnough); solo preguntan si falta algo o hay un cruce.
  const direct = ["move_app_appointment", "move_agenda_event", "update_patient_contact", "set_tooth_status", "set_tooth_surface", "mark_teeth", "create_agenda_block"].includes(fn.name);
  const asks = !direct && (liveWrites.includes(fn.name) && fn.name !== "append_clinical_evolution" && fn.name !== "create_appointment" && !DIRECT_WRITES.has(fn.name)) || fn.name === "delete_reminder" || fn.name === "save_clinical_review";
  return {
    ...fn,
    description: fn.name === "create_appointment" ? fn.description + " Para voz y chat pide paciente, día, hora, duración y motivo. Pasa box y profesional si se dijeron. Si falta box, el servidor usa el predeterminado del profesional o devuelve needsBoxSelection; si falta identificar al profesional devuelve needsProfessionalSelection. Lee nextQuestion y conserva los demás datos. Verifica la cita en SpeakDent y comunica Google pendiente si corresponde." : direct ? fn.description + " La orden expresa ya lo autoriza: llama sin preguntar antes y di cómo quedó. Solo si devuelve needsVoiceConfirmation o needsOverlapConfirmation, lee esa pregunta y espera el «sí»." : asks && fn.name!=="save_clinical_review" ? fn.description + " Sin ventanas: la primera llamada devuelve needsVoiceConfirmation con la pregunta para leer en voz alta; con su «sí» repítela con confirmationId." : fn.description,
    parameters: { ...fn.parameters, properties: { ...(parameters.properties ?? {}), ...VOICE_CONFIRM_PROPERTY, ...(declaresAnswer(fn.name) ? DECLARED_ANSWER_PROPERTY : {}) } },
  };
}
