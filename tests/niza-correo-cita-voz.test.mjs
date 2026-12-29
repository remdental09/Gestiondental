import test from "node:test";
import assert from "node:assert/strict";
import {mobileMailDecision,newAppointmentEmailSession,sendAppointmentEmail} from "../lib/live-appointment-email.ts";
import {ReviewReply,insistsOnSend} from "../lib/niza-review-acceptance.ts";
// Frases, cita y correo de laboratorio. El recorrido 25c61228 no guarda palabras.
const question="¿Envío la cita de Prueba Ficticia a prueba arroba example punto invalid para el 2031-01-06 a las 10:00?";
const day="2031-01-06",args={agendaRef:"app:13",day,time:"10:00",patientId:42};
const reply=(...said)=>{const r=new ReviewReply();r.offered("x",1,question,"send_appointment_email");said.forEach((text,i)=>r.hear(2+i,text));return r;};
const decide=text=>mobileMailDecision(newAppointmentEmailSession(),args,text,1000,4000);
test("con la cita identificada, pedir el envío sin nombrar el correo lleva a preguntar",()=>{
 for(const text of ["Envíalo","Envíaselo","Sí, mándaselo por favor","Mándale la confirmación","Te dije que lo envíes","No, envíala","No me preguntes más, envíalo"])
  assert.equal(decide(text),"ask",text);
});
test("negar, aplazar o cambiar de canal no abre el envío",()=>{
 for(const text of ["No","No lo envíes","No quiero que se lo mandes","Envíalo, no, espera","Mejor no","Envíalo por WhatsApp","No, envía la receta"])
  assert.equal(decide(text),"denied",text);
 assert.equal(mobileMailDecision(newAppointmentEmailSession(),args,"",1000,4000),"missing");
});
test("una respuesta que niega y a la vez pide enviar no envía ni se toma como negativa",()=>{
 for(const text of ["No, envíala","Sí, pero envíalo ahora","Envíalo, no lo has enviado"]){
  assert(insistsOnSend(text),text);
  assert.equal(reply(text).problem("x"),"review_reply_not_affirmative",text);
  assert.equal(reply(text,"Sí, envíala").agreed("x"),true,text);
 }
 for(const text of ["No","No la envíes","Sí, no, espera","Envíala, no","Envíala, mejor no","Envíala, todavía no"]){
  assert(!insistsOnSend(text),text);
  assert.equal(reply(text).problem("x"),"review_declined",text);
 }
});
test("otro canal, documento, destino o momento no confirma la pregunta",()=>{
 for(const text of ["Envíalo por WhatsApp","Sí, envía la receta","Envíalo mañana","Sí, envíalo a otro correo","Sí, a pedro arroba correo"])
  assert.equal(reply(text).agreed("x"),false,text);
 for(const text of ["Sí","Envíaselo","Te dije que lo envíes","Quiero que se lo mandes"])
  assert.equal(reply(text).agreed("x"),true,text);
});
test("un «no» que llega durante la comprobación detiene el envío",async()=>{
 let posts=0;
 const preview={eventId:-13,patientId:42,startAt:day+"T13:00:00Z",email:"prueba@example.invalid",from:"clinica@example.invalid",patientName:"Prueba Ficticia",day,time:"10:00",previousSentAt:null};
 const request=async(_url,opts)=>{if(opts.method==="POST")posts++;return Response.json({preview});};
 const result=await sendAppointmentEmail(args,true,newAppointmentEmailSession(),async()=>{await new Promise(r=>setTimeout(r,5));return false;},request);
 assert.equal(result.sent,false);assert.equal(posts,0);
});
test("después de aceptar, cambiar el momento, el canal o el destino retira el envío; una cortesía no",()=>{
 const after=(first,late)=>{const r=reply(first);r.grant("x");assert(r.stands("x"));r.hear(3,late);return r.stands("x");};
 for(const text of ["Envíalo mañana","Envíalo por WhatsApp","Por WhatsApp","Mañana","Después","Mándaselo a otro correo","Envía la receta","No","No, envíala"])
  assert.equal(after("Sí",text),false,text);
 for(const text of ["Gracias","Gracias, muy amable","Envíalo","Mañana viene el técnico","Abre la boca, por favor"])
  assert.equal(after("Sí",text),true,text);
});
