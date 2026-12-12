import test from "node:test";
import assert from "node:assert/strict";
import {prepareLiveDocumentDelivery} from "../lib/live-document-delivery.ts";
const doc={id:7,patientId:1,kind:"receta",status:"borrador",title:"Receta ficticia",content:'{"prescripcion":"Prueba ficticia"}',createdAt:"2026-12-12"};
const patient={id:1,name:"Paciente ficticio"};
const args={kind:"receta",documentId:7,emit:true,email:true};
function fixture(){
 let recipient="fiction@example.invalid",fingerprint="a".repeat(64),major=false,content=doc.content;
 const request=async(url,init)=>new Response(JSON.stringify(url.startsWith("/api/documentos/enviar")?{preview:{patientName:patient.name,to:recipient}}:{documentId:7,patientId:1,content,fingerprint,review:{issues:[{kind:"coverage",message:"Límite ficticio"},...(major?[{kind:"major",message:"Alerta ficticia"}]:[])]}}));
 return {prepare:(a)=>prepareLiveDocumentDelivery(a,doc,patient,request),recipient:v=>recipient=v,change:()=>fingerprint="b".repeat(64),major:()=>{major=true;fingerprint="c".repeat(64);},content:()=>content="otro"};
}
test("receta dictada: una autorización, sin fundamento de cobertura ni paso de pantalla",async()=>{
 const f=fixture(),first=await f.prepare(args);assert.equal(first.ok,false);assert.equal(first.result.requiresClinicalReason,false);assert.match(first.result.question,/00007.*fiction@example.invalid/);
 const approved=await f.prepare({...args,confirmationId:first.result.confirmationId});assert.equal(approved.ok,true);assert.equal(approved.rxReview.reason,"");assert.equal(approved.rxReview.channel,"voice");assert.equal(approved.confirmedTo,"fiction@example.invalid");
 const replay=await f.prepare({...args,confirmationId:first.result.confirmationId});assert.equal(replay.ok,false);
});
for(const change of ["recipient","change","content"]){
 test("no reutiliza confirmación después de cambiar "+change,async()=>{const f=fixture(),first=await f.prepare(args);f[change]("other@example.invalid");const next=await f.prepare({...args,confirmationId:first.result.confirmationId});assert.equal(next.ok,false);});
}
test("alerta importante exige fundamento dictado y consume autorización incompleta",async()=>{
 const f=fixture();f.major();const first=await f.prepare(args);assert.equal(first.result.requiresClinicalReason,true);assert.deepEqual(first.result.clinicalAlerts,["Alerta ficticia"]);
 const without=await f.prepare({...args,confirmationId:first.result.confirmationId});assert.equal(without.ok,false);
 const old=await f.prepare({...args,confirmationId:first.result.confirmationId,answer:"Fundamento ficticio"});assert.equal(old.ok,false);
 const approved=await f.prepare({...args,confirmationId:old.result.confirmationId,answer:"Fundamento ficticio"});assert.equal(approved.ok,true);assert.equal(approved.rxReview.reason,"Fundamento ficticio");
});
test("folio ajeno y borrador cambiado se bloquean",async()=>{
 const f=fixture();assert.equal((await prepareLiveDocumentDelivery(args,doc,{id:2,name:"Otro ficticio"})).ok,false);
 f.content();assert.equal((await f.prepare(args)).ok,false);
});
