import { validCausalTimeline } from "./niza-causal-trace.ts";
import { uiSignals } from "./niza-ui-diagnosis.ts";
import { agendaReadResult, buttonList } from "./niza-verification.ts";
import { universalAreas, universalTools } from "./niza-universal-tools.ts";
import { voiceTools, voiceResults, voiceSignals, voiceCause, voiceResult, extraStages, type Point } from "./niza-operation-voice.ts";
import { stageLabels, traceCodeLabels } from "./live-diagnostic-trace.ts";
import { validBudgetDiagnostic } from "./niza-budget-diagnostic.ts";

// Diccionario cerrado compartido por el navegador, el receptor y el panel.
export const areas = { intentions:"Órdenes y ejecución", audio_health:"Audio y transporte", ...universalAreas, stalls:"Atascos de pantalla", agenda:"Correo de agenda", search:"Búsqueda", evolution:"Evolución", chart:"Odontograma", intake:"Ingreso", documents:"Documentación" };
export const platforms = { pc:"PC", android:"Android", ios:"iOS" };
export const browsers = { chrome:"Chrome", edge:"Edge", safari:"Safari", firefox:"Firefox", samsung:"Samsung Internet", webview:"WebView", other:"Otro" };
export const modes = { hands:"Manos libres", screen:"Con pantalla", quiet:"Silencioso", text:"Chat" };
export const tools = {
  intent_review:["intentions","Evaluar orden"],
  audio_route_check:["audio_health","Comprobar audio de Niza"],
  ...universalTools,
  ...voiceTools,
  stall_find_ui_element:["stalls","Atasco al buscar un control"],
  stall_scroll_to_element:["stalls","Atasco al ir a un control"],
  stall_click:["stalls","Atasco al hacer clic"], stall_press_button:["stalls","Atasco al pulsar un botón"],
  stall_type_text:["stalls","Atasco al escribir"], stall_fill_field:["stalls","Atasco al completar un campo"],
  stall_fill_form:["stalls","Atasco al completar un formulario"], stall_select_option:["stalls","Atasco al seleccionar"],
  stall_choose_option:["stalls","Atasco al elegir opción"], stall_scroll_screen:["stalls","Atasco al desplazar la pantalla"],
  stall_focus_field:["stalls","Atasco al enfocar un campo"],
  find_patient:["search","Buscar paciente"], open_patient_record:["search","Abrir ficha"],
  get_patient_record:["search","Consultar ficha"], get_evolution:["evolution","Leer evolución"],
  list_patient_evolutions:["evolution","Listar evoluciones"], structure_clinical_evolution:["evolution","Procesar dictado"],
  get_clinical_review_plan:["evolution","Revisar propuesta"], amend_clinical_review:["evolution","Corregir propuesta"],
  get_clinical_review_status:["evolution","Consultar comprobante"], save_clinical_review:["evolution","Guardar evolución"],
  revise_existing_evolution:["evolution","Corregir evolución"], append_clinical_evolution:["evolution","Preparar borrador"],
  save_reviewed_evolution:["evolution","Guardar borrador"], get_current_evolution_draft:["evolution","Revisar borrador"],
  revise_current_draft:["evolution","Modificar borrador"], remove_existing_evolution:["evolution","Retirar evolución"],
  get_dental_chart:["chart","Consultar odontograma"], mark_teeth:["chart","Marcar piezas"],
  set_tooth_status:["chart","Cambiar estado"], set_tooth_surface:["chart","Marcar superficie"],
} as const;
export const results = {
  voice_connected:"Canal de voz conectado",intent_unclear:"Intención sin evidencia suficiente",intent_met:"Acciones con evidencia", unsupported_claim:"Éxito anunciado sin evidencia suficiente",
  unkept:"Promesa sin ejecución observada",repeat_question:"Posible pregunta redundante",different_action:"Acción distinta por revisar",
  omitted:"Sin ejecución observada",abandoned:"Orden sin cierre",
  ...voiceResults,
  executed:"Acción ejecutada", redirected:"Acción redirigida", retrying:"Reevaluación solicitada",
  retry_ok:"Paso posterior completado", unresolved:"Sin resolución verificada", rescue_timeout:"Tiempo de rescate agotado",
  running:"En curso", stalled:"Sin cierre recibido", interrupted:"Interrumpida", empty:"Sin coincidencias", ambiguous:"Varias coincidencias",
  identified:"Coincidencia única", selected:"Ficha seleccionada", waiting:"Espera una respuesta",
  blocked:"Acción bloqueada", cancelled:"Cancelada", ready:"Propuesta lista", read:"Consulta realizada",
  verified:"Guardado verificado", partial:"Resultado parcial", mismatch:"Discrepancia al releer",
  failed:"Falló", unknown:"Sin comprobar", unverified:"Guardado sin verificar",
};
export const signals = {
  intent_receipt:"Falta comprobar el resultado",intent_question:"Se volvió a preguntar antes de actuar",
  intent_gap:"Quedaron pasos sin comprobar",intent_other:"Las herramientas no coinciden con la orden",
  intent_silent:"Sin acción antes del cierre",intent_missing:"Sin llamada asociada",
  intent_promise:"Se ofreció actuar sin iniciar la tarea",intent_obstacle:"Se informó o registró una traba",
  ...voiceSignals,...uiSignals,
  permission:"Acceso denegado", conflict:"Conflicto de versión", invalid_response:"Respuesta ilegible",
  ui_missing:"Control no encontrado en la vista activa", ui_many:"Varios controles posibles",
  ui_stale:"La pantalla o la referencia cambió", ui_disabled:"Control desactivado", ui_covered:"Otra ventana cubre el control",
  none:"Sin incidencia técnica", unknown:"Origen indeterminado", validation:"Validación de entrada",
  context:"Ficha o contexto", motor:"Motor de dictado", server:"Respuesta del servidor",
  timeout:"Tiempo de espera", offline:"Sin conexión", exception:"Red o excepción local",
  audio:"Interrupción de audio", connection:"Conexión de voz perdida", expired:"Sesión vencida",
  exit:"Salida de la página", closed:"Fin de sesión durante la operación", readback:"Relectura",
  model:"Error comunicado por GPT Live", queue:"Espera de ejecución",
};
export type Area = keyof typeof areas;
export type Tool = keyof typeof tools;
export type Result = keyof typeof results;
export type Signal = keyof typeof signals;
export type Operation = {
  id:string; flow:string; at:number; build:number; platform:keyof typeof platforms;
  browser:keyof typeof browsers; mode:keyof typeof modes; tool:Tool; result:Result; signal:Signal;
  ms:number; points:Point[]; requested:number; confirmed:number; checked:number|null;
};
export const writeTools = new Set<Tool>(["fill_new_patient_form","document_save","document_issue","manage_clinical_document","make_budget","save_budget_draft","save_clinical_review","save_reviewed_evolution","revise_existing_evolution",
  "remove_existing_evolution","set_tooth_status","set_tooth_surface","mark_teeth"]);
