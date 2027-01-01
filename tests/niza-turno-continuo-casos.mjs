import {LiveInputTurns,onDelta,onDone,onSpeechStarted,onNoise,pendingSpeechWindow,WORDLESS_NOISE_MS} from "../lib/live-transcript-turn.ts";
import {executionPolicy,TurnEffects} from "../lib/niza-execution.ts";
import {executionContextProblem} from "../lib/niza-coordination.ts";
import {tools} from "../lib/niza-operations.ts";
import {voiceWithdrawal} from "../lib/live-voice-confirm.ts";
import * as docs from "../lib/live-document-direct.ts";

import {verifyDocumentWrite} from "../lib/live-document-verify.ts";

// Reloj relativo sintético. Sin audio, pacientes reales, red ni inferencias sobre lo dicho.
const partial=(delta,start_ms,end_ms)=>({type:"session.input_transcript.delta",delta,start_ms,end_ms});
function replay(response_id){
 const stream=new LiveInputTurns();
 let s={turn:0,text:"",fresh:false,final:false};
 function read(m,ms){
  const e=stream.read(m,ms);
  if(!e)return;
  if(e.begin||e.message.type==="input_audio_buffer.speech_started")s=onSpeechStarted(s);
  if(e.message.type==="session.input_transcript.delta")s=onDelta(s,e.message.delta);
  if(e.message.type==="session.input_transcript.done")s=onDone(s,e.message.transcript);
 }
 read(partial("Sí, guár",100,330),0);
 read({type:"response.created",response:{id:"a"}},756);
 read({type:"session.output_transcript.delta",delta:"...",start_ms:800,end_ms:900},766);
 const call={type:"response.output_item.done",response_id,item:{type:"function_call"}};
 read(call,1052);
 const origin=s.turn;
 return {read,get state(){return s},problem:kind=>executionContextProblem({kind,turnCurrent:s.turn===origin,responseStale:stream.staleResponse(call),scopeChanged:false})};
}
export function checkTurnContinuity(test,assert){
test("parcial tardío a +564 ms, control a +612 ms y reserva compartida del catálogo",()=>{
 const r=replay();
 r.read(partial("dala",330,600),1616);
 assert.equal(r.problem("effect"),undefined);
 assert.equal(r.state.text,"Sí, guárdala");
 assert.ok(Object.keys(tools).length>=162);
 for(const name of Object.keys(tools)){
  const {kind}=executionPolicy(name,{});
  assert.equal(r.problem(kind),undefined,name);
  const ledger=new TurnEffects();
  const reserve=patient=>ledger.reserveOrder({name,patient,explicitPatient:7,turn:r.state.turn,args:{patientId:7},stale:false});
  assert.equal(reserve(8).reason,"patient_mismatch",name);
  const first=reserve(7);
  if(kind==="effect"&&name!=="save_budget_draft"){
   assert.equal(reserve(7).reason,"same_turn_retry",name);
   first.finish('{"verified":true}');
   assert.equal(reserve(7).reason,"same_turn_retry",name);
  }
 }
});
test("un inicio real, otra identidad, una pausa o un reloj insuficiente no unen órdenes",()=>{
 for(const events of [
  [{type:"input_audio_buffer.speech_started"},partial("dala",330,600)],
  [{...partial("dala",330,600),item_id:"otro"}],
  [partial("otra ficha",1000,1300)],[partial("cancela")],[partial("otra",331,650)],
  [partial("busca otra ficha",330,610)],[partial("42",330,610)],[partial("otra",330,950)],[partial("otra",330,315)]
 ]){
  const r=replay();
  for(const e of events)r.read(e,1616);
  assert.ok(r.problem("effect"));
 }
});

test("la salida de Live no corta la palabra ni absorbe la siguiente orden",()=>{
 const r=replay("a");
 r.read(partial("dala"),1616);
 assert.equal(r.problem("effect"),undefined);
 assert.equal(r.state.text,"Sí, guárdala");
 r.read(partial("No la guardes",1000,1400),1700);
 assert.ok(r.problem("effect"));
 assert.ok(voiceWithdrawal("document_save","effect",r.state.text));
});
test("negativa tardía incluso contigua y cambio de ficha",()=>{
 for(const text of ["no","no la guardes","detente","cancélala","modifícala","cambia de paciente","otra ficha","corrige"]){
  const r=replay();
  r.read(partial(text,330,630),1616);
  assert.ok(r.problem("effect"),text);
 }
});
test("la continuidad con reloj funciona sin depender del verbo ni de la herramienta",()=>{
 const channel=new LiveInputTurns();
 channel.read(partial("Progra",20,100),0);
 channel.read({type:"session.output_transcript.delta",delta:"…",start_ms:500,end_ms:750},10);
 assert.equal(channel.read(partial("ma",100,400),20).begin,false);
 assert.equal(channel.read(partial("nuevo destino",800,1100),30).begin,true);
});
test("una pausa sin palabras conserva el sí y no silencia el no tardío",()=>{
 const original=onDone({turn:8,text:"Sí",fresh:false,final:false},"Sí, guárdala");
 const paused=onSpeechStarted(original);
 assert.equal(pendingSpeechWindow(1500,true,false),false);
 for(let ms=0;ms<=WORDLESS_NOISE_MS;ms+=50)assert.ok(pendingSpeechWindow(ms,paused.fresh,true));
 assert.equal(pendingSpeechWindow(WORDLESS_NOISE_MS+2000,true,true),false);
 const noise=onNoise(paused);
 assert.equal(noise.turn,original.turn);
 assert.equal(noise.text,original.text);
 assert.equal(noise.fresh,false);
 const late=onDelta(paused,"No, no la guardes");
 assert.ok(late.turn>original.turn&&voiceWithdrawal("document_save","effect",late.text));
});
test("un borrador de otra ficha no bloquea el formulario explícito ni lo reemplaza",async()=>{
 docs.resetDirectDocument();
 const conversation={};
 await docs.runDirectDocument({kind:"receta",prescripcion:"Ejemplo"},{id:7,name:"Prueba"},{conversation});
 const args={kind:"receta",save:true,patientId:8,expectedRevision:1};
 assert.equal(docs.directDocumentTarget(args,8,8,conversation).mode,"screen");
 assert.equal(docs.pinDirectDraft(conversation,8),undefined);
 assert.equal(docs.pinDirectDraft(conversation,7).patientId,7);
 assert.equal(docs.pinDirectDraft(conversation).matches(args),false);
 assert.equal(docs.directDocumentTarget({...args,patientId:undefined},8,8,conversation).mode,"blocked");
 docs.resetDirectDocument();
});
test("una receta, una sola escritura y relectura de la misma ficha",async()=>{
 docs.resetDirectDocument();
 const conversation={},patient={id:7,name:"Prueba"},kind="receta";
 const draft=await docs.runDirectDocument({kind,prescripcion:"Texto sintético"},patient,{conversation});
 const pin=docs.pinDirectDraft(conversation);
 const args={kind,save:true,expectedRevision:draft.revision};
 assert.ok(pin.matches(args));
 assert.equal(docs.pinDirectDraft({}),undefined);
 for(const other of [{patientId:8},{kind:"orden"},{expectedRevision:2},{newDraft:true}])assert.ok(!pin.matches({...args,...other}));
 let record,writes=0;
 const request=async (url,init)=>{
  assert.equal(url,"/api/documentos");assert.equal(init.method,"POST");writes++;
  const input=JSON.parse(init.body);
  record={id:31,patientId:input.patientId,status:"borrador",kind:input.kind,content:JSON.stringify(input.content)};
  return Response.json({document:record});
 };
 const r=replay();
 r.read(partial("dala",330,600),1616);
 assert.equal(r.problem("effect"),undefined);
 const ledger=new TurnEffects();
 const reserve=()=>ledger.reserveOrder({name:"fill_clinical_document",args,patient:pin.patientId,turn:r.state.turn,stale:false});
 const ticket=reserve();
 const answer=await docs.runDirectDocument(args,patient,{conversation,request});
 const verify=async entry=>verifyDocumentWrite(args,JSON.stringify(answer),pin.patientId,async()=>({documents:[entry]}),answer.contentSent);
 const receipt=await verify(record);
 ticket.finish(receipt);
 assert.ok(JSON.parse(receipt).verified);
 assert.ok(JSON.parse(await verify({...record,patientId:8})).verificationFailed);
 assert.equal(reserve().reason,"same_turn_retry");
 assert.ok(!pin.matches(args));
 await docs.runDirectDocument(args,patient,{conversation,request});
 assert.equal(writes,1);
 await docs.runDirectDocument({kind,prescripcion:"Otro borrador"},patient,{conversation});
 assert.ok(!pin.matches(args),"misma revisión numérica, otra propuesta");
 docs.resetDirectDocument();
});
}
