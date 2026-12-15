/** Recuperación acotada. Solo se repiten lecturas expresamente permitidas. */
type Args=Record<string,unknown>;
export type RecoveryReply={status:number;body:unknown};
export type RecoveryCall=(name:string,args:Args)=>Promise<RecoveryReply>;
const reads=new Set(["find_patient","get_patient_record","list_agenda","list_app_appointments","agenda_confirmations","get_appointment_availability","search_agenda_availability","list_patient_evolutions","get_evolution","find_evolutions_by_date","get_dental_chart","list_patient_images","list_received_imaging","list_received_medical","list_patient_payments","list_budget_treatments"]);
const transient=(status:number)=>[408,500,502,503,504].includes(status);
const record=(v:unknown):Args|null=>v&&typeof v==="object"&&!Array.isArray(v)?v as Args:null;
function agendaAlternative(name:string,args:Args):Args|null {
 if(name!=="list_agenda")return null;
 if(Object.keys(args).some(k=>!["from","to","patientId","offset"].includes(k)))return null;
 const day=args.from;
 if(typeof day!=="string"||args.to!==day||!/^\d{4}-\d{2}-\d{2}$/.test(day)||(args.offset!==undefined&&args.offset!==0))return null;
 return {day,...(args.patientId!==undefined?{patientId:args.patientId}:{})};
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
 const uncertain=():RecoveryReply=>({status:200,body:reads.has(name)
  ?{error:"No se pudo completar la consulta.",recovery:"unavailable"}
  :{uncertain:true,verificationUnavailable:true,message:"La operación pudo haberse iniciado. Conserva el borrador y revisa el registro antes de repetir. No se reenvió la operación."}});
 if(!current())return stopped();
 const canRetry=reads.has(name);
 let reply:RecoveryReply|null=null;
 try{reply=await call(name,args);}catch{/* transporte interrumpido */}
 if(!current())return stopped();
 if(reply&&!transient(reply.status))return reply;
 if(!canRetry){const checked=await checkMove(name,args,call,current);return !current()?stopped():checked??uncertain();}
 await wait();
 if(!current())return stopped();
 try{reply=await call(name,args);}catch{reply=null;}
 if(!current())return stopped();
 if(reply&&!transient(reply.status))return reply;
 const alternative=agendaAlternative(name,args);
 if(alternative){
  try{
   const fallback=await call("list_app_appointments",alternative);
   if(!current())return stopped();
   const data=record(fallback.body);
   if(fallback.status>=200&&fallback.status<300&&data&&Array.isArray(data.appointments)&&!data.error)
    return {status:200,body:{...data,partial:true,recovery:"speakdent_only",note:"Solo pude consultar las citas internas de SpeakDent. Google Calendar sigue sin comprobar."}};
  }catch{/* se conserva el resultado como no disponible */}
 }
 return current()?uncertain():stopped();
}
