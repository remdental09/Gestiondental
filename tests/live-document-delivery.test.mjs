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
test("receta por correo: una sola autorización breve, sin recitar folio ni destinatario",async()=>{
 const f=fixture(),first=await f.prepare(args);assert.equal(first.ok,false);assert.equal(first.result.requiresClinicalReason,undefined);assert.equal(first.result.clinicalAlerts,undefined);assert.equal(first.result.question,"Receta completa. ¿La envío?");assert.doesNotMatch(first.result.question,/fundamento|alerta/i);
 assert.ok(f.calls.every(u=>u.startsWith("/api/documentos/enviar")));
 const approved=await f.prepare({...args,confirmationId:first.result.confirmationId});assert.equal(approved.ok,true);assert.equal(approved.confirmedTo,"fiction@example.invalid");
 const replay=await f.prepare({...args,confirmationId:first.result.confirmationId});assert.equal(replay.ok,false);
});
for(const change of ["recipient","content"]){
 test("no reutiliza confirmación después de cambiar "+change,async()=>{const f=fixture(),first=await f.prepare(args);f[change]("other@example.invalid");const next=await f.prepare({...args,confirmationId:first.result.confirmationId});assert.equal(next.ok,false);});
}
test("folio ajeno se bloquea",async()=>{
 assert.equal((await prepareLiveDocumentDelivery(args,doc,{id:2,name:"Otro ficticio"})).ok,false);
});
test("receta emitida: el sí vale aunque Niza repita la llamada con otros detalles (una sola pregunta)",async()=>{
 const f=fixture(),emitted={...doc,status:"emitido"},prep=a=>prepareLiveDocumentDelivery(a,emitted,patient,async()=>new Response(JSON.stringify({preview:{patientName:patient.name,to:"fiction@example.invalid"}})));
 const first=await prep({kind:"receta",email:true});assert.equal(first.ok,false);assert.equal(first.result.question,"Receta completa. ¿La envío?");
 const approved=await prep({kind:"receta",email:true,emit:true,print:true,documentId:7,confirmationId:first.result.confirmationId});
 assert.equal(approved.ok,true);assert.equal(approved.confirmedTo,"fiction@example.invalid");
});

test("receta incompleta no afirma que está completa ni solicita autorización de envío",async()=>{
 const incomplete={...doc,content:JSON.stringify({medicamentos:JSON.stringify([{nombre:"Medicamento de prueba"}])})};
 const r=await prepareLiveDocumentDelivery(args,incomplete,patient,async()=>new Response(JSON.stringify({preview:{patientName:patient.name,to:"fiction@example.invalid"}})));
 assert.equal(r.ok,false);assert.equal(r.result.emailed,false);assert.equal(r.result.needsVoiceConfirmation,undefined);assert.match(r.result.message,/incompleta/);
});
test("otros documentos mantienen confirmación con folio y destinatario",async()=>{
 const r=await prepareLiveDocumentDelivery({...args,kind:"certificado"},{...doc,kind:"certificado",title:"Certificado ficticio"},patient,async()=>new Response(JSON.stringify({preview:{patientName:patient.name,to:"fiction@example.invalid"}})));
 assert.equal(r.ok,false);assert.match(r.result.question,/00007.*fiction@example.invalid/);
});
