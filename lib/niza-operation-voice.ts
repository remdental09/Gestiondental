import {editStops,isEditStop} from "./niza-edit-signals.ts";
import type { CausalTimeline } from "./niza-causal-trace.ts";
import {reviewGateReasons,reviewGateStages} from "./niza-review-gates.ts";
import {sideStages} from "./niza-sideband.ts";
import {audioStages} from "./android-audio-guard.ts";
import {uiStages} from "./niza-ui-diagnosis.ts";
import {intentStages} from "./niza-intent.ts";
import type { TracePoint, TraceCode } from "./live-diagnostic-trace.ts";
import type { Tool, Result, Signal } from "./niza-operations.ts";
import type { BudgetDiagnostic } from "./niza-budget-diagnostic.ts";

// Las herramientas de documentos comparten nombre. Identificar la acción en memoria,
// antes de encolar. Nunca enviar argumentos, folios, direcciones ni texto de errores.
export const voiceTools={
  digest_send:["agenda","Enviar agenda por correo"],
  fill_new_patient_form:["intake","Ingresar paciente"], intake_rut:["intake","Completar RUT del ingreso"],
  structure_document_dictation:["documents","Organizar dictado documental"],
  list_consent_templates:["documents","Buscar plantillas"],list_clinical_documents:["documents","Consultar documentos"],
  fill_clinical_document:["documents","Preparar documento"], document_save:["documents","Guardar borrador"],
  document_issue:["documents","Emitir documento"],document_email:["documents","Enviar documento"],
  document_pdf:["documents","Descargar PDF"],document_print:["documents","Imprimir documento"],
  manage_clinical_document:["documents","Modificar documento"],
  prepare_budget_email:["budgets","Preparar correo de presupuesto"],send_budget_email:["budgets","Enviar presupuesto"],
  preview_budget_pdf:["budgets","Vista previa del presupuesto"],output_budget_pdf:["budgets","Salida del PDF de presupuesto"],
  print_budget:["budgets","Imprimir presupuesto"],
  make_budget:["budgets","Preparar o guardar presupuesto"],
  save_budget_draft:["budgets","Guardar presupuesto"],
} as const;
export const voiceResults={
  existing:"Ficha ya registrada",correction:"Dato por corregir",continued:"Ingreso en curso",
  mail_sent:"Envío aceptado",signature_sent:"Solicitud de firma enviada",mail_previous:"Envío previo acreditado",
  mail_failed:"Envío fallido",mail_unknown:"Envío sin confirmar",download:"Descarga solicitada",printing:"Impresión solicitada",
};
export const kinds={receta:"Receta",receta_magistral:"Receta magistral",orden:"Orden",certificado:"Certificado",consentimiento:"Consentimiento",presupuesto:"Presupuesto"};
export const checkpoints={
  ...editStops,
  ...reviewGateReasons,...reviewGateStages,
  engine_timeout:"No llegó a tiempo la confirmación de las herramientas",
  engine_size:"La configuración supera el tamaño admitido por el canal de voz",
  engine_incomplete:"Las herramientas o las instrucciones confirmadas no coinciden",
  engine_rejected:"El servicio rechazó la actualización de herramientas",
  engine_transport:"No se pudo enviar la actualización por el canal de voz",
  order_declined:"Orden rechazada por el profesional",
  order_proposal:"Permiso o revisión sin correspondencia",
  order_reply:"Respuesta incompleta, ambigua o fuera de turno",
  order_target:"La ficha no coincide con la propuesta",
  order_confirmed:"Orden validada contra la propuesta",
  confirmation_direct:"Confirmación directa de la evolución",
  answer_declared:"Respuesta interpretada por Niza",
  confirmation_late:"Comprobación de la respuesta de voz",
  confirmation_incomplete:"Audio incompleto. Se conservó la propuesta sin escribir",
  confirmation_mismatch:"La respuesta no corresponde a la propuesta vigente",
  confirmation_manual:"Confirmación manual de la propuesta vigente",
  same_turn_retry:"Reintento idéntico sin nueva ejecución",stale_turn:"Cambió el turno antes de actuar",
  patient_mismatch:"Identidad de ficha incompatible",
  loading_records:"Fichas en carga",resume_pending:"Reanudación pendiente",human_stop:"Detenida por el profesional",
  screen_pause:"Pantalla en pausa",context_change:"Cambio de contexto",display_gate:"Vista no solicitada",
  appointment_channel:"Falta una orden de correo de cita o se eligió otro canal",
  appointment_voice:"La orden de correo no terminó o cambió de turno",
  appointment_target:"La cita no corresponde a la ficha indicada",appointment_address:"La ficha de la cita no tiene correo",
  appointment_interrupted:"Se oyó otra frase mientras se comprobaba la cita",
  appointment_check:"Verificación de la cita y del destinatario",appointment_submit:"Envío del correo de cita",
  communication_gate:"Restricción de comunicación",engine_missing:"Motor no disponible",task_gate:"Acción detenida antes de ejecutar",
  record_input:"Argumentos de apertura ilegibles",record_missing:"Falta el identificador de la ficha",record_id:"Identificador de ficha inválido",
  record_tab:"Pestaña de ficha desconocida",record_image:"Imagen inválida o incompatible con la vista",record_tooth:"Pieza inválida o incompatible con la vista",
  record_notes:"Identificadores de evolución inválidos",record_nav:"Navegación no disponible",record_loading:"Las fichas siguen cargando",
  record_resume:"Falta confirmar la reanudación",record_scope:"No pude confirmar que sea la ficha solicitada. Verifica el nombre del paciente",
  record_stop:"El profesional detuvo la acción",record_pause:"Control de pantalla en pausa",record_changed:"Cambió el paciente durante la orden",
  record_edit:"Cambió el formulario durante la orden",record_display:"No se solicitó mostrar la ficha en el teléfono",record_engine:"Herramienta de apertura no disponible",
  record_budget:"Presupuesto en curso sin orden de navegar",record_work:"Edición o ventana pendiente",record_turn:"La orden de voz ya cambió",
  record_absent:"La ficha no está en la lista cargada",record_access:"El rol no permite abrir esa pestaña",record_no_image:"Imagen ausente de la ficha",
  record_no_notes:"Evoluciones ausentes de la ficha",record_verify:"No se pudo verificar la ficha abierta",record_verify_tab:"No se pudo verificar la pestaña abierta",
  record_communication:"Una orden de comunicación impide navegar",record_task:"Paso pendiente de la atención",record_route:"Cambio de vista rechazado",
  record_identity:"Falta aclarar la identidad del paciente",record_read:"Ficha no disponible para consulta interna",
  agenda_prepare:"Preparar correo de agenda",agenda_apply:"Aplicar confirmación de agenda",
  agenda_config:"Lectura del correo de turno",agenda_changed:"Cambió la configuración del envío",
  agenda_permission:"Permiso para enviar la agenda",agenda_rejected:"Solicitud de agenda rechazada",
  agenda_previous:"Envío previo sin verificar",
  intake_name:"Nombre y apellidos",intake_id:"RUT o RUN",intake_document:"Otro documento de identidad",
  intake_birth:"Fecha de nacimiento",intake_phone:"Teléfono",intake_email:"Correo del ingreso",intake_other:"Otro campo del ingreso",
  duplicate_id:"Documento ya registrado",duplicate_name:"Coincidencia de nombre",intake_resume:"Retomar ingreso",
  intake_create:"Creación de ficha",intake_update:"Actualización del ingreso",intake_check:"Relectura de identidad",
  intake_context:"Contexto del ingreso",intake_busy:"Guardado en curso",intake_role:"Permiso para ingresar",
  direct:"Sin abrir formulario",form:"Formulario en pantalla",select_doc:"Selección de folio",content:"Validación del documento",
  doc_missing:"Falta un borrador activo inequívoco",doc_conflict:"Otro documento en edición",doc_busy:"Guardado en curso",
  doc_empty:"Borrador vacío",doc_incomplete:"Faltan campos del documento",doc_unknown:"Guardado sin recibo verificable",
  doc_rejected:"Guardado rechazado por el servidor",doc_route:"Guardado por herramienta de documentos",
  draft:"Guardado del borrador",issue:"Emisión y QR",qualification:"Habilitación del profesional",author:"Profesional emisor",
  doc_check:"Relectura del documento",issued_check:"Documento emitido verificado",recipient:"Destinatario",
  sender:"Remitente",recipient_changed:"Destinatario modificado",pdf:"Generación del PDF",
  mail_build:"Preparación del mensaje",mail_auth:"Conexión con Gmail",mail_rejected:"Rechazo explícito de Gmail",provider:"Servicio de correo",signature:"Solicitud de firma",
  authorization:"Confirmación de voz",mail_ack:"Envío aceptado por el servicio",mail_previous:"Comprobante anterior",
  doc_print:"Diálogo de impresión",doc_download:"Descarga del PDF",incomplete:"Borrador incompleto",revision:"Revisión del borrador",
  edit_doc:"Editar borrador",replace_doc:"Reemplazar documento",annul_doc:"Anular documento",delete_doc:"Eliminar borrador",
};
const stopSources = {
  stop_voice:"Orden de voz", stop_chat:"Orden escrita", stop_tool:"Pausa solicitada por el modelo, sin orden corroborada",
  stop_button:"Botón Detener", stop_escape:"Doble Escape", stop_pointer:"Pulsación en pantalla",
  stop_wheel:"Rueda de desplazamiento", stop_key:"Teclado", stop_queue:"Llamada anterior cancelada",
} as const;
export type StopSource = keyof typeof stopSources;
export const extraStages={
  agenda_create:"Crear bloqueo",agenda_edit:"Editar bloqueo",agenda_remove:"Desbloquear agenda",
  agenda_redirect:"Ruta de agenda sin navegación",agenda_permit:"Autorización de agenda en el servidor",
  route_server:"Solicitud procesada por el coordinador del servidor",
  route_sideband:"Comprobante enviado por Sideband",
  route_pending:"Entrega pendiente de comprobación o llamada repetida",
  route_device:"Coordinación en el dispositivo",
  pause_released:"Control reanudado con otra orden",pause_ignored:"Pausa anterior ya superada",pause_inspect:"Lectura durante la pausa",
  causal_trace:"Cronología causal del canal y coordinador",causal_final_required:"El coordinador exige el final de la respuesta",
  capture_unavailable:"Captura local inactiva o interrumpida",
  capture_missing:"Sin tramo local vinculado a la respuesta",
  capture_early:"Voz sin pausa inicial suficiente",
  capture_overlap:"Voz local durante una salida sin aislar",
  capture_output:"La salida interrumpió el cierre del audio",
  capture_short:"Tramo de voz demasiado breve",
  capture_limit:"Tramo de voz mayor al límite de captura",
  capture_interrupted:"Se interrumpió la captura en curso",
  capture_turn:"Cambió el turno durante la captura",
  capture_open:"El micrófono aún detectaba voz o esperaba silencio",
  capture_waiting:"Tramo cerrado en espera del final de voz",
  capture_unbound:"Sin correspondencia entre audio, pregunta y turno",
  capture_requested:"Transcripción de respaldo solicitada",
  engine_split:"Instrucciones y herramientas confirmadas por separado",
  turn_sequence:"Cambió la secuencia de la orden",response_origin:"Respuesta de otra orden",handoff_revision:"Cambió la revisión del contexto",
  task_detached:"Cambio de tarea: canal anterior retirado",lookup_clinical:"Búsqueda con verificación clínica",
  lookup_general:"Búsqueda general",identity_bound:"Identidad clínica vinculada",identity_explicit:"Identidad vinculada solo a su identificador: la orden seguía",identity_unbound:"Sin identidad clínica vinculada",
  ...audioStages,...sideStages,
  budget_value_input:"Valor solicitado",budget_value_checked:"Valor verificado al releer",budget_view_route:"Mostrar borrador activo",budget_mail_next:"Revisión de correo después de guardar",draft_visible:"Editor visible en primer plano",window_unconfirmed:"No se comprobó el cierre",window_check:"Comprobación de ventana",window_closed:"Cierre verificado",window_parked:"Editor minimizado",
  budget_price:"Falta definir el valor",budget_item:"Prestación pendiente de aclaración",
  budget_choice:"Falta elegir una opción",budget_clarify:"Falta aclarar la solicitud",
  background_read:"Lectura directa",read_redirect:"Consulta redirigida",read_return:"Respuesta de lectura",...stopSources,...intentStages,...uiStages,effect:"Resultado comprobado",dom_view:"Lectura de controles web",dom_rescue:"Rescate automático de controles web",visual_view:"Búsqueda en pantalla",visual_list:"Filtro de botones y campos",video_local:"Captura local autorizada",video_frames:"Envío de fotogramas",video_on:"Video activado",video_off:"Sin activación de video",...kinds,...checkpoints};
