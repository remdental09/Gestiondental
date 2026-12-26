import test from "node:test";
import assert from "node:assert/strict";
import {tools} from "../lib/niza-operations.ts";
import {executionPolicy, TurnEffects, checkedReceiptData} from "../lib/niza-execution.ts";
import {voiceWithdrawal} from "../lib/live-voice-confirm.ts";
import {coordinationScope, settledContext, explicitPdfView} from "../lib/niza-coordination.ts";
import {isBudgetDisplayRequest} from "../lib/niza-budget-presentation.ts";

function veto(name,text,args={}){
 const {tool,kind}=executionPolicy(name,args);
 return voiceWithdrawal(tool,kind,text);
}
test("catálogo de Niza: cada ruta conserva lecturas, identidad y reserva por turno",()=>{
 const names=Object.keys(tools);
 assert.ok(names.length>=162);
 for(const name of names){
   const args={patientId:17}, policy=executionPolicy(name,args);
   assert.equal(policy.tool,name,name);
   assert.equal(veto(name,"Continúa",args),false,name);
   if(policy.kind==="read"||policy.kind==="observation")assert.equal(veto(name,"No lo registres",args),false,name);
   const effects=new TurnEffects(), call={turn:4,name,args,explicitPatient:17,patient:17,stale:false};
   assert.equal(effects.reserveOrder({...call,patient:22})?.reason,"patient_mismatch",name);
   assert.equal(effects.reserveOrder({...call,stale:true})?.reason,"stale_turn",name);
   if(!["effect","draft"].includes(policy.kind)||name==="save_budget_draft")continue;
   const receipt=effects.reserveOrder(call);
   assert.equal(typeof receipt?.finish,"function",name);
   assert.equal(effects.reserveOrder(call)?.reason,"same_turn_retry",name);
   receipt.finish('{"uncertain":true}');
   assert.equal(effects.reserveOrder({...call,args:{...args,confirmationId:"other"}})?.reason,"same_turn_retry",name);
 }
 assert.equal(checkedReceiptData({saved:true,patientId:22},17).ok,false);
});
test("negativas y datos negativos con una o dos acciones",()=>{
 for(const [name,text] of [
  ["create_appointment","No agendes la cita"],["create_appointment","No quiero agendarla"],
  ["create_reminder","No crees el recordatorio"],["create_reminder","No quiero crearlo"],
  ["send_appointment_email","No se lo envíes"],["send_budget_email","No quiero enviarlo"],
  ["manage_clinic_operations","No mandes la agenda"],["register_budget_payment","No lo cobres"],
  ["fill_new_patient_form","No lo registres"],["fill_field","No lo escribas"],
  ["save_clinical_review","Sí, pero no la guardes"],["mark_teeth","No marques esa pieza"],
  ["preview_budget_pdf","No lo muestres"]
 ])assert.equal(veto(name,text),true,text);
 assert.equal(veto("prepare_budget_email","Prepara el correo del presupuesto, pero no lo envíes"),false);
 assert.equal(veto("prepare_appointment_whatsapp","Prepara el mensaje pero no lo envíes"),false);
 assert.equal(veto("send_budget_email","Prepara el correo del presupuesto, pero no lo envíes"),true);
 assert.equal(veto("print_budget","No la imprimas todavía"),true);
 assert.equal(veto("fill_clinical_document","No lo envíes",{email:true}),true);
 assert.equal(veto("create_reminder","No agendes, solo crea el recordatorio"),false);
 assert.equal(veto("create_appointment","No crees el recordatorio, solo agenda"),false);
 assert.equal(veto("save_budget_draft","Guárdalo pero no lo envíes"),false);
 for(const phrase of ["No registra correo","No tiene teléfono","Niega alergias","No sabe su RUT"])
   assert.equal(veto("fill_new_patient_form",phrase),false,phrase);
});
test("solo el turno estable conserva contexto y solo una cita exacta se separa de pantalla",()=>{
 const input={current:true,ended:true,quiet:true,fresh:false,stale:false,text:"Agenda a las diez"};
 assert.ok(settledContext(input));
 for(const delta of [{current:false},{fresh:true},{stale:true},{quiet:false},{ended:false},{text:""},{text:"No agendes"},{text:"Espera"}])
   assert.equal(settledContext({...input,...delta}),false);
 const args={day:"2027-01-01",time:"10:00",patientId:7,agendaRef:"app:1"};
 const request={name:"create_appointment",args,explicitPatient:7,finalOrder:false,settledAppointment:true};
 assert.equal(coordinationScope(request),"direct-agenda");
 for(const delta of [{explicitPatient:8},{args:{...args,time:""}},{name:"send_appointment_email"},{name:"prepare_appointment_whatsapp"}])
   assert.equal(coordinationScope({...request,...delta}),"screen");
});
test("vista parcial solo ante una orden inequívoca de mostrar PDF",()=>{
 for(const phrase of ["Muéstrame el PDF del presupuesto","Quiero ver el PDF","Previsualiza el presupuesto en PDF"]){
   assert.ok(explicitPdfView(phrase));assert.ok(isBudgetDisplayRequest(phrase,true));
 }
 for(const phrase of ["No me muestres el PDF","Muéstrame el PDF de otro paciente","Muéstrame el PDF y envíalo","PDF","Guárdalo"])
   assert.equal(explicitPdfView(phrase),false);
});

test("audio: micrófono y salida corresponden al mismo bloque aunque el callback se atrase",async t=>{
 const {attachTranscriptRecovery}=await import("../lib/niza-transcript-recovery.ts");
 const saved=globalThis.document;
 globalThis.document={addEventListener(){},removeEventListener(){}};
 t.after(()=>{if(saved)globalThis.document=saved;else delete globalThis.document});
 const stream=()=>({getAudioTracks:()=>[{enabled:true,readyState:"live"}]});
 const mic=stream(),remote=stream(),node={connect(){},disconnect(){}},processor={...node};
 const seen=[],inputs=[];
 const ctx={state:"running",createChannelMerger:n=>{assert.equal(n,2);return node;},
   createMediaStreamSource:stream=>({...node,connect(target,output,input){inputs.push([stream===mic?"mic":"remote",input]);}}),
   createScriptProcessor:(n,channels)=>{assert.equal(channels,2);return processor;},
   createGain:()=>({...node,gain:{value:0}}),close(){}};
 const stop=attachTranscriptRecovery(ctx,()=>({mic,remote,valid:true,quiet:false}),{
   interrupt(){},tick(){},frame(pcm,voice,isolated,known){seen.push([voice,isolated,known,pcm[0]]);}
 });
 try{
   assert.deepEqual(inputs,[["mic",0],["remote",1]]);
   for(const [local,out] of [[.25,.5],[.25,0],[0,.5]]){
     processor.onaudioprocess({inputBuffer:{sampleRate:16000,numberOfChannels:2,
       getChannelData:i=>new Float32Array(1024).fill(i===0?local:out)}});
   }
   assert.deepEqual(seen,[[true,false,true,8192],[true,true,true,8192],[false,false,true,0]]);
 }finally{stop();}
});
