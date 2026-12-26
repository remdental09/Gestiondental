import {test} from "node:test";
import assert from "node:assert/strict";
import {executionPolicy,TurnEffects,checkReceipt,conflictingPatient} from "../lib/niza-execution.ts";
import {tools,classify,cause} from "../lib/niza-operations.ts";
import {checkedEffect} from "../lib/niza-verification.ts";
import {LiveInputTurns} from "../lib/live-transcript-turn.ts";
import {LiveOrchestrator} from "../lib/live-orchestrator.ts";
import {operationPhase} from "../lib/live-orchestrator.ts";
import {accountRead} from "../lib/niza-coordination.ts";

test("los 162 tipos tienen política, sin convertir diagnósticos en escrituras",()=>{
 assert.equal(Object.keys(tools).length,162);
 for(const tool of Object.keys(tools)){
  const policy=executionPolicy(tool,{});
  assert.equal(policy.tool,tool);
  const ledger=new TurnEffects();
  const a=ledger.reserve(1,tool,{patientId:1},1);
  const b=ledger.reserve(1,tool,{patientId:1},1);
  if(["read","observation","navigation"].includes(policy.kind)||tool==="save_budget_draft"){
   assert.equal(a,undefined,tool);assert.equal(b,undefined,tool);
  }else{
   assert.ok(a.finish,tool);assert.equal(b.executed,false,tool);
   a.finish('{"uncertain":true}');
   assert.equal(ledger.reserve(1,tool,{patientId:1},1).executed,false,tool);
  }
  const rejected=JSON.parse(checkReceipt('{"patientId":2,"saved":true,"verified":true}',1));
  assert.equal(rejected.uncertain,true);
  assert.equal(checkedEffect(tool,"verified",rejected,[],true),false);
 }
});
test("consulta de fondo, acción mixta y documento se distinguen por operación",()=>{
 for(const name of ["consult_speakdent_manual","list_local_printers","get_evolution_guide"])assert.equal(accountRead(name,{}),true);
 assert.equal(executionPolicy("manage_clinic_operations",{action:"list"}).kind,"read");
 assert.equal(executionPolicy("manage_clinic_operations",{action:"apply"}).kind,"effect");
 assert.equal(executionPolicy("fill_clinical_document",{list:true}).kind,"read");
 assert.equal(executionPolicy("fill_clinical_document",{email:true}).tool,"document_email");
 assert.equal(executionPolicy("make_budget",{save:true}).kind,"effect");
 assert.equal(executionPolicy("intent_review",{}).kind,"observation");
});
test("dos llamadas con ID distinto en la misma cola no duplican el efecto, incluso tras perder el recibo",async()=>{
 for(const name of ["create_appointment","register_budget_payment","set_tooth_status","save_clinical_review","send_appointment_email","fill_clinical_document","make_budget"]){
  const queue=new LiveOrchestrator(),epoch=queue.beginSession(),ledger=new TurnEffects();
  const calls=[];
  const act=(turn,args)=>queue.enqueue(epoch,()=>true,async()=>{
   const claim=ledger.reserve(turn,name,args,args.patientId);
   if(claim.blocked)return;
   calls.push([turn,args.patientId]);await Promise.resolve();
   claim.finish(turn===1?'{"uncertain":true}':'{"saved":true,"verified":true}');
  });
  const a={save:true,patientId:1,row:{x:1,y:2}};
  await Promise.all([act(1,a),act(1,{row:{y:2,x:1},patientId:1,confirmationId:"otro",save:true}),act(2,{...a,patientId:2}),act(2,{...a,patientId:2})]);
  assert.deepEqual(calls,[[1,1],[2,2]],name);
 }
});
test("una pregunta sin ejecutar permite confirmar, una ejecución confirmada no se repite",()=>{
 const ledger=new TurnEffects();
 const first=ledger.reserve(1,"send_appointment_email",{patientId:1},1);
 first.finish('{"needsVoiceConfirmation":true,"sent":false}');
 ledger.reserve(1,"send_appointment_email",{patientId:1,confirmationId:"a"},1).finish('{"sent":true}');
 assert.equal(ledger.reserve(1,"send_appointment_email",{patientId:1},1).reason,"same_turn_retry");
 assert.equal(conflictingPatient(1,2),true);
 assert.equal(conflictingPatient(1,1),false);
 assert.equal(cause("blocked",[{stage:"same_turn_retry",code:"blocked",ms:0}],true),"same_turn_retry");
});
test("un ID compartido por delta y final no pierde la orden y una respuesta anterior no hereda paciente",()=>{
 const t=new LiveInputTurns();
 t.read({type:"session.input_transcript.delta",item_id:"A",event_id:"1",delta:"Guarda"});
 const final={type:"session.input_transcript.done",item_id:"A",event_id:"1",transcript:"Guarda"};
 assert.ok(t.read(final));assert.equal(t.read(final),null);
 t.read({type:"response.event",event:{type:"response.created",response:{id:"r"}}});
 const call={type:"response.event",event:{response_id:"r"}};
 assert.equal(t.staleResponse(call),false);
 t.read({type:"session.input_transcript.delta",item_id:"B",delta:"Otra ficha"});
 assert.equal(t.staleResponse(call),true);
});
test("un comprobante contradictorio nunca confirma y la lectura exige evidencia estructurada",()=>{
 for(const extra of [{partial:true},{uncertain:true},{verificationUnavailable:true},{ok:false}]){
  const output=checkReceipt(JSON.stringify({saved:true,verified:true,...extra}),1);
  assert.notEqual(operationPhase(JSON.parse(output)),"verified_success");
 }
 for(const [tool,v] of [["find_evolutions_by_date",{evolutions:[]}],["consult_speakdent_manual",{topics:[],examples:[]}],["agenda_confirmations",{confirmadas:[],totals:{},signalsCheck:"complete"}]]){
  assert.equal(checkedEffect(tool,classify(tool,v,[]),v,[],false),true);
  assert.equal(checkedEffect(tool,"read",{ok:true},[],false),false);
 }
});

