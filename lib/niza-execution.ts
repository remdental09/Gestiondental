import {tools,type Tool} from "./niza-operations.ts";
import {actionName} from "./niza-operation-voice.ts";
import {accountRead} from "./niza-coordination.ts";
import {readOnlyCall} from "./niza-background.ts";

type Args=Record<string,unknown>;
const probes=new Set(["intent_review","audio_route_check","unknown_tool"]);
const reads=new Set(["resolve_clinical_context","assess_reviewed_regimen","get_budget_operation_status","validate_budget_draft","preview_agenda_block","get_screen_state",
 "list_buttons","look_at_screen","find_ui_element","list_local_printers","get_current_evolution_draft","consult_reviewed_regimen"]);
const navigation=new Set(["review_patient_image","close_budget_preview","show_budget_draft","open_patient_record","open_agenda_date","open_section",
 "shift_agenda","open_received_file","show_app","show_microphone","scroll_screen","scroll_to_element","close_window","zoom_screen",
 "stop_ui_actions","voice_volume","select_engine","adjust_image","open_payment_receipt_scanner","preview_budget_pdf"]);
const drafts=new Set(["structure_document_dictation","structure_clinical_evolution","structure_patient_anamnesis",
 "amend_clinical_review","revise_current_draft","prepare_budget_email","prepare_budget_payment","prepare_appointment_whatsapp",
 "fill_field","fill_form","choose_option","select_option","type_text","intake_rut","open_budget_draft","resume_budget_draft",
 "apply_budget_protocol","edit_budget_draft"]);
// Una lectura sin efecto lateral debe figurar además en la lista de rutas
// que soportan repetir una consulta de red. La política no da permisos.
const repeatableReads=new Set(["find_patient","get_patient_record","list_agenda","list_app_appointments","agenda_confirmations","get_appointment_availability","search_agenda_availability","list_agenda_blocks","preview_agenda_block","list_patient_evolutions","get_evolution","find_evolutions_by_date","get_dental_chart","list_patient_images","list_received_imaging","list_received_medical","list_patient_payments","list_budget_treatments"]);
export function executionPolicy(name:string,args:Args){
 const mapped=actionName(name,args);
 const tool:Tool=Object.hasOwn(tools,mapped)?mapped as Tool:"unknown_tool";
 const scopedQuery=(tool==="track_patient_tasks"||tool==="coordinate_clinical_visit")&&args.action==="status"||
   tool==="clinical_preferences"&&args.action==="list"||
   tool==="read_clinical_file"&&args.ocr!==true&&(args.source==="patient"||args.source==="attachment");
 const kind=probes.has(tool)||tool.startsWith("stall_")?"observation":
   scopedQuery||accountRead(tool,args)||readOnlyCall(tool,args)||reads.has(tool)?"read":
   navigation.has(tool)?"navigation":
   drafts.has(tool)||tool==="make_budget"&&args.save!==true||tool==="fill_clinical_document"?"draft":"effect";
 const mutates=kind==="draft"||kind==="effect";
 return {tool,kind,retryRead:kind==="read"&&repeatableReads.has(name),
   reservation:!mutates?"none":tool==="save_budget_draft"?"budget":"session"};

}

const valid=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>0;
export function conflictingPatient(explicit:number|undefined,resolved:unknown){
 return explicit!==undefined&&resolved!=null&&resolved!==explicit;
}