export type ExtraStage=keyof typeof extraStages;
export type Point={stage:TracePoint["stage"]|ExtraStage|`link_${Tool}`|`assist_${Tool}`|`origin_${Signal}`|`expected_${Tool}`;code:TraceCode;ms:number;budgetDiagnostic?:BudgetDiagnostic;timeline?:CausalTimeline;recordingFor?:string;recordingId?:string};
export type Observe=(stage:ExtraStage,code:TraceCode,ms?:number)=>void;
type Data=Record<string,unknown>;
export const voiceSignals={...checkpoints,receipt:"Comprobante del envío",duplicate:"Coincidencia en la admisión"};
export function actionName(name:string,args:Data){
  if(name==="manage_clinic_operations"&&args.agendaMail===true)return "digest_send";
  if(name!=="fill_clinical_document")return name;
  return args.list===true?"list_clinical_documents":args.email===true?"document_email":args.downloadPdf===true?"document_pdf":
    args.print===true?"document_print":args.emit===true?"document_issue":args.save===true?"document_save":name;
}
const fieldStage=(name:unknown):ExtraStage=>{
  switch(name){
    case "RUN / RUT":case "RUT":return "intake_id";
    case "Nombre y apellidos":case "nombre":return "intake_name";
    case "Fecha de nacimiento":case "fecha de nacimiento":return "intake_birth";
    case "Teléfono":case "teléfono":return "intake_phone";
    case "Correo electrónico":case "correo":return "intake_email";
    case "Pasaporte":case "pasaporte":case "documento":case "Documento":case "Documento de identidad":return "intake_document";
    default:return "intake_other";
  }
};
export function voiceContext(tool:Tool,args:Data,step:Observe){
  if((tool==="edit_budget_draft"||tool==="make_budget")&&args.priceProvided===true)step("budget_value_input","ok");
  else if(tool==="edit_budget_draft"&&args.row&&typeof args.row==="object"&&("unitPrice" in args.row||"priceInput" in args.row))step("budget_value_input","ok");
  else if(tool==="make_budget"&&Array.isArray(args.items)&&args.items.some(r=>r?.price!=null))step("budget_value_input","ok");
  if(tool==="close_window"||tool==="close_budget_preview"||tool==="show_budget_draft")step("window_check","ok");
  if(!Object.hasOwn(voiceTools,tool))return;
  if(tool==="fill_new_patient_form"||tool==="intake_rut"){
    if(args.resume===true)step("intake_resume","waiting");
    return;
  }
  if(!tool.includes("budget")&&typeof args.kind==="string"&&args.kind!=="presupuesto"&&Object.hasOwn(kinds,args.kind))step(args.kind as keyof typeof kinds,"ok");
  if(tool==="manage_clinical_document"){
    const op=args.operation;
    if(op==="update"||op==="replace"||op==="annul"||op==="delete")
      step(({update:"edit_doc",replace:"replace_doc",annul:"annul_doc",delete:"delete_doc"} as const)[op],"ok");
  }
}
const bad=(p:Point)=>!["ok","waiting"].includes(p.code);
export function voiceOutcome(tool:Tool,v:Data,points:Point[],step:Observe){
  if((tool==="make_budget"||tool==="edit_budget_draft")&&(v.priceVerified===true||v.reason==="draft_readback"))step("budget_value_checked",v.priceVerified===true?"ok":"uncertain");
  if(tool==="show_budget_draft"&&v.editorRescueAttempted===true)step("dom_rescue",v.editorRescued===true?"ok":"failed");
  if(tool==="show_budget_draft"&&v.visualVerified!==undefined)step("draft_visible",v.visualVerified===true?"ok":"failed");
  if(tool==="close_window"||tool==="close_budget_preview"){
    if(v.closed===true&&v.visualVerified===true)step(v.minimized===true?"window_parked":"window_closed","ok");
    else if(v.visualVerified===false)step("window_unconfirmed","uncertain");
  }
  if(isEditStop(v.reason)&&!points.some(p=>p.stage===v.reason))step(v.reason,v.blocked?"blocked":"failed");
  if(tool!=="edit_budget_draft"&&!Object.hasOwn(voiceTools,tool))return;
  if(tool==="fill_new_patient_form"||tool==="intake_rut"){
    if(Array.isArray(v.problems))for(const problem of v.problems.slice(0,6))step(fieldStage(problem?.field),"blocked");
    if(Array.isArray(v.written))for(const name of new Set(v.written.slice(0,10).map(fieldStage)))step(name,"ok");
    if(v.resumeUnavailable===true)step("intake_resume","blocked");
    if(v.verifiedBy==="relectura"&&v.verified===true)step("intake_check","ok");
    else if(v.verificationFailed===true)step("intake_check","failed");
    else if(v.verificationUnavailable===true)step("intake_check","uncertain");
    return;
  }
  if(tool==="digest_send"&&v.sent===true&&v.verified===true)step("mail_ack","ok");
  if(v.needsVoiceConfirmation===true||v.needsConfirmation===true)step("authorization","waiting");
  if(v.incompleteDraft===true)step("incomplete","ok");
  if(v.emitted===true&&v.verified===true)step("issued_check","ok");
  if(v.verificationFailed===true)step("doc_check","failed");
  else if(v.verificationUnavailable===true)step("doc_check","uncertain");
  if(tool==="make_budget"||tool==="edit_budget_draft"||tool==="save_budget_draft"){
    if(v.saved!==true && !v.blocked && (v.question||v.nextQuestion||v.needsPriceDecision||v.needsChoice||v.needsClarification)){
      const missing = v.reason==="price_conflict"||v.priceProposed===true||v.needsPriceDecision===true || Array.isArray(v.rows) && v.rows.some(row=>row?.amount===null);
      const problem = Array.isArray(v.notAdded) && v.notAdded.length>0;
      if(missing)step("budget_price","waiting");
      if(problem)step("budget_item","waiting");
      if(v.needsChoice===true)step("budget_choice","waiting");
      else if(!missing&&!problem&&!v.needsConfirmation&&!v.needsVoiceConfirmation)step("budget_clarify","waiting");
    }
    if(v.reason==="stale_revision"||v.reason==="source_changed")step("revision","blocked");
    return;
  }
  if(tool==="document_save"||tool==="fill_clinical_document"||tool==="structure_document_dictation"){
    switch(v.reason){
      case "doc_missing":case "doc_conflict":case "doc_empty":case "doc_rejected":case "revision":step(v.reason,"blocked");break;
      case "doc_busy":case "doc_incomplete":step(v.reason,"waiting");break;
      case "doc_unknown":step("doc_unknown","uncertain");break;
      default:if(tool==="document_save"&&v.saved===false&&v.revision!=null&&!v.nextQuestion&&!v.problems&&!points.some(p=>p.stage==="draft"))step("revision","blocked");
    }
  }
  if(v.done===false&&Array.isArray(v.candidates)&&!v.needsVoiceConfirmation)step("select_doc","blocked");
  if(Array.isArray(v.problems)&&v.problems.length)step("content","blocked");
  if(v.printRequested===true||v.printed===false)step("doc_print",v.printRequested===true?"ok":"failed");
  if(v.downloadRequested!==undefined)step("doc_download",v.downloadRequested===true?"ok":"failed");
  if(v.signatureRequested===true&&v.emailed===true)step("mail_ack","ok");
  // Tanto el diálogo como la vía directa cotejan folio, documento, destinatario y comprobante.
  if(tool==="send_budget_email"&&v.receiptVerified===true){
    if(v.replayed===true||v.previouslyVerified===true||v.manualVerified===true)step("mail_previous","ok");
    else if(v.sent===true)step("mail_ack","ok");
  }
}
export function voiceResult(tool:Tool,v:Data,points:Point[]):Result|undefined{
  if(!Object.hasOwn(voiceTools,tool))return;
  const has=(stage:Point["stage"],code?:TraceCode)=>points.some(p=>p.stage===stage&&(!code||p.code===code));
  if(v.cancelled===true)return "cancelled";
  if(has("doc_unknown"))return "unverified";
  if(has("doc_busy")||has("doc_incomplete"))return "waiting";
  if(has("doc_empty")||has("doc_rejected")||has("doc_missing")||has("doc_conflict"))return "blocked";
  if(v.verificationFailed===true)return "mismatch";
  if(tool==="make_budget"||tool==="save_budget_draft"){
    if(v.uncertain===true||v.verificationUnavailable===true)return "unverified";
    if(v.saved===true)return v.verified===true?"verified":"unverified";
    if(v.pending===true||v.needsPriceDecision===true||v.needsChoice===true||
       v.needsConfirmation===true||v.needsVoiceConfirmation===true||v.needsClarification===true)return "waiting";
    if(v.blocked===true)return "blocked";
    if(v.ok===false||v.updated===false||v.done===false||typeof v.error==="string")return "failed";
    if(v.question||v.nextQuestion)return "waiting";
    if(tool==="save_budget_draft"&&v.saved===false)return "failed";
  }
  if(tool==="fill_new_patient_form"||tool==="intake_rut"){
    if(v.alreadyRegistered===true)return "existing";
    if(Array.isArray(v.problems)&&v.problems.length||has("intake_id","blocked")||has("intake_phone","blocked"))return "correction";
    if(has("intake_id","failed"))return "mismatch";
    if(has("intake_busy","waiting"))return "waiting";
    if(has("intake_update","failed")||has("intake_create","failed")||typeof v.error==="string")return "failed";
    if(v.uncertain===true||v.verificationUnavailable===true)return "unverified";
    if(v.resumeUnavailable===true||v.blocked===true||points.some(p=>p.code==="blocked"))return "blocked";
    if(v.created===true&&v.verified===true&&v.verifiedBy==="relectura")return "verified";
    if(v.created===true&&v.inProgress===true&&v.saved===true)return "continued";
    if(tool==="intake_rut"&&v.saved===true&&v.verified===true)return "continued";
    if(v.inProgress===true||v.nextQuestion||v.needsVoiceConfirmation===true)return "waiting";
    if(v.created===true&&v.saved!==false)return "unverified";
    if(v.filled===false||v.created===false||v.saved===false)return "failed";
    return;
  }
  if(v.needsVoiceConfirmation===true||v.needsConfirmation===true||v.pending===true||v.nextQuestion||v.question)return "waiting";
  if(v.blocked===true||has("context","blocked")||v.needsScreen===true||has("revision","blocked")||has("select_doc","blocked"))return "blocked";
  if(tool==="document_email"||tool==="send_budget_email"||tool==="digest_send"){
    if(has("mail_previous","ok"))return "mail_previous";
    if(has("mail_ack","ok")){
      if(v.verificationUnavailable===true||v.done===false||v.emailed===false)return "partial";
      return v.signatureRequested===true?"signature_sent":"mail_sent";
    }
    if(v.prepared===true&&v.sent===false)return "ready";
    if(v.uncertain===true||v.emailed===true||v.sent===true||has("signature","ok")||points.some(p=>
      (p.stage==="provider"||p.stage==="signature")&&["network_or_exception","timeout","uncertain","http_5xx"].includes(p.code)))return "mail_unknown";
    return "mail_failed";
  }
  if(v.uncertain===true||v.verificationUnavailable===true)return "unverified";
  if(v.printRequested===true)return "printing";
  if(v.downloadRequested===true)return "download";
  if(v.done===false||v.ok===false||v.saved===false&&tool==="document_save"||v.printed===false||v.downloadRequested===false)return "failed";
  if(tool==="document_issue"&&v.emitted===true)return v.verified===true?"verified":"unverified";
  if(tool==="structure_document_dictation")return v.prepared===true?"ready":"failed";
  if(tool==="fill_clinical_document"&&v.ready===true)return "ready";
  if(tool==="list_clinical_documents"&&Array.isArray(v.documents))return "read";
}
export function voiceCause(result:Result,points:Point[]):Signal|undefined{
  if(result==="existing")return points.some(p=>p.stage==="duplicate_id")?"duplicate_id":points.some(p=>p.stage==="duplicate_name")?"duplicate_name":"duplicate";
  const point=points.find(p=>bad(p)&&Object.hasOwn(checkpoints,p.stage));
  if(point)return point.stage as keyof typeof checkpoints;
  if(result==="correction")return "validation";
  if(result==="mail_unknown")return "receipt";
}

