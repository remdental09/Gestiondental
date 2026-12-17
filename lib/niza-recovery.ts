/** Recuperación acotada. Solo se repiten lecturas expresamente permitidas. */
type Args=Record<string,unknown>;
export type RecoveryReply={status:number;body:unknown};
export type RecoveryCall=(name:string,args:Args)=>Promise<RecoveryReply>;
const reads=new Set(["find_patient","get_patient_record","list_agenda","list_app_appointments","agenda_confirmations","get_appointment_availability","search_agenda_availability","list_agenda_blocks","preview_agenda_block","list_patient_evolutions","get_evolution","find_evolutions_by_date","get_dental_chart","list_patient_images","list_received_imaging","list_received_medical","list_patient_payments","list_budget_treatments"]);
const transient=(status:number)=>[408,500,502,503,504].includes(status);
/** Causa probable, en palabras que Niza puede decir. null = se cortó la conexión antes de recibir respuesta. */
export function causeOf(status:number|null):{cause:string;causeText:string}{
 if(status===null)return {cause:"sin_conexion",causeText:"se cortó la conexión antes de recibir respuesta"};
 if(status===408||status===504)return {cause:"tiempo_agotado",causeText:"el servicio tardó demasiado en responder"};
 if(status===500)return {cause:"error_del_servidor",causeText:"el servidor tuvo un error"};
 if(status===502||status===503)return {cause:"servicio_no_disponible",causeText:"el servicio no estaba disponible"};
 if(status===401)return {cause:"sesion_vencida",causeText:"la sesión venció"};
 if(status===403)return {cause:"sin_permiso",causeText:"esta cuenta no tiene permiso para eso"};
 if(status===404)return {cause:"no_encontrado",causeText:"no se encontró lo pedido"};
 if(status===409)return {cause:"conflicto",causeText:"cambió la ficha o la sesión"};
 if(status===400||status===422)return {cause:"datos_invalidos",causeText:"faltan o no valen algunos datos"};
 return {cause:"desconocida",causeText:"no se pudo determinar la causa"};
}
const record=(v:unknown):Args|null=>v&&typeof v==="object"&&!Array.isArray(v)?v as Args:null;
const MAX_ALTERNATIVE_DAYS=7;
const nextDay=(day:string)=>new Date(Date.parse(day+"T12:00:00Z")+86400000).toISOString().slice(0,10);
/** Días a leer por la vía interna: solo rangos de hasta 7 días sin filtros que la vía interna no entiende. */
function agendaAlternative(name:string,args:Args):{days:string[];patientId?:unknown}|null {
 if(name!=="list_agenda")return null;
 if(Object.keys(args).some(k=>!["from","to","patientId","offset"].includes(k)))return null;
 const from=args.from,to=args.to;
 if(typeof from!=="string"||typeof to!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||to<from||(args.offset!==undefined&&args.offset!==0))return null;
 const days:string[]=[];
 for(let day=from;day<=to;day=nextDay(day)){days.push(day);if(days.length>MAX_ALTERNATIVE_DAYS)return null;}
 return {days,...(args.patientId!==undefined?{patientId:args.patientId}:{})};
}
/** Una cita nueva se comprueba contra lo que ya había antes de intentarla, para no tomar una cita anterior por la nueva. */
type Slot={patientId:number;day:string;time:string;minutes?:number};
function slotOf(name:string,args:Args):Slot|null{
 if(name!=="create_appointment")return null;
 if(!Number.isSafeInteger(args.patientId)||Number(args.patientId)<1||typeof args.day!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(args.day)||typeof args.time!=="string")return null;
 return {patientId:Number(args.patientId),day:args.day,time:args.time,...(Number.isSafeInteger(args.minutes)?{minutes:Number(args.minutes)}:{})};
}
async function countSlot(slot:Slot,call:RecoveryCall,current:()=>boolean):Promise<number|null>{
 try{
  const reply=await call("list_app_appointments",{day:slot.day,patientId:slot.patientId});
  if(!current()||reply.status!==200)return null;
  const rows=record(reply.body)?.appointments;
  if(!Array.isArray(rows))return null;
  return rows.map(record).filter(r=>r&&r.patientId===slot.patientId&&r.day===slot.day&&r.time===slot.time&&
   (slot.minutes===undefined||r.minutes===slot.minutes)&&!["cancelada","reagendada"].includes(String(r.status))).length;
 }catch{return null;}
}
// Una cita movida tiene ID previo y destino explícito. Solo comprueba el estado actual.
async function checkMove(name:string,args:Args,call:RecoveryCall,current:()=>boolean):Promise<RecoveryReply|null>{
 if(name!=="move_app_appointment"||!Number.isSafeInteger(args.appointmentId)||Number(args.appointmentId)<1||
    !Number.isSafeInteger(args.patientId)||Number(args.patientId)<1||typeof args.day!=="string"||
    !/^\d{4}-\d{2}-\d{2}$/.test(args.day)||typeof args.time!=="string"||!current())return null;
 try{
  const reply=await call("list_app_appointments",{day:args.day,patientId:args.patientId});
  if(!current()||reply.status!==200)return null;
  const rows=record(reply.body)?.appointments;
  if(!Array.isArray(rows))return null;
  const match=rows.map(record).find(r=>r&&r.appointmentId===args.appointmentId&&r.patientId===args.patientId&&
   r.day===args.day&&r.time===args.time&&(args.minutes===undefined||r.minutes===args.minutes)&&
   !["cancelada","reagendada"].includes(String(r.status)));
  if(!match)return null;
  return {status:200,body:{verified:true,targetStateVerified:true,recovered:true,patientId:args.patientId,appointmentId:args.appointmentId,
   message:"La cita ya figura en el destino solicitado. No repetí el movimiento."}};
 }catch{return null;}
}
export async function recoverAction(name:string,args:Args,call:RecoveryCall,current:()=>boolean,wait:()=>Promise<void>=()=>new Promise(r=>setTimeout(r,250))):Promise<RecoveryReply>{
 const stopped=():RecoveryReply=>({status:409,body:{blocked:true,message:"Cambió la ficha o la sesión. No se reintentó la operación."}});
 let lastStatus:number|null=null;
 const uncertain=():RecoveryReply=>{
  const why=causeOf(lastStatus);
  return {status:200,body:reads.has(name)
   ?{error:"No se pudo completar la consulta.",recovery:"unavailable",...why,message:"No pude completar la consulta: "+why.causeText+". No des cifras ni digas que no hay resultados; dile qué falló y ofrece intentar de nuevo."}
   :{uncertain:true,verificationUnavailable:true,...why,message:"La operación pudo haberse iniciado ("+why.causeText+"). Conserva el borrador y revisa el registro antes de repetir. No se reenvió la operación."}};
 };
 if(!current())return stopped();
 const canRetry=reads.has(name);
 // Antes de una cita nueva se cuenta lo que ya había en ese día y hora, para poder comprobarla si se pierde la respuesta.
 const slot=slotOf(name,args);
 const before=slot?await countSlot(slot,call,current):null;
 if(!current())return stopped();
 let reply:RecoveryReply|null=null;
 try{reply=await call(name,args);}catch{lastStatus=null;}
 if(!current())return stopped();
 if(reply&&!transient(reply.status)){
  const body=record(reply.body);
  return body&&reply.status>=400&&body.cause===undefined?{status:reply.status,body:{...body,...causeOf(reply.status)}}:reply;
 }
 if(reply)lastStatus=reply.status;
 if(!canRetry){
  const moved=await checkMove(name,args,call,current);
  if(moved||!current())return !current()?stopped():moved!;
  if(slot&&before!==null){
   const after=await countSlot(slot,call,current);
   if(!current())return stopped();
   if(after!==null&&after>before)return {status:200,body:{verified:true,targetStateVerified:true,recovered:true,patientId:slot.patientId,day:slot.day,time:slot.time,
    message:"La cita ya figura en la agenda. No la creé otra vez."}};
  }
  return uncertain();
 }
 await wait();
 if(!current())return stopped();
 try{reply=await call(name,args);}catch{reply=null;lastStatus=null;}
 if(!current())return stopped();
 if(reply&&!transient(reply.status))return reply;
 if(reply)lastStatus=reply.status;
 const alternative=agendaAlternative(name,args);
 if(alternative){
  try{
   const merged:unknown[]=[];let first:Args|null=null;
   for(const day of alternative.days){
    const fallback=await call("list_app_appointments",{day,...(alternative.patientId!==undefined?{patientId:alternative.patientId}:{})});
    if(!current())return stopped();
    const data=record(fallback.body);
    if(!(fallback.status>=200&&fallback.status<300&&data&&Array.isArray(data.appointments)&&!data.error))throw new Error("vía interna");
    first??=data;merged.push(...data.appointments);
   }
   if(first)return {status:200,body:{...first,...(alternative.days.length>1?{appointments:merged,days:alternative.days}:{}),partial:true,recovery:"speakdent_only",
    note:"Solo pude consultar las citas internas de SpeakDent. Google Calendar sigue sin comprobar."}};
  }catch{/* se conserva el resultado como no disponible */}
 }
 return current()?uncertain():stopped();
}