// No se acepta como comprobante la respuesta de otra ficha. No exponer su contenido al asistente.
export function checkReceipt(output:string,expected:unknown){
 let v:Args;
 try {v=JSON.parse(output);}catch{return output;}
 if(!v||typeof v!=="object"||Array.isArray(v))return output;
 const checked=checkedReceiptData(v,expected);
 return checked===v?output:JSON.stringify(checked);
}
export function checkedReceiptData(v:Args,expected:unknown):Args{
 if(valid(expected)&&v.patientId!=null&&v.patientId!==expected)
   return {ok:false,verificationFailed:true,uncertain:true,reason:"patient_mismatch",
     message:"La respuesta pertenece a otra ficha. Comprueba el estado sin repetir la acción."};
 if(v.verified===true&&(v.cancelled===true&&v.saved!==true||v.executed===false&&v.previouslyVerified!==true||v.uncertain===true||v.verificationFailed===true||v.verificationUnavailable===true||
   v.ok===false||v.error||v.partial===true||v.success===false||v.failed===true||v.blocked===true||v.done===false||v.pending===true||v.inProgress===true))
   return {...v,verified:false,verificationFailed:true,uncertain:true,message:"Resultado contradictorio. Comprueba el estado antes de continuar."};
 return v;
}

// Comparación efímera por canal y por turno. No se registran argumentos ni se devuelve una respuesta clínica anterior.
function canonical(value:unknown):unknown {
 if(Array.isArray(value))return value.map(canonical);
 if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>[k,canonical(v)]));
 return value;
}
type EffectEntry={state:"pending"|"done"|"reported"|"uncertain";turn:number;response?:string;permission?:string};
type Reservation={finish:(output:string)=>void};
// Sobrevive sólo al relevo de transporte dentro del panel montado. No se guarda
// ningún texto ni identificador en disco. Un nuevo turno no libera una escritura
// que sigue en vuelo o cuya respuesta se perdió.
export class InterruptedEffects {
 private entries=new Map<string,{until:number}>();
 private now:()=>number;
 constructor(now:()=>number=Date.now){this.now=now;}
 start(key:string){
   const now=this.now();
   for(const [k,v] of this.entries)if(v.until<=now)this.entries.delete(k);
   if(this.entries.has(key))return;
   const ticket={until:now+120000};
   this.entries.set(key,ticket);
   return (uncertain:boolean)=>{
     if(this.entries.get(key)!==ticket)return;
     if(!uncertain)this.entries.delete(key);
     else ticket.until=this.now()+120000;
   };
 }
}
export class TurnEffects {
 private interrupted:InterruptedEffects;
 constructor(interrupted=new InterruptedEffects()){this.interrupted=interrupted;}
 private turn=-1;
 // Ambas entradas reservan en el mismo punto, después de resolver el destino.
 // Si cambió durante una espera, no consumir el permiso ni ocupar otra ficha.
 // `courtesySince`: el turno actual es solo «gracias» o «por favor»; la última orden es la de ese turno.
 // `response`: la misma acción pedida dos veces en una respuesta de Niza es una repetición, aunque entre medio se oiga otra frase.
 reserveOrder(input:{courtesySince?:number;response?:string;turn:number;name:string;args:Args;patient:unknown;explicitPatient?:number;stale:boolean}){
  const {name,args,patient,explicitPatient,stale,courtesySince}=input;
  const turn=courtesySince!==undefined&&courtesySince<=this.turn?this.turn:input.turn;
  if(conflictingPatient(explicitPatient,args.patientId)||conflictingPatient(explicitPatient,patient))
    return {blocked:true as const,reason:"patient_mismatch",executed:false as const,message:"El destino cambió. Comprueba la ficha."};
  if(stale)return {blocked:true as const,reason:"stale_turn",executed:false as const,message:"La orden o la ficha cambió antes de ejecutar. Verifica el destino."};
  return this.reserve(turn,name,args,patient,input.response);
 }
 private seen=new Map<string,EffectEntry>();
 reserve(turn:number,name:string,args:Args,patient:unknown,response?:string):Reservation|{blocked:true;reason:string;message:string;executed:false}|undefined{
  const {tool,reservation,kind}=executionPolicy(name,args);
  // El motor de presupuestos conserva su recibo exacto, incluida la revisión y el editor visible.
  if(reservation!=="session")return;
  if(turn<this.turn)return {blocked:true,reason:"stale_turn",executed:false,message:"La orden cambió. No se repitió la acción."};
  this.turn=turn;
  const input={...args};
  delete input.confirmationId;
  if(valid(patient)&&input.patientId===patient)delete input.patientId;
  const key=JSON.stringify([tool,patient??null,canonical(input)]);
  // El turno y el ID de llamada pueden cambiar durante una aclaración. Un permiso
  // consumido identifica una sola operación, aun si Live cambia argumentos opcionales.
  const permission=typeof args.confirmationId==="string"&&args.confirmationId||undefined;
  const repeated=permission?Array.from(this.seen.values()).find(e=>e.permission===permission):undefined;
  const last=this.seen.get(key);
  const prior=repeated?.state??(last&&(last.state==="pending"||last.turn===turn||
    !!response&&last.response===response)?last.state:undefined);
  if(prior)return {blocked:true,reason:"same_turn_retry",executed:false,message:prior==="done"?
   "La misma acción ya se verificó. Consulta su resultado sin repetirla.":
   "Hay una acción igual sin resultado comprobado. Verifica por lectura antes de continuar."};
  const release=kind==="effect"?this.interrupted.start(key):undefined;
  if(kind==="effect"&&!release)return {blocked:true,reason:"same_turn_retry",executed:false,
    message:"La operación sigue en curso o sin comprobante tras una interrupción. Consulta su estado antes de repetir."};
  const entry:EffectEntry={state:"pending",turn,response,permission};
  this.seen.delete(key);this.seen.set(key,entry);
  if(this.seen.size>200){
    for(const [old,value] of this.seen)if(value.state!=="pending"){this.seen.delete(old);break;}
  }
  return {finish:(output:string)=>{
   if(this.seen.get(key)!==entry||entry.state!=="pending")return;
   let v:Args|undefined;
   try{
    try{v=JSON.parse(output);}catch{entry.state="uncertain";return;}
   if(v?.executed===false&&v.blocked===true&&!v.uncertain&&!v.partial&&!v.verificationUnavailable&&
       !v.saved&&!v.sent&&!v.updated&&!v.emailed&&!v.emitted&&!v.deleted&&!v.created&&!v.applied){
     this.seen.delete(key);return;
   }
   if(!v||typeof v!=="object"||v.uncertain||v.partial||v.verificationUnavailable||v.verificationFailed||v.verified===false){
    entry.state="uncertain";return;
   }
   if((v.error||v.failed||v.blocked||v.ok===false||v.done===false||v.success===false)&&
       (v.saved===true||v.sent===true||v.emailed===true||v.emitted===true||v.updated===true||v.deleted===true)){
     entry.state="uncertain";return;
   }
   if(v.saved===true||v.sent===true||v.emitted===true||v.emailed===true||v.deleted===true||v.updated===true||
      v.verified===true||v.pressed===true||v.discarded===true||v.applied===true||Number(v.applied)>0){
    entry.state=v.verified===true?"done":"reported";return;
   }
   // Se preparó el borrador con el arancel. Solo el valor propuesto sigue pendiente.
   if(v.priceProposed===true&&v.prepared===true){entry.state="reported";return;}
   if(v.needsVoiceConfirmation||v.needsConfirmation||v.question||v.nextQuestion||v.needsChoice||v.blocked||v.cancelled||
      v.needsPriceDecision||v.executed===false||v.retryWithHigherReasoning){this.seen.delete(key);return;}
   entry.state=v.ready===true||v.done===true||v.prepared===true||v.ok===true?"reported":"uncertain";
   }finally{
     // Las negativas y los rechazos previos al envío son corregibles al instante.
     release?.(entry.state==="uncertain"&&(!v||typeof v!=="object"||!!(v.uncertain||v.verificationUnavailable||v.verificationFailed||v.partial||
       v.verified===false||v.saved===true||v.sent===true||v.emitted===true||v.emailed===true||v.updated===true||v.deleted===true)));
   }
  }};
 }
}
