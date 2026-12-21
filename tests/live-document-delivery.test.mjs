import test from "node:test";
import assert from "node:assert/strict";
import {prepareLiveDocumentDelivery} from "../lib/live-document-delivery.ts";
const doc={id:7,patientId:1,kind:"receta",status:"borrador",title:"Receta ficticia",content:'{"prescripcion":"Prueba ficticia"}',createdAt:"2026-12-12"};
const patient={id:1,name:"Paciente ficticio"};
const args={kind:"receta",documentId:7,emit:true,email:true};
function fixture(){
 let recipient="fiction@example.invalid",current=doc;
 const calls=[];
 const request=async(url)=>{calls.push(url);return new Response(JSON.stringify({preview:{patientName:patient.name,to:recipient}}));};
 return {prepare:(a)=>prepareLiveDocumentDelivery(a,current,patient,request),calls,recipient:v=>recipient=v,content:()=>current={...doc,content:'{"prescripcion":"Otra"}'}};
}
test("receta dictada: emitir o imprimir va directo, sin cribado farmacológico ni fundamento",async()=>{
 const f=fixture();
 for(const a of [{kind:"receta",documentId:7,emit:true},{kind:"receta",documentId:7,emit:true,print:true}]){
  const out=await f.prepare(a);assert.equal(out.ok,true);assert.equal(out.rxReview,undefined);
 }
 assert.equal(f.calls.length,0);
});
test("receta completa por correo: la orden explícita autoriza en una sola llamada",async()=>{
 const f=fixture(),out=await f.prepare(args);
 assert.equal(out.ok,true);assert.equal(out.confirmedTo,"fiction@example.invalid");
 assert.equal(out.result,undefined);assert.equal(f.calls.length,1);
});
test("la receta ya emitida también va directa",async()=>{
 const out=await prepareLiveDocumentDelivery(args,{...doc,status:"emitido"},patient,async()=>new Response(JSON.stringify({preview:{patientName:patient.name,to:"fiction@example.invalid"}})));
 assert.equal(out.ok,true);assert.equal(out.confirmedTo,"fiction@example.invalid");
});
test("folio ajeno se bloquea",async()=>{
 assert.equal((await prepareLiveDocumentDelivery(args,doc,{id:2,name:"Otro ficticio"})).ok,false);
});
test("sin correo válido no se autoriza envío directo",async()=>{
 const out=await prepareLiveDocumentDelivery(args,doc,patient,async()=>new Response(JSON.stringify({preview:{patientName:patient.name,to:""}})));
 assert.equal(out.ok,false);assert.equal(out.result.emailed,false);
});
for(const change of ["recipient","content"]){
 test("otros documentos invalidan autorización si cambia "+change,async()=>{
  let current={...doc,kind:"certificado"},recipient="fiction@example.invalid";
  const prepare=a=>prepareLiveDocumentDelivery(a,current,patient,async()=>new Response(JSON.stringify({preview:{patientName:patient.name,to:recipient}})));
  const a={...args,kind:"certificado"};const first=await prepare(a);assert.equal(first.ok,false);
  if(change==="recipient")recipient="other@example.invalid";else current={...current,content:'{"motivo":"Otro"}'};
  const next=await prepare({...a,confirmationId:first.result.confirmationId});assert.equal(next.ok,false);
  const approved=await prepare({...a,confirmationId:next.result.confirmationId});assert.equal(approved.ok,true);
  const replay=await prepare({...a,confirmationId:next.result.confirmationId});assert.equal(replay.ok,false);
 });
}
test("receta incompleta no afirma que está completa ni solicita autorización de envío",async()=>{
 const incomplete={...doc,content:JSON.stringify({medicamentos:JSON.stringify([{nombre:"Medicamento de prueba"}])})};
 const r=await prepareLiveDocumentDelivery(args,incomplete,patient,async()=>new Response(JSON.stringify({preview:{patientName:patient.name,to:"fiction@example.invalid"}})));
 assert.equal(r.ok,false);assert.equal(r.result.emailed,false);assert.equal(r.result.needsVoiceConfirmation,undefined);assert.match(r.result.message,/incompleta/);
});
test("otros documentos mantienen la confirmación ligada al documento y al destinatario sin repetir el folio",async()=>{
 const r=await prepareLiveDocumentDelivery({...args,kind:"certificado"},{...doc,kind:"certificado",title:"Certificado ficticio"},patient,async()=>new Response(JSON.stringify({preview:{patientName:patient.name,to:"fiction@example.invalid"}})));
 assert.equal(r.ok,false);assert.match(r.result.question,/Certificado ficticio.*fiction@example.invalid/);
 assert.doesNotMatch(r.result.question,/00007/);assert.doesNotMatch(r.result.message,/00007/);assert.equal(r.result.documentId,7);
});