export const issues:Result[] = ["unsupported_claim","unkept","repeat_question","different_action","omitted","abandoned","unresolved","rescue_timeout","mail_failed","mail_unknown","failed","partial","mismatch","interrupted","blocked","unknown","unverified","stalled"];
export const isTool = (key:string):key is Tool => Object.hasOwn(tools,key);
export function device(ua:string,touches:number):Pick<Operation,"platform"|"browser"> {
  const platform = /Android/i.test(ua) ? "android" : /iPhone|iPad|iPod/i.test(ua) || /Macintosh|MacIntel/i.test(ua) && touches>1 ? "ios" : "pc";
  const browser = /Edg(A|iOS)?\//i.test(ua) ? "edge" : /SamsungBrowser/i.test(ua) ? "samsung" :
    /Firefox|FxiOS/i.test(ua) ? "firefox" : /; wv\)|WebView/i.test(ua) ? "webview" :
    /Chrome|CriOS/i.test(ua) ? "chrome" : /Safari/i.test(ua) ? "safari" : "other";
  return {platform,browser};
}

export const dayMs=86_400_000;
export const maxDelay=dayMs;
export const retention=30*dayMs;
const linkedTools=Object.fromEntries(Object.entries(tools).flatMap(([name,[,label]])=>[
  ["expected_"+name,"Acción esperada · "+label],["link_"+name,"Acción asociada · "+label],["assist_"+name,"Otra acción del turno · "+label]
])) as Record<`expected_${Tool}`|`link_${Tool}`|`assist_${Tool}`,string>;
const linkedSignals=Object.fromEntries(Object.entries(signals).map(([signal,label])=>
  ["origin_"+signal,"Señal de la acción · "+label])) as Record<`origin_${Signal}`,string>;