// El observador no consume cuerpos, no copia la URL y nunca reintenta una solicitud.
export function observeDocumentRequest(step:Observe,request:typeof fetch=fetch):typeof fetch{
  return async (input,init)=>{
    const path=typeof input==="string"?input.split("?")[0]:"";
    const post=init?.method==="POST";
    const stage:ExtraStage|undefined=path==="/api/documentos"?post?"draft":"select_doc":
      path==="/api/documentos/emitir"?"issue":path==="/api/documentos/firma"?"signature":
      path==="/api/documentos/pdf"?"pdf":path==="/api/documentos/enviar"?post?"provider":"recipient":undefined;
    if(!stage)return request(input,init);
    const start=performance.now();
    let res:Response;
    try{res=await request(input,init);}
    catch(e){
      step(stage,e instanceof Error&&["TimeoutError","AbortError"].includes(e.name)?"timeout":"network_or_exception",performance.now()-start);
      throw e;
    }
    const hint=res.headers?.get("X-Niza-Step");
    const observed=hint&&["recipient","sender","recipient_changed","pdf","mail_build","mail_auth","mail_rejected","qualification","author","provider","select_doc","issue"].includes(hint)?hint as ExtraStage:stage;
    const ack=stage==="provider"&&res.ok&&hint==="mail_ack";
    step(observed,res.ok?(stage==="provider"&&!ack?"uncertain":"ok"):res.status>=500?"http_5xx":res.status>=400?"http_4xx":"http_other",performance.now()-start);
    if(ack){
      step("pdf","ok");
      step("sender","ok");
      step("mail_ack","ok");
    }
    return res;
  };
}


