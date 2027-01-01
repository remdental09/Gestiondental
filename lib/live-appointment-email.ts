import {normalizeHangUp} from "./live-hangup.ts";
import {parseAgendaRef} from "./agenda-ref.ts";
import {askVoiceConfirmation,lateVoiceAffirmation,pendingVoiceConfirmation,revokeVoiceQuestion,type VoiceQuestion,VOICE_CONFIRM_TTL_MS} from "./live-voice-confirm.ts";
import {readEmailAloud} from "./spoken-email.ts";
import {insistsOnSend} from "./niza-review-acceptance.ts";
export const APPOINTMENT_EMAIL="send_appointment_email";
export const appointmentEmailFunction={
 type:"function" as const,name:APPOINTMENT_EMAIL,strict:false,
 description:"Envía por correo la confirmación de una cita solo por orden expresa. Conserva agendaRef, patientId, day y time exactos de list_agenda o de la cita recién creada. Consulta el destinatario en la ficha. La orden expresa basta: envía de inmediato al correo de la ficha. Solo si ya se había enviado pregunta antes de reenviar; tras el sí repite con confirmationId. No cambia la asistencia. No abras ventanas ni uses clics.",
 parameters:{type:"object",properties:{agendaRef:{type:"string"},patientId:{type:"integer",minimum:1},day:{type:"string"},time:{type:"string"}},required:["agendaRef","patientId","day","time"],additionalProperties:false}
};
type Preview={eventId:number;patientId:number;startAt:string;patientName:string;email:string;day:string;time:string;from:string;previousSentAt:string|null};
type PendingMail={key:string;id:string;askedAt:number;offer?:VoiceQuestion};
export type AppointmentEmailSession={pending?:PendingMail;reviews:Map<string,{preview:Preview;expires:number}>;sent:Set<string>};
export const newAppointmentEmailSession=():AppointmentEmailSession=>({reviews:new Map(),sent:new Set()});
export function appointmentMailId(ref:unknown):number|null{
 const parsed=parseAgendaRef(ref);
 return !parsed||parsed.kind==="gcal"?null:parsed.kind==="app"?-parsed.id:parsed.id;
}
const mailKey=(args:Record<string,unknown>)=>JSON.stringify([appointmentMailId(args.agendaRef),args.patientId,args.day,args.time]);

/** Un fragmento ambiguo permite preguntar, nunca enviar. El sí debe ser nuevo y de la misma cita.
 * «ask» (29-dic-2026): Niza identificó la cita y la frase no niega el envío, aunque no nombre el correo («envíaselo»).
 * El servidor comprueba el destino y se pregunta; antes se bloqueaba. */
export function mobileMailDecision(session:AppointmentEmailSession,args:Record<string,unknown>,words:string,lastInput:number,now:number,final=false,replyMs=60000){
 const clean=normalizeHangUp(words);
 const pending=session.pending;
 if(!clean||!lastInput||(!final&&now-lastInput<1200)||now-lastInput>30000)return "missing";
 const answers=!!pending&&now-pending.askedAt<=replyMs&&pending.key===mailKey(args)&&(!args.confirmationId||args.confirmationId===pending.id);
 // Una autocorrección puede iniciar una pregunta, jamás autorizar un envío.
 if(/^(?:no (?:pues|po|pu)|ya|claro)\b/.test(clean)&&/\b(?:avisarle|avisale|notificarle|notificale) al paciente\b/.test(clean)&&
    /\bcorreo\b/.test(clean)&&/\bcita\b/.test(clean)&&
    !/\b(?:no|nunca|sin|espera|detente|cancela|olvida|whatsapp|wasap|guasap|presupuesto|receta|certificado|despues|todavia|mejor)\b/.test(clean.replace(/^no (?:pues|po|pu)\b/,"")))return "clarify";
 if(/\b(?:no|nunca|espera|detente|cancela|olvida|whatsapp|wasap|guasap|presupuesto|receta|certificado|despues)\b/.test(clean)&&
    (!insistsOnSend(words)||/\b(?:whatsapp|wasap|guasap|presupuesto|receta|certificado)\b/.test(clean))){
   if(pending)revokeVoiceQuestion(pending.id);
   session.pending=undefined;
   return "denied";
 }
 if(answers&&lastInput>pending!.askedAt&&
   /^(?:(?:niza|ya|ok) )?(?:si|confirmo|autorizo|dale|si confirmo|si envial[oa]|si por favor|si mandal[oa])$/.test(clean)||
    answers&&lastInput>pending!.askedAt&&lateVoiceAffirmation(APPOINTMENT_EMAIL,words))return "confirm";
 if(/\b(?:correo|mail|email|e mail)\b/.test(clean)&&/\b(?:envi\w*|mand\w*|reenvi\w*|confirmacion|recordatorio|remit\w*|avisa\w*|notifica\w*)\b/.test(clean))return "review";
 return "ask";
}

