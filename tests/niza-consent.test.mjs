import test from "node:test";
import assert from "node:assert/strict";
import {ReviewReply,sameReviewAnswer,reviewSaveStands} from "../lib/niza-review-acceptance.ts";
import {universalConsent} from "../lib/niza-consent.ts";
import {lateVoiceAffirmation,askVoiceConfirmation,revokeVoiceQuestion} from "../lib/live-voice-confirm.ts";
import {writtenProposal} from "../lib/niza-coordination.ts";

const names=["manage_clinic_operations","send_budget_email","document_email","register_budget_payment","save_clinical_review",
 "save_periodontal_exam","create_appointment","remove_agenda_block","delete_reminder","close_window"];
const yes=["Autorizo.","Sí, autorizado","Sí, autorizada","Perfecto, sí","Sí, sí","Niza, te autorizo, por favor",
 "Yo lo autorizo","Doy mi autorización","Te doy mi permiso","Tienes mi autorización","Lo apruebo","Aprobado","Sí, confirmado","Sí, adelante","De acuerdo"];
const notYes=["¿Sí?","¿Autorizo?","«Autorizo»","El paciente autorizó","Autorizó.","Confirmó","No te autorizo","No doy mi permiso",
 "No autorizo","Sí, pero no lo autorices","Autorizo si está bien","Sí, autorizado por otro valor","Autorizo por 650 mil",
 "Confirmado si","Sí, si el paciente aprueba","Sí, si tú crees que es correcto","Sí, dale más tarde","Muéstramelo en pantalla, por favor","Sí, muéstramelo","Sí, autorizado, pero a otro correo"];
const question="¿Autorizas crear exactamente esa prestación por 745 mil pesos?";
function reply(name,...texts){
 const r=new ReviewReply();
 r.offered("id",3,question,name);
 for(const text of texts)r.hear(4,text);
 r.trust("id",true);
 return r;
}
test("2e84f8cd · una respuesta completa en voz, texto y respaldo, sin conceder permisos por sí sola",()=>{
 for(const name of names)for(const text of yes){
  const label=name+" · "+text;
  assert.equal(universalConsent(text),"accept",label);
  assert.ok(lateVoiceAffirmation(name,text),label);
  assert.ok(ReviewReply.confirmsProposal(name,text,question),label);
  const r=reply(name,text);
  assert.ok(r.agreed("id"),label);
  assert.ok(!r.agreed("otra"),label);
  r.offered("nueva",4,question,name);
  assert.ok(!r.agreed("nueva"),label);
 }
 const mail=reply("send_budget_email");
 for(const full of ["Autorizo","Sí, autorizado","Te doy mi autorización"])for(let i=1;i<full.length;i++){
  const part=full.slice(0,i);
  assert.ok(sameReviewAnswer(part,full,"manage_clinic_operations",question),part);
  assert.ok(mail.completesDelivery("id",part,full),part);
 }
});
test("una condición, cita, vista o retractación invalida incluso un sí provisional y la interpretación del modelo",()=>{
 for(const name of names)for(const text of notYes){
  const label=name+" · "+text;
  assert.ok(!lateVoiceAffirmation(name,text),label);
  assert.ok(!ReviewReply.confirmsProposal(name,text,question),label);
  assert.ok(reply(name,text).problem("id"),label);
  assert.ok(reply(name,"Sí",text).problem("id"),label);
  assert.ok(!sameReviewAnswer("¿Sí?","Sí",name,question),label);
 }
 const mail=reply("send_budget_email","Sí");
 assert.ok(!mail.completesDelivery("id","¿Sí?","Sí"));
 mail.grant("id");mail.hear(4,"No lo autorizo");
 assert.ok(!mail.stands("id"));
 assert.ok(!reviewSaveStands({turn:2,text:"Sí",withdrawals:0},{turn:2,text:"Niza, no lo autorizo",withdrawals:0}));
});
test("chat · la interpretación declarada tampoco acepta una frase equívoca y solo vale para el turno siguiente",()=>{
 const name="create_appointment",args={patientId:1},id=askVoiceConfirmation(name,args,question).confirmationId;
 const offer={name,id,args,turn:5,scope:3,patient:1,question};
 const answer=(text,turn=6)=>writtenProposal(offer,id,{turn,scope:3,patient:1,text},true);
 try{
  assert.equal(answer("Autorizo"),offer);
  assert.equal(answer("Autorizo",7),undefined);
  for(const text of notYes)assert.equal(answer(text),undefined,text);
 }finally{revokeVoiceQuestion(id);}
});