export const operationStages={...stageLabels,...extraStages,...linkedTools,...linkedSignals};
const keys = ["id","flow","at","build","platform","browser","mode","tool","result","signal","ms","points","requested","confirmed","checked"];
const uuid = (v:unknown) => typeof v==="string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const allowed = (o:object,v:unknown) => typeof v==="string" && Object.hasOwn(o,v);
const bounded = (v:unknown,max:number) => typeof v==="number" && Number.isSafeInteger(v) && v>=0 && v<=max;
export function validOperation(raw:unknown,now=Date.now(),age=maxDelay):raw is Operation {
  if(!raw || typeof raw!=="object" || Array.isArray(raw))return false;
  const x=raw as Operation;
  if(Object.keys(x).length!==keys.length || !keys.every(k=>Object.hasOwn(x,k)) ||
    !uuid(x.id)||!uuid(x.flow)||!bounded(x.at,now+300000)||x.at<now-age||
    !bounded(x.build,now+300000)||(x.build!==0 && x.build< Date.UTC(2026,0,1))||
    !allowed(platforms,x.platform)||!allowed(browsers,x.browser)||!allowed(modes,x.mode)||
    !allowed(tools,x.tool)||!allowed(results,x.result)||!allowed(signals,x.signal)||
    !bounded(x.ms,3600000)||!bounded(x.requested,10000)||!bounded(x.confirmed,x.requested)||
    !(x.checked===null||bounded(x.checked,x.confirmed)))return false;
  return Array.isArray(x.points)&&x.points.length<=32&&x.points.every(p=>p&&typeof p==="object"&&
    (p.stage!=="audio_library_linked"&&Object.keys(p).length===3 || Object.keys(p).length===4 && Object.hasOwn(p,"budgetDiagnostic") &&
      tools[x.tool][0]==="budgets" && p.stage==="content" && p.code==="blocked" && validBudgetDiagnostic(p.budgetDiagnostic) ||
      Object.keys(p).length===5 && x.tool==="audio_route_check" && p.stage==="audio_library_linked" && p.code==="ok" &&
      uuid(p.recordingFor) && uuid(p.recordingId) && p.recordingFor!==p.recordingId ||
      Object.keys(p).length===4 && x.tool==="audio_route_check" && typeof p.stage==="string" && p.stage.startsWith("audio_library_") && p.stage!=="audio_library_linked" &&
      Object.hasOwn(p,"recordingFor") && uuid(p.recordingFor) ||
      Object.keys(p).length===4 && p.stage==="causal_trace" && p.code==="ok" && Object.hasOwn(p,"timeline") && validCausalTimeline(p.timeline)) &&
    allowed(operationStages,p.stage)&&allowed(traceCodeLabels,p.code)&&bounded(p.ms,300000));
}
type Row=Record<string,unknown>;
export function classify(tool:Tool,v:Row,points:Point[]):Result {
  if(v.blocked===true&&v.cancelled!==true&&v.saved!==true&&v.partial!==true&&v.uncertain!==true)return "blocked";
  if(v.visualVerified===true&&v.ok!==false&&!v.uncertain&&v.done!==false&&
    (tool==="show_budget_draft"&&v.shown===true||(tool==="close_budget_preview"||tool==="close_window")&&v.closed===true))return "verified";
  const extended=Object.hasOwn(universalTools,tool);
  if(extended){
    if(v.cancelled===true)return "cancelled";
    if(v.verificationFailed===true||points.some(p=>p.stage==="post_read"&&p.code==="failed"))return "mismatch";
    if(v.partial===true)return "partial";
    if(v.stopped===true&&v.done===false&&!v.uncertain)return "interrupted";
    if(v.uncertain===true||v.verificationUnavailable===true||v.stage==="uncertain")return "unverified";
    if(v.blocked===true||v.denied===true||v.needsScreen===true)return "blocked";
    if(v.pending===true||v.question||v.nextQuestion||v.inProgress===true||
      Object.keys(v).some(k=>/^needs[A-Z]/.test(k)&&v[k]===true))return "waiting";
    if(v.ok===false||v.done===false||v.valid===false||v.error||v.failed===true||v.loaded===false||
      v.pressed===false||v.updated===false||v.success===false||v.motorFailed===true||
      typeof (v.httpStatus??v.status)==="number"&&Number(v.httpStatus??v.status)>=400)return "failed";
    if(tool==="list_agenda"||tool==="open_agenda_date"&&v.internalAccess===true)return agendaReadResult(v);
    if(tool==="send_appointment_email"&&v.sent===false)return "mail_failed";
    if(tool==="list_buttons"){
      if(points.some(p=>p.code==="blocked"))return "blocked";
      return buttonList(v)?"read":"unknown";
    }
    if(v.verified===true&&v.saved!==false)return "verified";
    if(v.verified===true&&v.saved===false)return "mismatch";
    if(v.saved===true||v.verified===false)return "unverified";
    if(points.some(p=>p.code==="blocked"))return "blocked";
    if(v.prepared===true||v.ready===true)return "ready";
    // Consultas con respuestas estructuradas sin ok. HTTP 200 solo no acredita la lectura.
    if(tool==="find_evolutions_by_date"&&Array.isArray(v.evolutions))return v.evolutions.length?"read":"empty";
    if(tool==="agenda_confirmations"&&Array.isArray(v.confirmadas)&&v.totals&&typeof v.totals==="object"){
      if(v.signalsCheck==="partial")return "partial";
      if(v.signalsCheck==="complete")return "read";
    }
    if(tool==="consult_speakdent_manual"&&Array.isArray(v.topics)&&Array.isArray(v.examples))
      return v.topics.length||v.examples.length||Array.isArray(v.fixes)&&v.fixes.length?"read":"empty";
    if(tool==="manage_clinic_operations"&&(Array.isArray(v.sections)&&Array.isArray(v.patientTabs)||
      typeof v.screen==="string"&&Array.isArray(v.tools)||typeof v.area==="string"&&v.data&&typeof v.data==="object"))return "read";
    if(tool==="list_patient_budgets"&&Array.isArray(v.budgets)||tool==="list_budget_drafts"&&Array.isArray(v.drafts)||
      tool==="list_team"&&Array.isArray(v.members)&&Array.isArray(v.professionals)||
      tool==="list_reminders"&&Array.isArray(v.reminders))return "read";
    if(tool==="list_budget_protocols"&&Array.isArray(v.protocols))return v.protocols.length?"read":"empty";
    if(tool==="search_budget_tariffs"&&Array.isArray(v.results))return v.results.length?"read":"empty";
    if(tool==="get_screen_state"&&Object.keys(v).length>0)return "read";
    if(tool==="get_budget_draft"&&typeof v.draftId==="string")return "read";
    if(v.done===true||v.pressed===true||v.updated===true||v.loaded===true||v.discarded===true||
       v.success===true||v.ok===true||v.valid===true||v.shown===true)return "executed";
  }
  const voice=voiceResult(tool,v,points);
  if(voice)return voice;
  const write=writeTools.has(tool);
  if(write && v.saved===true && (v.verificationFailed===true || v.verified===true && Array.isArray(v.failed) && v.failed.length>0))return "mismatch";
  if(v.partial===true || (Number(v.applied)>0 && v.saved===false))return "partial";
  if(v.verificationUnavailable===true || v.uncertain===true || v.stage==="uncertain")return write?"unverified":"unknown";
  if(v.verified===true&&v.saved===false&&write ||
      points.some(p=>p.stage==="post_read"&&p.code==="failed"))return "mismatch";
  if(v.saved===true&&write)return v.verified===true?"verified":"unverified";
  if(v.cancelled===true)return "cancelled";
  if(v.motorFailed===true||v.verificationFailed===true||typeof v.error==="string"||v.stage==="failed")return "failed";
  if(tool==="find_patient"){
    if(Number(v.matchCount)>1)return "ambiguous";
    if(v.matchCount===0 || v.foundInApp===false)return "empty";
    if(v.needsClarification===true)return "waiting";
    if(v.matchCount===1&&v.foundInApp===true)return "identified";
  }
  if(v.needsVoiceConfirmation===true||v.needsConfirmation===true||v.needsClarification===true||
     typeof v.nextQuestion==="string"||Array.isArray(v.questions)&&v.questions.length>0||v.inProgress===true)return "waiting";
  if(v.blocked===true||v.tooLong===true||points.some(p=>p.code==="blocked"))return "blocked";
  if(v.prepared===true||v.ready===true)return "ready";
  if(tool==="open_patient_record"&&(v.internalAccess===true||v.shown===true))return "selected";
  if(tool==="revise_existing_evolution"&&v.updated===true&&points.some(p=>p.stage==="post_read"&&p.code==="ok"))return "verified";
  if(tool==="remove_existing_evolution"&&v.evolutionVerified===true)return "unverified";
  if(v.updated===true||v.deleted===true)return write?(v.verified===true?"verified":"unverified"):"ready";
  // El vademécum respondió que no tiene ese dato. No es un fallo, salvo que no haya podido cargarse.
  if(tool==="consult_vademecum"&&v.found===false&&v.unavailable!==true&&
    typeof v.message==="string"&&!points.some(p=>p.code==="failed"||p.code.startsWith("http_")||p.code==="timeout"||p.code==="network_or_exception"))return "empty";
  if(tool==="list_agenda_blocks"&&Array.isArray(v.blocks)&&typeof v.total==="number")return v.blocks.length?"read":v.total===0?"empty":"unknown";
  // Con lastVisit la consulta devuelve la fecha y los identificadores, no la lista de textos.
  if(tool==="list_patient_evolutions"&&typeof v.patientId==="number"&&Array.isArray(v.evolutionIds))return v.clinicalDate?"read":"empty";
  if(v.saved===false&&write||v.ok===false||v.internalAccess===false||v.updated===false||v.shown===false||
     v.prepared===false||v.retrieved===false||v.found===false||v.done===false)return "failed";
  if(tool==="list_patient_evolutions" && Array.isArray(v.evolutions))return "read";
  if(v.found===true||v.retrieved===true||v.shown===true||v.ok===true||v.done===true)return "read";
  return points.some(p=>p.code==="failed"||p.code.startsWith("http_")||p.code==="timeout"||p.code==="network_or_exception")?"failed":"unknown";
}
export function cause(result:Result,points:Point[],online=true):Signal {
  if(result==="mismatch")return "readback";
  if(!issues.includes(result)&&result!=="existing"&&result!=="correction")return "none";
  // El marcador de rechazo genérico no prueba que haya fallado la validación.
  points=points.filter(p=>!p.budgetDiagnostic||!["http","unclassified"].includes(p.budgetDiagnostic.kind));
  const voice=voiceCause(result,points);
  if(voice)return voice;
  const point=points.find(p=>p.code==="timeout"||p.code==="network_or_exception"||p.code.startsWith("http_")) ??
    points.find(p=>p.stage!=="result"&&["failed","blocked","uncertain"].includes(p.code));
  if(!point)return "unknown";
  if(point.code==="network_or_exception")return online?"exception":"offline";
  if(point.code==="timeout")return "timeout";
  if(point.code.startsWith("http_"))return "server";
  if(point.stage==="input")return "validation";
  if(point.stage==="context"||point.stage==="navigation")return "context";
  if(point.stage==="motor")return "motor";
  if(point.stage==="post_read"||point.stage==="pre_read")return "readback";
  return "unknown";
}


