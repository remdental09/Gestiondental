import { expiredReviewQuestion, revokeVoiceQuestion, type VoiceQuestion, lateVoiceAffirmation, pendingVoiceConfirmation, declinesClinicalWrite, voiceActionKey, type askVoiceConfirmation } from "./live-voice-confirm.ts";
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
  internalAgendaRead?: boolean;
};
export function coordinationScope({name,args,explicitPatient,finalOrder,internalAgendaRead}: CoordinationInput): CoordinationScope {
  if (accountRead(name,args) || name === "open_agenda_date" && internalAgendaRead && finalOrder) return "account-read";
  if (!id(explicitPatient) || args.patientId !== explicitPatient) return "screen";
  if (identifiedReads.has(name)) return "identified-read";
  const dateTime = typeof args.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.day) &&
    typeof args.time === "string" && /^\d{2}:\d{2}$/.test(args.time);
  // Datos expresamente fijados para una sola cita. Esto solo desvincula la pantalla:
  // los canales, el turno, la confirmación, la revisión del destinatario y los permisos
  // siguen en el ejecutor y en la API. Nunca reenvía ni aprueba una escritura.
  if (finalOrder && dateTime && (name === "create_appointment" ||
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
type VoiceTicket={presented?:number;versions?:string;id:string;key:string;turn:number;scope:number;offer:VoiceQuestion;name:string;args:Args;misses:number;lastMiss?:number;lastClip?:number};
type VoiceReply={turn:number;scope:number;fresh:boolean;final:boolean;text:string;stale:boolean};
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
    if(prior&&id(args.patientId)&&versioned&&
       prior.scope===this.scope()&&prior.key===key&&prior.offer.question===question.replace(/\s+/g," ").trim().slice(0,400)&&
       pendingVoiceConfirmation(name,{...args,confirmationId:prior.id},now)){
      // Una relectura no renueva ni consume el permiso. Conserva el turno original
      // para una respuesta ya recibida y el de la presentación más reciente.
      if(name==="save_clinical_review")prior.presented=this.turn();
      return prior.offer;
    }
    this.revoke();
    const offer=this.question(name,args,question,now);
    this.latest={versions,id:offer.confirmationId,key,turn:this.turn(),scope:this.scope(),offer,name,args:{...args,confirmationId:offer.confirmationId},misses:0};
    return offer;
  };
  revoke(){
    if(this.latest)revokeVoiceQuestion(this.latest.id);
    this.latest=undefined;
  }
  active(){
    const o=this.latest;
    return o&&o.scope===this.scope()&&pendingVoiceConfirmation(o.name,o.args)?o:undefined;
  }
  /** El modelo no decide el destino. Solo el coordinador puede reponer un ID omitido,
   * nunca sustituir uno incorrecto, y solamente para la misma versión completa. */
  bindReview(args:Args){
    const o=this.active();
    if(!o||o.name!=="save_clinical_review"||!id(args.patientId)||typeof args.reviewId!=="string"||
       !args.reviewId||typeof args.revision!=="string"||!args.revision||args.answer!==undefined||
       o.key!==voiceActionKey(o.name,args)||args.confirmationId!==undefined&&args.confirmationId!==o.id)return;
    return o.id;
  }
  // Una orden nueva y explícita puede seguir a una relectura. «Sí» por sí
  // solo sigue perteneciendo a la pregunta inmediatamente anterior.
  orderFor(name:string,args:Args,reply:VoiceReply){
    const order=completedOrder(reply),o=this.latest;
    if(!order||!o||o.name!==name||o.scope!==this.scope()||o.scope!==order.scope||
       order.turn!==this.turn()||order.turn<=o.turn||args.answer!==undefined||
       (args.confirmationId!==undefined&&args.confirmationId!==o.id)||
       voiceActionKey(name,args)!==o.key||declinesClinicalWrite(order.text)||/[¿?]/.test(order.text))return;
    const review=name==="save_clinical_review";
    const explicit=review&&explicitReviewSave(order.text);
    if(order.turn!==o.turn+1&&order.turn!==(o.presented??o.turn)+1)return;
    if(!explicit&&!lateVoiceAffirmation(name,order.text))return;
    if(review){
      if(!id(args.patientId)||!args.reviewId||!args.revision)return;
    }else if(args.confirmationId!==o.id)return;
    const expired=explicit&&expiredReviewQuestion(o.id,args);
    if(!expired&&!pendingVoiceConfirmation(name,o.args))return;
    return {...order,id:o.id,expired};
  }
  /** Solo la pregunta pendiente emitida en el turno recién recuperado, nunca su respuesta. */
  reviewForNextVoice(recoveredTurn:number,patientId?:number|null){
    const o=this.active();
    if(o?.name!=="save_clinical_review"||o.turn!==recoveredTurn||this.turn()!==recoveredTurn||
       o.args.patientId!==patientId||o.misses!==0||this.bindReview(o.args)!==o.id)return;
    return o.id;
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
  candidate(name:string,args:Args,turn:number,scope:number,early:boolean,unfinished=false):VoiceTicket|undefined{
    const offer=this.latest;
    if(offer?.presented!==undefined&&offer.presented>offer.turn&&turn===offer.presented+1&&
       (early||unfinished)&&offer.scope===scope&&this.bindReview(args)===offer.id&&args.confirmationId===offer.id&&name===offer.name){
      this.latest={...offer,turn:offer.presented};
      return this.latest;
    }
    if(!offer || !(early && offer.turn===turn || (early || unfinished) && offer.turn+1===turn) || offer.scope!==scope || args.confirmationId!==offer.id ||
      args.answer!==undefined || offer.key!==voiceActionKey(name,args) || !pendingVoiceConfirmation(name,args))return;
    return offer;
  }
  /** Solo para una evolución y un permiso devuelto explícitamente por Live. */
  directReviewAnswer(args:Args,reply:VoiceReply){
    const o=this.active();
    if(!o||o.name!=="save_clinical_review"||args.confirmationId!==o.id||this.bindReview(args)!==o.id||
       reply.turn!==o.turn+1||reply.scope!==o.scope||reply.stale||reply.fresh||reply.final||declinesClinicalWrite(reply.text))return false;
    const answer=reply.text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[,!.]+/g," ").replace(/\s+/g," ").trim();
    return /^(?:si|dale|confirmo|(?:si |dale )?(?:guarda|guardala|guarda la evolucion|registrala|confirma))(?: por favor| gracias)?$/.test(answer);
  }
  /** El rescate tampoco puede aprobar un permiso viejo que el modelo presente después de recibir el final. */
  matchesRecovered(name:string,args:Args,reply:VoiceReply){
    const offer=this.latest;
    if(!offer)return false;
    if(reply.turn===offer.turn+1)return this.resolve(offer,reply,name,args)==="confirmed";
    return name==="save_clinical_review"&&args.confirmationId===offer.id&&this.orderFor(name,args,reply)?.id===offer.id&&pendingVoiceConfirmation(name,args);
  }
  resolve(ticket:VoiceTicket,reply:VoiceReply,name:string,args:Args):"wait"|"confirmed"|"rejected"{
    if(this.latest!==ticket || reply.scope!==ticket.scope || reply.stale || reply.turn<ticket.turn ||
      reply.turn>ticket.turn+1 || args.confirmationId!==ticket.id || args.answer!==undefined ||
      voiceActionKey(name,args)!==ticket.key || !pendingVoiceConfirmation(name,args))return "rejected";
    if(reply.turn===ticket.turn)return "wait";
    if(declinesClinicalWrite(reply.text))return "rejected";
    if(reply.fresh || !reply.final)return "wait";
    return lateVoiceAffirmation(name,reply.text)?"confirmed":"rejected";
  }
}