test("la respuesta siguiente puede comenzar antes del primer fragmento sin speech_started",()=>{
 const input=new LiveInputTurns();
 const event=(type,id)=>({type:"response.event",event:{type,response:{id},response_id:id}});
 input.read({type:"session.input_transcript.done",transcript:"Prepara el presupuesto"});
 input.read(event("response.created","r1"));
 input.read(event("response.done","r1"));
 input.read(event("response.created","r2"));
 input.read({type:"session.input_transcript.delta",delta:"Guárdalo"});
 input.read({type:"session.input_transcript.done",transcript:"Guárdalo"});
 assert.equal(input.staleResponse(event("response.output_item.done","r2")),false);
 assert.equal(input.staleResponse(event("response.output_item.done","r1")),true);
});

test("lecturas contextuales no se deduplican como escrituras ni autorizan OCR",()=>{
 for(const [tool,args] of [["track_patient_tasks",{action:"status"}],["clinical_preferences",{action:"list"}],
 ["resolve_clinical_context",{}],["assess_reviewed_regimen",{}],["read_clinical_file",{source:"patient",ocr:false}]]){
  assert.equal(executionPolicy(tool,args).kind,"read",tool);
  assert.equal(accountRead(tool,args),false,tool);
 }
 assert.equal(executionPolicy("read_clinical_file",{source:"patient",ocr:true}).kind,"effect");
 assert.equal(executionPolicy("clinical_preferences",{action:"save"}).kind,"effect");
 assert.equal(executionPolicy("review_patient_image",{}).kind,"navigation");
});
test("una elección no expone un recibo ajeno ni un resultado parcial confirma",()=>{
 const reply=checkReceipt(JSON.stringify({patientId:2,needsChoice:true,patientName:"FICTICIO"}),1);
 assert.ok(!reply.includes("FICTICIO"));assert.equal(JSON.parse(reply).reason,"patient_mismatch");
 assert.equal(checkedEffect("save_budget_draft","verified",{partial:true,verified:true},[],true),false);
});

test("el mismo destino implícito o explícito conserva la protección contra reintentos",()=>{
 const ledger=new TurnEffects();
 ledger.reserve(4,"save_clinical_review",{patientId:1,reviewId:"demo"},1).finish('{"verified":true,"saved":true}');
 assert.equal(ledger.reserve(4,"save_clinical_review",{reviewId:"demo"},1).executed,false);
 assert.ok(ledger.reserve(4,"save_clinical_review",{reviewId:"demo"},2).finish);
});
test("voz y chat pasan por una reserva común sin consumir por cambio de ficha o turno",()=>{
 for(const name of Object.keys(tools)){
   const ledger=new TurnEffects();
   const input={turn:1,name,args:{patientId:101},explicitPatient:101,patient:101,stale:false};
   assert.equal(ledger.reserveOrder({...input,patient:102}).reason,"patient_mismatch",name);
   assert.equal(ledger.reserveOrder({...input,stale:true}).reason,"stale_turn",name);
   const first=ledger.reserveOrder(input);
   if(first){
     assert.ok(first.finish,name);
     assert.equal(ledger.reserveOrder({...input,args:{...input.args,confirmationId:"otro"}}).reason,"same_turn_retry",name);
   }
 }
});
