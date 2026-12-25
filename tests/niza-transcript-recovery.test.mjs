import test from "node:test";
import assert from "node:assert/strict";
import {TranscriptRecovery,compatibleRecovery,recoveryWave,transcribeRecovery} from "../lib/niza-transcript-recovery.ts";
import {LiveInputTurns} from "../lib/live-transcript-turn.ts";
const rig=()=>{
 let now=100,scope="ficha-101:rev1",valid=true,stamp=null,resolve,requests=0,accepted=[],events=[],activeSignal;
 const r=new TranscriptRecovery({stamp:()=>stamp,now:()=>now,scope:()=>scope,valid:()=>valid,newVoice:()=>{},suspendAuthority:()=>events.push("suspended"),observe:e=>events.push(e),
 transcribe:async(wav,ms,signal)=>{requests++;assert.equal(wav.type,"audio/wav");assert.ok(ms>=300);activeSignal=signal;return new Promise(done=>resolve=done);},
 accept:(s,text)=>{accepted.push({s,text});return true;}});
 const frame=(voice,isolated=true)=>{now+=50;r.frame(new Int16Array(800),voice,isolated);};
 const frames=(n,voice=false,isolated=true)=>{for(let i=0;i<n;i++)frame(voice,isolated)};
 const partial=(text="Sí",turn=1,newTurn=false)=>{stamp={turn,scope,partial:text};r.partial(stamp,newTurn);};
 const clip=()=>{frames(6);frames(4,true);partial();frames(24);};
 return {r,frames,partial,clip,events,accepted,get requests(){return requests},get signal(){return activeSignal},finish:async(text)=>{resolve?.(text);await new Promise(r=>setImmediate(r));},move:()=>scope="ficha-102:rev1",invalidate:()=>valid=false};
};
test("audio completo solo una vez para la misma intervención, sin crear otra orden",async()=>{
 const a=rig();a.clip();assert.equal(a.requests,1);a.frames(20);assert.equal(a.requests,1);await a.finish("Sí, guárdalo.");assert.equal(a.accepted.length,1);assert.equal(a.events.at(-1),"recovered");assert.equal(a.r.has(1),false);
});
test("audio completo negativo no se convierte en un sí",async()=>{
 const a=rig();a.clip();await a.finish("Sí, no guardes.");assert.equal(a.accepted[0].text,"Sí, no guardes.");
 const b=rig();b.clip();await b.finish("No, no guardes.");assert.equal(b.accepted.length,0);assert.equal(b.events.at(-1),"discarded");
});
test("el final nativo prevalece y aborta el rescate pendiente",async()=>{
 const a=rig();a.clip();a.r.nativeFinal();assert.equal(a.signal.aborted,true);await a.finish("Sí");assert.equal(a.accepted.length,0);
});
test("no se sube audio sin fragmento o tras final nativo; voz mezclada no es evidencia",()=>{
 const a=rig();a.frames(6);a.frames(4,true);a.frames(30);assert.equal(a.requests,0);
 const b=rig();b.frames(6);b.frames(4,true);b.partial();b.frames(10,false,false);b.frames(30);assert.equal(b.requests,0);
 const c=rig();c.frames(6);c.frames(4,true);c.partial();c.r.nativeFinal();c.frames(30);assert.equal(c.requests,0);
});
test("cambiar ficha, intervención o salir descarta una transcripción tardía",async()=>{
 for(const change of [a=>{a.move();a.frames(1)},a=>{a.frames(4,true);a.partial("No",2,true)},a=>{a.invalidate();a.frames(1)},a=>{a.partial("Sí, pero",1)}]){
  const a=rig();a.clip();change(a);await a.finish("Sí");assert.equal(a.accepted.length,0);assert.equal(a.signal.aborted,true);
 }
});
test("no recuperar una frase truncada ni desmentir el parcial; formato WAV íntegro",async()=>{
 assert.equal(compatibleRecovery("Sí","Sí, guárdalo"),true);assert.equal(compatibleRecovery("No","Sí"),false);
 assert.equal(compatibleRecovery("Sí","Sí "+ "x".repeat(600)),false);
 const v=new DataView(await recoveryWave([new Int16Array([100,-100])],2).arrayBuffer());
 assert.equal(v.getUint32(24,true),16000);assert.equal(v.getUint32(40,true),4);assert.equal(v.getInt16(46,true),-100);
});
test("turno recuperado: final tardío contradictorio revoca, y los reenvíos no se vuelven acciones",()=>{
 const t=new LiveInputTurns();
 t.read({type:"input_audio_buffer.speech_started",item_id:"a"});
 t.read({type:"session.input_transcript.delta",item_id:"a",delta:"Sí"});
 const result=t.recoverFinal("Sí","Sí, guárdalo");assert.equal(result.begin,false);
 const contradiction={type:"session.input_transcript.done",item_id:"a",transcript:"Sí, no guardes"};
 assert.equal(t.recoveredConflict(contradiction),true);assert.equal(t.read(contradiction),null);
 assert.equal(t.read({type:"session.input_transcript.done",transcript:"Sí, guárdalo"}),null);
 assert.equal(t.localVoiceBoundary(),true);
 t.read({type:"session.input_transcript.delta",delta:"Sí"});
 assert.equal(t.read({type:"session.input_transcript.done",transcript:"Sí"}),null,"sin ID no se libera por un final viejo");
 // Un nuevo ítem identificado sí puede recibir su final nativo.
 t.read({type:"input_audio_buffer.speech_started",item_id:"b"});
 t.read({type:"session.input_transcript.delta",item_id:"b",delta:"No"});
 assert.equal(t.read({type:"session.input_transcript.done",item_id:"b",transcript:"No"}).message.transcript,"No");
});
test("no se autoriza un turno nuevo sin ID excepto con su propio segmento comprobado",()=>{
 const t=new LiveInputTurns();t.read({type:"session.input_transcript.delta",delta:"Sí"});assert.ok(t.recoverFinal("Sí","Sí"));
 assert.equal(t.read({type:"session.input_transcript.delta",delta:"Sí"}),null);
 t.localVoiceBoundary();assert.equal(t.read({type:"session.input_transcript.delta",delta:"No"}).begin,true);
 assert.equal(t.read({type:"session.input_transcript.done",transcript:"Sí"}),null);
 assert.equal(t.recoverFinal("No","No, no guardes").message.transcript,"No, no guardes");
});

