import { registeredQuestion, expiredReviewQuestion, voicePermissionProblem, revokeVoiceQuestion, type VoiceQuestion, lateVoiceAffirmation, pendingVoiceConfirmation, aboutAction, declinesClinicalWrite, voiceActionKey, type askVoiceConfirmation } from "./live-voice-confirm.ts";
import {ReviewReply} from "./niza-review-acceptance.ts";
import {changesOffer,refusesOffer,trustsAnswer} from "./niza-declared-answer.ts";
import type {ReviewGateAudit,ReviewGateReason} from "./niza-review-gates.ts";
// La identidad de una operación no es necesariamente la ficha que está a la vista.
// Lista cerrada: solo rutas de lectura sin destinatario implícito o con identidad exacta.
// No usar la clasificación general de "read" del modelo para autorizar una acción.
type Args = Record<string, unknown>;
const accountReads = new Set([
  "find_patient","find_evolutions_by_date","list_agenda","agenda_confirmations","list_app_appointments",
  "get_appointment_availability","search_agenda_availability","list_agenda_blocks",
  "list_received_imaging","list_received_medical","search_budget_tariffs","list_budget_protocols",
  "consult_speakdent_manual","list_local_printers","get_evolution_guide",
  "list_call_lists","list_reminders","list_team","get_cash_status","get_finance_report",
  "list_consent_templates","consult_clinical_catalog","consult_dental_knowledge",
]);
// Estas lecturas tienen una ruta de servidor que recibe un patientId explícito y comprueba el propietario.
// No incluir aquí revisores, formularios, archivos con OCR, acciones de pantalla ni gestores mixtos.
const identifiedReads = new Set([
  "get_patient_record","list_patient_evolutions","get_evolution","get_dental_chart",
  "list_patient_images","list_patient_payments","list_budget_treatments","list_clinical_documents",
]);
const id = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

export function accountRead(name: string, args: Args): boolean {
  return accountReads.has(name) || name === "manage_clinic_operations" &&
    (args.action === "list" || args.action === "capabilities");
}

export type CoordinationScope = "account-read" | "identified-read" | "direct-agenda" | "screen";
type CoordinationInput = {
  name: string;
  args: Args;
  // Se capturó al encolar. Un ID inferido de la ficha posterior nunca habilita esta excepción.
  explicitPatient?: number;
  finalOrder: boolean;
  settledAppointment?: boolean;
  internalAgendaRead?: boolean;
};
export function coordinationScope({name,args,explicitPatient,finalOrder,settledAppointment,internalAgendaRead}: CoordinationInput): CoordinationScope {
  if (accountRead(name,args) || name === "open_agenda_date" && internalAgendaRead && finalOrder) return "account-read";
  if (!id(explicitPatient) || args.patientId !== explicitPatient) return "screen";
  if (identifiedReads.has(name)) return "identified-read";
  const dateTime = typeof args.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.day) &&
    typeof args.time === "string" && /^\d{2}:\d{2}$/.test(args.time);
  // Datos expresamente fijados para una sola cita. Esto solo desvincula la pantalla:
  // los canales, el turno, la confirmación, la revisión del destinatario y los permisos
  // siguen en el ejecutor y en la API. Nunca reenvía ni aprueba una escritura.
  if ((finalOrder || settledAppointment && name === "create_appointment") && dateTime && (name === "create_appointment" ||
      (name === "send_appointment_email" || name === "prepare_appointment_whatsapp") &&
        typeof args.agendaRef === "string" && !!args.agendaRef.trim())) return "direct-agenda";
  return "screen";
}

export function detachedRead(scope: CoordinationScope): boolean {
  return scope === "account-read" || scope === "identified-read";
}

type ScreenChange = {patientChanged: boolean; sensitiveTurnChanged: boolean; editChanged: boolean};
export function screenChangeBlocks(scope: CoordinationScope, changes: ScreenChange): boolean {
  return scope === "screen" && (changes.patientChanged || changes.sensitiveTurnChanged || changes.editChanged);
}


/** Misma decisión en los tres puntos del ejecutor (cola, reserva y envío).
 * La etapa indica por separado si cambió la orden, la respuesta del proveedor
 * o el contexto; los límites de pantalla y agenda siguen en cada ruta. */
