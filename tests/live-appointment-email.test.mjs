import test from "node:test";
import assert from "node:assert/strict";
import {sendAppointmentEmail,newAppointmentEmailSession,appointmentMailId} from "../lib/live-appointment-email.ts";
import {appointmentCommunicationTurn,appointmentCommunicationBlocked} from "../lib/niza-appointment-message.ts";
import {takeVoiceConfirmation} from "../lib/live-voice-confirm.ts";
const args={agendaRef:"app:12",patientId:7,day:"2027-01-02",time:"10:00"};
const preview={eventId:-12,patientId:7,startAt:"2027-01-02T13:00:00.000Z",patientName:"Paciente Ficticio",email:"demo@example.invalid",day:"sábado 2 de enero",time:"10:00",from:"clinica@example.invalid",previousSentAt:null};
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
function fixture(previousSentAt=null){
 let posts=0,p={...preview,previousSentAt};
 const request=async(url,init)=>{
  if(url.includes("?eventId="))return json({preview:p});
  posts++;assert.equal(JSON.parse(init.body).expected.email,p.email);return json({delivery:"gmail_accepted"});
 };
 return {request,posts:()=>posts,change:()=>{p={...p,email:"otro@example.invalid"}}};
}
test("envíala por correo conserva la intención; reenviar requiere confirmación",async()=>{
 assert.equal(appointmentCommunicationTurn(null,"Envíala por correo"),"email");
 assert.equal(appointmentCommunicationBlocked("send_appointment_email",null,false,"",false),true);
 assert.equal(appointmentMailId("app:12"),-12);assert.equal(appointmentMailId("cal:3"),3);assert.equal(appointmentMailId("gcal:x|y"),null);
 const f=fixture("2026-12-20T10:00:00.000Z"),session=newAppointmentEmailSession();
 const first=await sendAppointmentEmail(args,false,session,()=>true,f.request);
 assert.equal(first.needsVoiceConfirmation,true);assert.equal(f.posts(),0);
 const approvedArgs={...args,confirmationId:first.confirmationId};
 const approved=takeVoiceConfirmation("send_appointment_email",approvedArgs);
 assert.equal((await sendAppointmentEmail(approvedArgs,approved,session,()=>true,f.request)).sent,true);
 assert.equal((await sendAppointmentEmail(approvedArgs,false,session,()=>true,f.request)).sent,false);
 assert.equal(f.posts(),1);
});
test("primer envío: la orden basta, sin otra pregunta, y no se repite",async()=>{
 const f=fixture(),session=newAppointmentEmailSession();
 const sent=await sendAppointmentEmail(args,false,session,()=>true,f.request);
 assert.equal(sent.sent,true);assert.equal(sent.to,preview.email);
 assert.equal((await sendAppointmentEmail(args,false,session,()=>true,f.request)).sent,false);
 assert.equal(f.posts(),1);
 assert.equal((await sendAppointmentEmail(args,false,newAppointmentEmailSession(),()=>false,f.request)).sent,false);
 assert.equal(f.posts(),1);
});
test("si cambia destinatario o ficha, no envía sin nueva revisión",async()=>{
 const f=fixture("2026-12-20T10:00:00.000Z"),session=newAppointmentEmailSession();
 await sendAppointmentEmail(args,false,session,()=>true,f.request);f.change();
 const changed=await sendAppointmentEmail(args,true,session,()=>true,f.request);
 assert.equal(changed.needsVoiceConfirmation,true);assert.equal(f.posts(),0);
 assert.equal((await sendAppointmentEmail({...args,patientId:8},false,session,()=>true,f.request)).sent,false);
 assert.equal(f.posts(),0);
});
test("envío incierto no se repite",async()=>{
 const session=newAppointmentEmailSession();let posts=0;
 const request=async(url)=>{if(url.includes("?eventId="))return json({preview});posts++;throw Error("network");};
 await sendAppointmentEmail(args,false,session,()=>true,request);
 assert.equal((await sendAppointmentEmail(args,true,session,()=>true,request)).uncertain,true);
 await sendAppointmentEmail(args,true,session,()=>true,request);assert.equal(posts,1);
});

test("otra fecha u hora de Niza se pregunta con la cita real; otra ficha no",async()=>{
 for(const change of [{time:"11:00"},{day:"2027-01-03"}]){
  const f=fixture(),session=newAppointmentEmailSession(),wrong={...args,...change};
  const asked=await sendAppointmentEmail(wrong,false,session,()=>true,f.request,false);
  assert.equal(asked.needsVoiceConfirmation,true);assert.match(asked.question,/a las 10:00/);assert.match(asked.question,/2 de enero/);
  assert.equal((await sendAppointmentEmail(wrong,false,session,()=>true,f.request)).sent,undefined);assert.equal(f.posts(),0);
  const yes={...wrong,confirmationId:asked.confirmationId};
  assert.equal((await sendAppointmentEmail(yes,takeVoiceConfirmation("send_appointment_email",yes),session,()=>true,f.request)).sent,true);
  assert.equal(f.posts(),1);
 }
 const f=fixture();
 assert.equal((await sendAppointmentEmail({...args,patientId:8},false,newAppointmentEmailSession(),()=>true,f.request)).reason,"appointment_target");
 assert.equal((await sendAppointmentEmail(args,false,newAppointmentEmailSession(),()=>false,f.request)).reason,"appointment_interrupted");
 assert.equal(f.posts(),0);
});
