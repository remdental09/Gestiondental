import test from "node:test";
import assert from "node:assert/strict";
import {describeLiveWrite,askVoiceConfirmation} from "../lib/live-voice-confirm.ts";
import {ReviewReply} from "../lib/niza-review-acceptance.ts";
import {declaresAnswer,splitDeclaredAnswer,trustsAnswer} from "../lib/niza-declared-answer.ts";

// Niza interpreta y SpeakDent comprueba hechos (30-dic-2026). Ninguna de las formas de aceptar está en una lista.
const cases={
 remove_agenda_block:{blockId:7,removeScope:"single",day:"2099-07-07",start:"10:00",end:"11:00",repeat:"none",reason:"Prueba",boxName:"Box A"},
 create_agenda_block:{day:"2099-07-07",start:"10:00",end:"11:00",repeat:"none",reason:"Prueba",boxName:"Box A"},
 create_appointment:{fullName:"Ficha Ficticia",day:"2099-07-07",time:"10:00",minutes:30,reason:"Control"},
 move_app_appointment:{appointmentId:4,patientId:9,fullName:"Ficha Ficticia",day:"2099-07-07",time:"10:00"},
};
const rare=["Métele nomás","Ya pues, si para eso te llamé","Obvio que sí","Hágale","Eso era lo que quería","Vamos con eso","Sipo","Bacán, avanza","Me parece","Tal cual","Sí, porque ese día no viajo","Sí, no más","No hay problema","Ningún problema, dale","Sí, el martes 7 de julio"];
const answer=(tool,...texts)=>{
 const r=new ReviewReply();r.offered("x",1,describeLiveWrite(tool,cases[tool]),tool);
 texts.forEach((text,i)=>r.hear(2+i,text));r.trust("x",true);return r;
};
for(const tool of Object.keys(cases))test(tool+" · la interpretación de Niza vale y SpeakDent comprueba los hechos",()=>{
 for(const text of rare)assert.equal(answer(tool,text).problem("x"),undefined,text);
 // Un «no» claro detiene siempre.
 for(const text of ["No","No, espera","No lo hagas","Mejor no","Sí... no","No, ese no","No quiero","Detente","Para","Para nada","Nunca","Tampoco","Negativo","Ni se te ocurra","Me arrepentí","Un momento","No sé"])assert.equal(answer(tool,text).problem("x"),"review_declined",text);
 assert.equal(answer(tool,"No","Gracias").problem("x"),"review_declined");
 // Otro dato, un aplazamiento o una pregunta no son la propuesta que se leyó.
 for(const text of ["Sí, pero el viernes","Dale, el 8 de julio","Ya, a las cuatro","Sí, en el Box B","Métele, pero después","Sí, mañana","El otro","¿Qué día es?","¿Cuál?","Ya, a las 12:30","De 9 a 10","El de las once","Con el doctor Pérez","Sí, pero 60 minutos","Que sea una hora","Sí, el 7 de julio de 2100"])
  assert.equal(answer(tool,text).problem("x"),"review_reply_not_affirmative",text);
});
test("sin voz posterior, o solo con el eco de la pregunta, no hay respuesta que valga",()=>{
 for(const tool of Object.keys(cases)){
  assert.equal(answer(tool).problem("x"),"review_turn_same");
  assert.equal(answer(tool,describeLiveWrite(tool,cases[tool])).problem("x"),"review_turn_same");
  const other=answer(tool,"Métele nomás");assert.equal(other.problem("otra"),"review_order_binding");
 }
});
test("ya aceptado, una conversación no lo anula; un «no» u otro dato, sí",()=>{
 for(const [later,stands] of [["Abra la boca, por favor",true],["Gracias",true],["No, espera",false],["Mejor el viernes",false]]){
  const r=answer("create_appointment","Métele nomás");r.grant("x");r.hear(3,later);assert.equal(r.stands("x"),stands,later);
 }
});
test("lo que no se puede deshacer sigue exigiendo un «sí» claro",()=>{
 for(const tool of ["cancel_app_appointment","remove_existing_evolution","send_budget_email","register_budget_payment","document_issue","delete_reminder"]){
  assert.equal(declaresAnswer(tool),false,tool);
  const r=new ReviewReply();r.offered("x",1,"¿Confirmas esta acción?",tool);r.hear(2,"Métele nomás");r.trust("x",true);
  assert.ok(r.problem("x"),tool);
 }
 assert.equal(trustsAnswer("remove_agenda_block",{removeScope:"series"}),false);
});
test("lo que informa Niza no llega a los datos de la acción",()=>{
 assert.deepEqual(splitDeclaredAnswer({day:"2099-07-07",professionalReply:"accepts"}),{args:{day:"2099-07-07"},declared:"accepts"});
 assert.equal(splitDeclaredAnswer({professionalReply:"sí"}).declared,undefined);
 // La lista de live-voice-confirm.ts y la de este módulo deben coincidir.
 for(const tool of [...Object.keys(cases),"move_agenda_event","cancel_app_appointment","send_budget_email","save_budget_draft"])
  assert.equal(askVoiceConfirmation(tool,{},"¿Lo hago?").message.includes("professionalReply"),declaresAnswer(tool),tool);
});
test("repetir la hora o la duración ofrecidas no cambia la cita",()=>{
 for(const text of ["Sí, a las cuatro y media","Ya, el martes en la tarde","Métele, 30 minutos","Sí, a las 16:30"]){
  const r=new ReviewReply();r.offered("x",1,describeLiveWrite("create_appointment",{...cases.create_appointment,time:"16:30"}),"create_appointment");r.hear(2,text);r.trust("x",true);
  assert.equal(r.problem("x"),undefined,text);
 }
});