export function executionContextProblem(input:{
  kind:string;turnCurrent:boolean;responseStale:boolean;scopeChanged:boolean;
}):"turn_sequence"|"response_origin"|"handoff_revision"|undefined {
  if(input.kind!=="effect" && input.kind!=="draft")return;
  if(input.responseStale)return "response_origin";
  if(input.kind!=="effect")return;
  if(!input.turnCurrent)return "turn_sequence";
  if(input.scopeChanged)return "handoff_revision";
}

// La cola y el turno acústico no son lo mismo. La única reasociación admitida es una
// pregunta exacta de ESTA conexión, emitida en el turno anterior, con respuesta final
// afirmativa. La clase no consume el permiso ni ejecuta la operación.
// El servidor devuelve las revisiones por separado. No confiar en una versión
// suministrada por el modelo ni cambiar los argumentos que debe confirmar.
function discardVersions(args:Args,rows:unknown){
  const ids=args.draftIds;
  if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||
     !Array.isArray(rows)||rows.length!==ids.length)return;
  if(!rows.every((d,i)=>typeof ids[i]==="string"&&ids[i]&&d?.draftId===ids[i]&&
      d.patientId===args.patientId&&typeof d.revision==="string"&&d.revision))return;
  return JSON.stringify(rows.map(d=>[d.draftId,d.revision]));
}
type VoiceTicket={origin?:{key:string;patient:unknown};presented?:number;versions?:string;id:string;key:string;turn:number;scope:number;offer:VoiceQuestion;name:string;args:Args;misses:number;lastMiss?:number;lastClip?:number};
type VoiceReply={turn:number;scope:number;fresh:boolean;final:boolean;text:string;stale:boolean};
export type WrittenOffer={id:string;name:string;args:Args;turn:number;scope:number;patient?:number;origin?:string;question:string};

/** Solo un prompt real solicita contenido en answer. No es un consentimiento
 * y no puede contestar otro diálogo aunque se repita el identificador. */
export function exactPromptAnswer(promptId:string|undefined,name:string,args:Args,
  offer:Pick<WrittenOffer,"id"|"name"|"turn"|"scope">|undefined,reply:VoiceReply){
  if(!promptId||!offer||offer.name!==name||offer.id!==promptId||args.confirmationId!==promptId||
    offer.turn+1!==reply.turn||offer.scope!==reply.scope||reply.stale||reply.fresh||!reply.final||
    typeof args.answer!=="string"||!args.answer.trim()||args.answer.trim().length>500||
    declinesClinicalWrite(reply.text)||!pendingVoiceConfirmation(name,args))return false;
  const plain=(value:string)=>value.normalize("NFC").replace(/\s+/g," ").trim();
  return plain(args.answer)===plain(reply.text);
}

/** Un ID en una llamada de texto tampoco es un sí. Solo vale la contestación
 * del mensaje inmediatamente posterior dirigida a la pregunta aún vigente. */
export function writtenProposal(o:WrittenOffer|undefined,id:unknown,reply:{turn:number;scope:number;patient?:number;text:string},accepts=false){
  if(!o||o.id!==id||o.scope!==reply.scope||o.patient!==reply.patient||reply.turn!==o.turn+1||
     !reply.text.trim()||!pendingVoiceConfirmation(o.name,{...o.args,confirmationId:o.id}))return;
  if(accepts&&trustsAnswer(o.name,o.args)&&!refusesOffer(o.name,reply.text)&&!changesOffer(reply.text,o.question)||
     ReviewReply.confirmsProposal(o.name,reply.text,o.question))return o;
}

type MatchesProposal=(args:Args,reviewId:string,sameOrigin:boolean)=>boolean;
/** Identifica la propuesta sin conceder ni consumir el permiso. El llamador
 * comprueba por separado el turno, la ficha y lo que contestó el profesional. */