import {VoiceConfirmationTurns} from "../lib/niza-coordination.ts";
import {askVoiceConfirmation} from "../lib/live-voice-confirm.ts";
import {isExactPendingPriceConfirmation} from "../lib/niza-budget-save.ts";
test("la recuperación de una confirmación solo puede usar su permiso exacto en cualquier motor",()=>{
 for(const name of ["create_appointment","send_appointment_email","save_budget_draft","fill_clinical_document","mark_teeth","save_clinical_review"]){
  const c=new VoiceConfirmationTurns(askVoiceConfirmation,()=>10,()=>42);
  const args={patientId:101,revision:"r"};
  const offer=c.ask(name,args,"¿Lo confirma?");
  const reply={scope:42,turn:11,text:"Sí",fresh:false,final:true,stale:false};
  const exact={...args,confirmationId:offer.confirmationId};
  assert.equal(c.matchesRecovered(name,exact,reply),true,name);
  assert.equal(c.matchesRecovered(name,args,reply),false);
  assert.equal(c.matchesRecovered(name,{...exact,patientId:102},reply),false);
  assert.equal(c.matchesRecovered(name,exact,{...reply,scope:43}),false);
  assert.equal(c.matchesRecovered(name,exact,{...reply,text:"Sí, pero no envíes"}),false);
  assert.equal(c.matchesRecovered(name,exact,{...reply,turn:12}),false);
 }
});
test("la excepción especializada de precios exige el ticket, paciente, borrador y revisión",()=>{
 const pending={patientId:101,draftId:"d",revision:"r"},ticket={id:"offer"};
 const args={...pending,confirmationId:ticket.id,allowUndefinedValues:true};
 assert.equal(isExactPendingPriceConfirmation(args,ticket,pending),true);
 for(const altered of [{confirmationId:undefined},{patientId:102},{draftId:"other"},{revision:"new"},{allowUndefinedValues:false}]){
  assert.equal(isExactPendingPriceConfirmation({...args,...altered},ticket,pending),false);
 }
});

test("solo un HTTP 429 de reserva activa permite un reintento de la misma transcripción",async t=>{
 let calls=0,retries=0;const bodies=[];
 t.mock.method(globalThis,"fetch",async(_url,init)=>{bodies.push(init.body);return ++calls===1?Response.json({code:"audio_busy"},{status:429}):Response.json({text:"Sí, guárdalo"});});
 const wav=recoveryWave([new Int16Array([100,-100])],2);
 assert.equal(await transcribeRecovery(wav,500,new AbortController().signal,()=>retries++),"Sí, guárdalo");
 assert.equal(calls,2);assert.equal(retries,1);assert.equal(bodies[0].get("purpose"),"niza_recovery");
 assert.equal(bodies[1].get("durationMs"),bodies[0].get("durationMs"));assert.deepEqual(await bodies[0].get("audio").arrayBuffer(),await bodies[1].get("audio").arrayBuffer());
});
test("límite real, error HTTP, respuesta ilegible y transcripción cancelada no reintentan ni autorizan escrituras",async t=>{
 let calls=0,cancellations=0;let response;
 t.mock.method(globalThis,"fetch",async(_url,init)=>{if(init.method==="DELETE"){cancellations++;assert.equal(init.keepalive,true);return Response.json({cancelled:true});}calls++;return response;});
 const wav=recoveryWave([new Int16Array([100,-100])],2);
 for(const [status,body,reason] of [[429,{limiteIa:true},"quota"],[429,{},"http"],[502,{},"provider"],[408,{},"timeout"],[200,{},"format"],[403,{},"auth"]]){
  response=Response.json(body,{status});const before=calls;await assert.rejects(transcribeRecovery(wav,500,new AbortController().signal),e=>e.reason===reason);assert.equal(calls,before+1);
 }
 response=Response.json({code:"audio_busy"},{status:429});const c=new AbortController(),before=calls;
 await assert.rejects(transcribeRecovery(wav,500,c.signal,()=>c.abort()),e=>e.reason==="cancelled");assert.equal(calls,before+1);assert.equal(cancellations,1);
});