export async function sendAppointmentEmail(args:Record<string,unknown>,approved:boolean,session:AppointmentEmailSession,active:()=>boolean|Promise<boolean>,request:typeof fetch=fetch,reviewOnly=false){
 const eventId=appointmentMailId(args.agendaRef),patientId=args.patientId;
 if(eventId===null||typeof patientId!=="number"||!Number.isSafeInteger(patientId)||patientId<1||typeof args.day!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(args.day)||typeof args.time!=="string"||!/^\d{2}:\d{2}$/.test(args.time))
  return {sent:false,message:"Identifica la cita exacta con ficha, fecha, hora y referencia de la agenda de SpeakDent."};
 const key=mailKey(args);
 if(session.sent.has(key))return {sent:false,uncertain:true,message:"Ya se solicitó este envío. Revisa el registro antes de repetir."};
 try{
  const response=await request("/api/appointment-mail?eventId="+eventId,{cache:"no-store",credentials:"same-origin"});
  const data=await response.json() as {preview?:Preview;error?:string};
  const p=data.preview;
  if(!response.ok||!p)return {sent:false,message:data.error||"No se pudo preparar el correo."};
  if(p.eventId!==eventId||p.patientId!==patientId||!p.startAt||!p.email||!p.from)return {sent:false,reason:p.email?"appointment_target":"appointment_address",message:"La cita no corresponde a la ficha indicada o falta su correo."};
  const day=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Santiago",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(p.startAt));
  const part=(type:string)=>day.find(x=>x.type===type)?.value;
  const time=new Intl.DateTimeFormat("en-GB",{timeZone:"America/Santiago",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(p.startAt));
  // La referencia y la ficha identifican la cita. Si Niza trae otra fecha u hora, se pregunta con la real; antes fallaba sin decirlo.
  const moved=[part("year"),part("month"),part("day")].join("-")!==args.day||time!==args.time;
  if(!await active())return {sent:false,reason:"appointment_interrupted",message:"Cambió la sesión. No se envió nada."};
  const review=session.reviews.get(key);
  // Primer envío: la orden expresa del turno ya lo autoriza (appointmentCommunicationBlocked la exige). Reenviar sí pregunta.
  if(reviewOnly||(moved||p.previousSentAt||review)&&(!approved||!review||review.expires<Date.now()||JSON.stringify(review.preview)!==JSON.stringify(p))){
   // La misma revisión conserva la pregunta y su plazo original. Jamás equivale a un sí.
   const prior=session.pending;
   if(prior?.offer&&prior.key===key&&Date.now()-prior.askedAt<=60000&&review&&review.expires>Date.now()&&
      JSON.stringify(review.preview)===JSON.stringify(p)&&pendingVoiceConfirmation(APPOINTMENT_EMAIL,{...args,confirmationId:prior.id}))
     return {...prior.offer,alreadyAsked:true,message:"La misma pregunta sigue pendiente. No la repitas ni envíes hasta recibir una respuesta nueva."};
   if(prior)revokeVoiceQuestion(prior.id);
   session.reviews.set(key,{preview:p,expires:Date.now()+VOICE_CONFIRM_TTL_MS});
   const question=askVoiceConfirmation(APPOINTMENT_EMAIL,args,`¿${p.previousSentAt?"Reenvío":"Envío"} la cita de ${p.patientName} a ${readEmailAloud(p.email)} para el ${p.day} a las ${p.time}?`);
   session.pending={key,id:question.confirmationId,askedAt:Date.now(),offer:question};
   return question;
  }
  session.pending=undefined;
  session.reviews.delete(key);
  if(session.sent.has(key))return {sent:false,uncertain:true,message:"Ya se solicitó este envío. Revisa el registro."};
  session.sent.add(key);
  try{
   const res=await request("/api/appointment-mail",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({eventId,expected:{patientId:p.patientId,startAt:p.startAt,email:p.email,from:p.from,previousSentAt:p.previousSentAt},...(p.previousSentAt?{resend:true,previousSentAt:p.previousSentAt}:{})})});
   const result=await res.json() as {delivery?:string;error?:string};
   if(res.ok&&result.delivery==="gmail_accepted")return {sent:true,verified:true,to:p.email,message:"Gmail aceptó el correo de cita y SpeakDent registró el envío. Di a qué correo fue."};
   return {sent:false,uncertain:true,message:result.error||"No se pudo verificar el envío. Revisa el registro antes de repetir."};
  }catch{return {sent:false,uncertain:true,message:"Resultado incierto. Revisa el registro antes de repetir el envío."};}
 }catch{return {sent:false,message:"No se pudo verificar la cita. No se envió el correo."};}
}