export function repeatProposal(name:string,args:Args,offer:{id:string;name:string;args:Args;origin?:string},matches?:MatchesProposal):Args&{confirmationId:string}|undefined {
  // El descarte lleva la selección y las versiones de borrador resueltas por
  // Smart Budget. No se puede reponer su permiso en un cambio de canal.
  if(name==="discard_budget_draft")return;
  if(offer.name!==name||args.answer!==undefined||
     args.confirmationId!==undefined&&args.confirmationId!==offer.id)return;
  const exact={...offer.args,confirmationId:offer.id};
  if(!pendingVoiceConfirmation(name,exact))return;
  const key=voiceActionKey(name,args);
  if(name==="manage_clinic_operations"&&offer.args.action==="apply"){
    const {reviewId}=offer.args;
    if(typeof reviewId!=="string"||!reviewId||args.reviewId!==undefined&&args.reviewId!==reviewId)return;
    // Al repetir prepare, Live puede agregar el ID devuelto por la pregunta.
    // Solo el gestor sabe cotejar campos normalizados contra esa revisión viva.
    const {reviewId:echoed,...withoutId}=args;
    const sameOrigin=args.action==="prepare"&&(offer.origin===key||echoed===reviewId&&offer.origin===voiceActionKey(name,withoutId));
    if(matches?matches(args,reviewId,sameOrigin):sameOrigin||key===voiceActionKey(name,exact))return exact;
    return;
  }
  if(key===voiceActionKey(name,exact))return {...args,confirmationId:offer.id};
}
// Etiquetar la primera condición fallida sin conservar valores clínicos.
function actionProblem(ticket:VoiceTicket,name:string,args:Args):ReviewGateReason|undefined{
  if(ticket.key===voiceActionKey(name,args))return;
  if(ticket.name!==name)return "review_tool_mismatch";
  if(ticket.args.patientId!==args.patientId)return "review_patient_mismatch";
  if(ticket.args.reviewId!==args.reviewId)return "review_id_mismatch";
  if(ticket.args.revision!==args.revision)return "review_revision_mismatch";
  return "review_args_mismatch";
}
function auditReject(audit:ReviewGateAudit|undefined,reason:ReviewGateReason):undefined{audit?.(reason);return undefined;}

// El origen de una orden completa no cambia su significado. No construir texto
// a partir de argumentos del modelo ni de una respuesta de una interacción anterior.
export function completedOrder(reply:VoiceReply){
  const text=reply.text.trim();
  if(!reply.final||reply.fresh||reply.stale||!text||text.length>=600)return;
  return {text,turn:reply.turn,scope:reply.scope};
}
export function explicitReviewSave(text:string){
  const words=text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[,.!]+/g," ").replace(/\s+/g," ").trim();
  return /^(?:niza )?(?:si |por favor )?(?:guarda|guardala|guarda la evolucion|registra la evolucion|registrala)(?: por favor| ahora| gracias)?$/.test(words);
}
/** La llamada repite el bloqueo preguntado, entero o tal como se pidió antes de completar sus datos. */
export function sameUnlockAsked(asked:Args,origin:string|undefined,args:Args){
  return origin===voiceActionKey("remove_agenda_block",args)||Object.entries(args).every(([key,value])=>
    key==="confirmationId"||value===undefined||value===null||value===asked[key]);
}
export class VoiceConfirmationTurns {
  private latest?:VoiceTicket;
  private question:typeof askVoiceConfirmation;
  private turn:()=>number;
  private scope:()=>number;
  constructor(question:typeof askVoiceConfirmation,turn:()=>number,scope:()=>number){
    this.question=question;this.turn=turn;this.scope=scope;
  }
  /** Una lectura no renueva el plazo ni mueve la pregunta al turno de la respuesta.
   * Reutilizar solo operaciones con identidad y versión explícitas. */
  ask=(name:string,args:Args,question:string,now?:number,pendingDrafts?:unknown):VoiceQuestion=>{
    const prior=this.latest;
    const key=voiceActionKey(name,args);
    const discard=name==="discard_budget_draft";
    const versions=discard?discardVersions(args,pendingDrafts):undefined;
    const versioned=discard?!!versions&&prior?.versions===versions:typeof args.revision==="string"&&!!args.revision;
    // Un reintento idéntico del odontograma en el mismo turno no cambia la pregunta.
    const sameMark=prior?.turn===this.turn()&&Number.isInteger(args.toothFDI)&&
      (name==="set_tooth_status"||name==="set_tooth_surface");
    const sameMail=name==="send_budget_email"&&id(args.budgetId)&&typeof args.reviewId==="string"&&!!args.reviewId;
    const sameUnlock=name==="remove_agenda_block"&&prior&&this.turn()>=prior.turn&&this.turn()<=prior.turn+1&&id(args.blockId)&&versioned&&args.answer===undefined&&
      (args.confirmationId===undefined||args.confirmationId===prior?.id);
    if(prior&&(sameUnlock||id(args.patientId)&&(versioned||sameMark||sameMail))&&
       prior.scope===this.scope()&&prior.key===key&&prior.offer.question===question.replace(/\s+/g," ").trim().slice(0,400)&&
       pendingVoiceConfirmation(name,{...args,confirmationId:prior.id},now)){
      // Una relectura no renueva ni consume el permiso. Conserva el turno original
      // para una respuesta ya recibida y el de la presentación más reciente.
      if(name==="save_clinical_review")prior.presented=this.turn();
      return sameMark||sameMail||sameUnlock?{...prior.offer,alreadyAsked:true,message:"La misma pregunta sigue pendiente. Escucha la respuesta sin volver a preguntar."}:prior.offer;
    }
    this.revoke();
    const offer=this.question(name,args,question,now);
    this.latest={versions,id:offer.confirmationId,key,turn:this.turn(),scope:this.scope(),offer,name,args:{...args,confirmationId:offer.confirmationId},misses:0};
    return offer;
  };
  /** Una pregunta creada por un ejecutor externo también delimita la captura
   * de audio. No crea ni consume un permiso ni renueva su caducidad. */
  attach(name:string,offer:VoiceQuestion){
    const id=offer.confirmationId;
    if(this.latest?.id===id)return false;
    const source=registeredQuestion(name,id,offer.question);
    if(!source||name==="save_clinical_review")return false;
    this.revoke();
    this.latest={...source,id,offer,name,scope:this.scope(),turn:this.turn(),misses:0};
    return true;
  }
  revoke(){
    if(this.latest)revokeVoiceQuestion(this.latest.id);
    this.latest=undefined;
  }
  active(){
    const o=this.latest;
    return o&&o.scope===this.scope()&&pendingVoiceConfirmation(o.name,o.args)?o:undefined;
  }
  /** Niza repitió el envío sin decir a qué pregunta responde (26-dic-2026, 19:16: se preguntó dos veces).
   * Solo ubica la pregunta vigente del mismo documento, paciente y ficha: no autoriza. El ejecutor vuelve a cotejar folio,
   * contenido y destinatario con ese permiso, y si algo cambió pregunta de nuevo. */
  pendingBudgetMail(args:Args,patient:unknown){
    const o=this.active();
    if(!o||o.name!=="send_budget_email"||!id(o.args.patientId)||!id(o.args.budgetId)||
       (patient!=null&&patient!==o.args.patientId)||(o.origin&&o.origin.patient!==patient)||
       typeof o.args.reviewId!=="string"||!o.args.reviewId||
       (args.confirmationId!==undefined&&args.confirmationId!==o.id)||
       Object.keys(args).some(k=>!["patientId","budgetId","reviewId","confirmationId"].includes(k)))return;
    // Si falta parte del destino, exigir el permiso explícito de la pregunta entregada en esa ficha.
    if((args.patientId===undefined||args.budgetId===undefined)&&
       (args.confirmationId!==o.id||patient!==o.args.patientId||o.origin?.key!==o.key))return;
    const exact={patientId:o.args.patientId,budgetId:o.args.budgetId,reviewId:o.args.reviewId,...args};
    if(voiceActionKey(o.name,exact)===o.key)return {...exact,confirmationId:o.id};
  }
  budgetMailProblem(args:Args,patient:unknown):ReviewGateReason|undefined{
    const o=this.active();
    if(!o?.origin||o.origin.key!==o.key||!this.pendingBudgetMail(args,patient))return "review_order_binding";
    if(this.turn()<=o.turn)return "review_turn_same";
  }
  /** Una llamada anticipada o repetida no produce otra pregunta ni prolonga la revisión. */
  clarifyBudgetMail(id:string|undefined){
    const o=this.active(),turn=this.turn();
    if(!o||o.name!=="send_budget_email"||o.id!==id||turn<=o.turn||o.lastMiss===turn)return false;
    o.lastMiss=turn;
    return true;
  }
  repeatedDelivery(name:string,args:Args,patient:unknown){
    const o=this.active();
    if(!o||o.name!==name||args.confirmationId!==undefined)return;
    if(o.args.action!=="email")return o.key===voiceActionKey(name,args)?o.id:undefined;
    const same=(value:unknown,expected:unknown)=>value===undefined||value===null||value===expected;
    return args.email===true&&same(args.patientId??patient,o.args.patientId)&&same(args.documentId,o.args.documentId)?o.id:undefined;
  }
  /** Con qué orden se llegó a la pregunta, tal como la pidió Niza. */
  askedFor(id:string,name:string,args:Args,patient:unknown){
    const o=this.latest;
    if(!o||o.id!==id||o.name!==name)return;
    const key=voiceActionKey(name,args);
    if(name==="send_budget_email"){
      // El PDF puede tardar entre crear la pregunta y entregarla. El turno comienza al entregarla,
      // y una relectura nunca mueve ese límite sobre una respuesta que ya llegó.
      if(o.origin||key!==o.key||o.scope!==this.scope())return;
      o.turn=this.turn();
    }
    this.latest={...o,origin:{key,patient}};
  }
  /** La misma orden, repetida sin decir a qué pregunta responde. Devuelve los datos con ese permiso; no autoriza:
   * quien llama exige un «sí» claro y el ejecutor vuelve a cotejar. Otro dato u otra ficha es otra orden. */
  repeatedOrder(name:string,args:Args,patient:unknown,matches?:MatchesProposal):Args&{confirmationId:string}|undefined{
    const o=this.active();
    if(name==="discard_budget_draft"||!o?.origin||o.name!==name||o.origin.patient!==patient||args.answer!==undefined)return;
    if(args.confirmationId!==undefined&&name!=="manage_clinic_operations")return;
    // Cuando el ejecutor resolvió solo parte de una orden, sus argumentos
    // de salida no expresan por sí solos lo que autorizó el profesional.
    if(name!=="manage_clinic_operations"&&o.origin.key!==voiceActionKey(name,args))return;
    const exact=repeatProposal(name,args,{...o,origin:o.origin.key},matches);
    if(exact)return exact;
    // Algunos ejecutores completan datos al leer la pantalla y vuelven a
    // cotejarlos al aplicar. Conservar aquí la orden original, sin rellenarlos.
    if(name!=="manage_clinic_operations"&&o.origin.key===voiceActionKey(name,args))
      return {...args,confirmationId:o.id};
  }
  /** El modelo no decide el destino. Solo el coordinador puede reponer un ID omitido,
   * nunca sustituir uno incorrecto, y solamente para la misma versión completa. */
  bindReview(args:Args,audit?:ReviewGateAudit){
    const o=this.latest;
    const reject=(reason:ReviewGateReason)=>auditReject(audit,reason);
    if(!o)return reject("review_offer_missing");
    if(o.scope!==this.scope())return reject("review_scope_changed");
    const permission=voicePermissionProblem(o.name,o.args);
    if(permission)return reject(permission);
    if(o.name!=="save_clinical_review")return reject("review_tool_mismatch");
    if(!id(args.patientId))return reject("review_patient_missing");
    if(typeof args.reviewId!=="string"||!args.reviewId)return reject("review_id_missing");
    if(typeof args.revision!=="string"||!args.revision)return reject("review_revision_missing");
    if(args.answer!==undefined)return reject("review_model_answer");
    const mismatch=actionProblem(o,o.name,args);
    if(mismatch)return reject(mismatch);
    if(args.confirmationId!==undefined&&args.confirmationId!==o.id)return reject("review_confirmation_wrong");
    return o.id;
  }
  // Una orden nueva y explícita puede seguir a una relectura. «Sí» por sí
  // solo sigue perteneciendo a la pregunta inmediatamente anterior.
  orderFor(name:string,args:Args,reply:VoiceReply,audit?:ReviewGateAudit){
    const order=completedOrder(reply),o=this.latest;
    const reject=(reason:ReviewGateReason)=>auditReject(audit,reason);
    if(!order)return reject(!reply.final?"review_final_missing":reply.fresh?"review_fresh_input":reply.stale?"review_provider_stale":!reply.text.trim()?"review_empty_reply":"review_reply_limit");
    if(!o)return reject("review_offer_missing");
    if(o.name!==name)return reject("review_tool_mismatch");
    if(o.scope!==this.scope()||o.scope!==order.scope)return reject("review_scope_changed");
    if(order.turn!==this.turn())return reject("review_turn_current");
    if(order.turn<=o.turn)return reject(order.turn<o.turn?"review_turn_before":"review_turn_same");
    if(args.answer!==undefined)return reject("review_model_answer");
    if(args.confirmationId!==undefined&&args.confirmationId!==o.id)return reject("review_confirmation_wrong");
    const mismatch=actionProblem(o,name,args);
    if(mismatch)return reject(mismatch);
    if(declinesClinicalWrite(aboutAction(name,order.text)))return reject("review_declined");
    if(/[¿?]/.test(order.text))return reject("review_reply_question");
    const review=name==="save_clinical_review";
    const explicit=review&&explicitReviewSave(order.text);
    if(order.turn!==o.turn+1&&order.turn!==(o.presented??o.turn)+1)return reject("review_turn_after");
    if(!explicit&&!lateVoiceAffirmation(name,order.text))return reject("review_reply_not_affirmative");
    if(review){
      if(!id(args.patientId))return reject("review_patient_missing");
      if(!args.reviewId)return reject("review_id_missing");
      if(!args.revision)return reject("review_revision_missing");
    }else if(args.confirmationId!==o.id)return reject("review_confirmation_missing");
    const expired=explicit&&expiredReviewQuestion(o.id,args);
    const permission=expired?undefined:voicePermissionProblem(name,o.args);
    if(permission)return reject(permission);
    return {...order,id:o.id,expired};
  }
  /** Solo la pregunta pendiente emitida en el turno recién recuperado, nunca su respuesta. */
  reviewForNextVoice(recoveredTurn:number,patientId?:number|null){
    const o=this.active();
    // El inicio de voz tras la orden recuperada no es un turno adicional. Solo
    // conservar la pregunta que acaba de entregarse, sin heredar autorización.
    if(!o||o.turn!==recoveredTurn||this.turn()!==recoveredTurn)return;
    if(o.name==="save_clinical_review")return o.misses===0&&o.args.patientId===patientId&&this.bindReview(o.args)===o.id?o.id:undefined;
    // El panel registra el origen una vez que entrega la pregunta. También
    // fuera de la ficha el inicio del audio y sus palabras son un único turno.
    if(o.origin&&o.origin.patient===patientId&&(o.args.patientId===undefined||o.args.patientId===patientId))return o.id;
  }
  /** La hora no tiene patientId. Conservar el destino íntegro de la pregunta
   * entregada, incluida su revisión, y exigir el turno inmediatamente posterior. */
  unlockProblem(args:Args,patient:unknown):ReviewGateReason|undefined{
    const o=this.latest;
    if(!o||o.name!=="remove_agenda_block"||!o.origin)return "review_offer_missing";
    if(o.scope!==this.scope()||o.origin.patient!==patient)return "review_scope_changed";
    if(args.answer!==undefined)return "review_model_answer";
    if(args.confirmationId!==o.id)return "review_confirmation_wrong";
    if(!id(args.blockId)||!args.revision)return "review_revision_missing";
    const mismatch=actionProblem(o,o.name,args)??voicePermissionProblem(o.name,args);
    if(mismatch)return mismatch;
    const turn=this.turn();
    if(turn<=o.turn)return turn===o.turn?"review_turn_same":"review_turn_before";
    // Varias frases después de la pregunta no la anulan: `ReviewReply` las oyó todas y sabe si alguna la negó o la cambió.
  }
  /** El «sí» a un bloqueo de una sola fecha. Niza puede repetir la llamada tal como la pidió, sin los datos que completó la
   * pregunta: se usan los de la pregunta. Un dato distinto es otra orden y no se vincula. */
  unlockAnswer(args:Args,patient:unknown):Args|undefined{
    const o=this.active();
    if(!o?.origin||o.name!=="remove_agenda_block"||o.args.removeScope==="series"||args.confirmationId!==o.id||
      args.answer!==undefined||o.origin.patient!==patient)return;
    return sameUnlockAsked(o.args,o.origin.key,args)?{...o.args}:undefined;
  }
  /** Una aclaración por cada respuesta que no se entendió. No renueva el permiso, y un reintento de la herramienta sin
   * voz nueva no cuenta como respuesta: ahí se espera. */
  clarifyUnlock(id:string|undefined){
    const o=this.active();
    if(!o||o.name!=="remove_agenda_block"||o.id!==id||o.misses&&this.turn()<=o.turn)return false;
    o.misses++;
    o.turn=this.turn();
    return true;
  }
  /** Un nuevo intento exige voz NUEVA tras una aclaración explícita. No crea una segunda
   * autorización ni prolonga el plazo. El mismo evento duplicado no cuenta dos veces. */
  retryReply(args:Args,clip?:number){
    const o=this.active(),turn=this.turn();
    if(!o||this.bindReview(args)!==o.id||turn<o.turn||turn>(o.presented??o.turn)+1)return;
    const newClip=clip!==undefined&&clip>(o.lastClip??0);
    if(newClip||turn>o.turn&&o.lastMiss!==turn){
      this.latest={...o,turn,presented:turn,lastMiss:turn,lastClip:clip??o.lastClip,misses:o.misses+1};
    }
    return this.latest!.misses;
  }
  /** El rescate tampoco puede aprobar un permiso viejo que el modelo presente después de recibir el final. */
  matchesRecovered(name:string,args:Args,reply:VoiceReply,audit?:ReviewGateAudit){
    const offer=this.latest;
    const reject=(reason:ReviewGateReason)=>{audit?.(reason);return false;};
    if(!offer)return reject("review_offer_missing");
    if(offer.name!==name)return reject("review_tool_mismatch");
    if(offer.scope!==this.scope())return reject("review_scope_changed");
    if(reply.turn===offer.turn+1||name!=="save_clinical_review")return this.resolve(offer,reply,name,args,audit)==="confirmed";
    if(args.confirmationId!==offer.id)return reject(args.confirmationId===undefined?"review_confirmation_missing":"review_confirmation_wrong");
    const order=this.orderFor(name,args,reply,audit);
    if(!order)return false;
    if(order.id!==offer.id)return reject("review_order_binding");
    const permission=voicePermissionProblem(name,args);
    if(permission)return reject(permission);
    return true;
  }
  resolve(ticket:VoiceTicket,reply:VoiceReply,name:string,args:Args,audit?:ReviewGateAudit):"wait"|"confirmed"|"rejected"{
    const reject=(reason:ReviewGateReason)=>{audit?.(reason);return "rejected" as const;};
    const wait=(reason:ReviewGateReason)=>{audit?.(reason);return "wait" as const;};
    if(this.latest!==ticket)return reject("review_offer_replaced");
    if(reply.scope!==ticket.scope)return reject("review_scope_changed");
    if(reply.stale)return reject("review_provider_stale");
    if(reply.turn<ticket.turn)return reject("review_turn_before");
    if(reply.turn>ticket.turn+1)return reject("review_turn_after");
    if(args.confirmationId!==ticket.id)return reject(args.confirmationId===undefined?"review_confirmation_missing":"review_confirmation_wrong");
    if(args.answer!==undefined)return reject("review_model_answer");
    const mismatch=actionProblem(ticket,name,args);
    if(mismatch)return reject(mismatch);
    const permission=voicePermissionProblem(name,args);
    if(permission)return reject(permission);
    if(reply.turn===ticket.turn)return wait("review_turn_same");
    if(declinesClinicalWrite(aboutAction(name,reply.text)))return reject("review_declined");
    if(reply.fresh||!reply.final)return wait(reply.fresh?"review_fresh_input":"review_final_missing");
    if(/[¿?]/.test(reply.text))return reject("review_reply_question");
    return ReviewReply.confirmsProposal(name,reply.text,ticket.offer.question)?"confirmed":reject("review_reply_not_affirmative");
  }
}

// El silencio solo permite reutilizar contexto en el mismo turno. Nunca sustituye un permiso.
export function settledContext(input:{
  text:string; current:boolean; fresh:boolean; stale:boolean; ended:boolean; quiet:boolean;
}){
  return input.current&&!input.fresh&&!input.stale&&input.ended&&input.quiet&&
    !!input.text.trim()&&!/\b(?:no|nunca|espera|pero|mejor|corrige|detente|perd[oó]n)\b|[¿?]/iu.test(input.text);
}

export function explicitPdfView(text:string){
  return /^(?:niza )?(?:muestrame|ensename|quiero ver|previsualiza) (?:el )?(?:pdf(?: del presupuesto)?|presupuesto en pdf)(?: por favor)?$/.test(
    text.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[.,!¡]+/g," ").replace(/\s+/g," ").trim());
}
