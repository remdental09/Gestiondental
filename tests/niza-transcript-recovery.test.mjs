import test from "node:test";
import assert from "node:assert/strict";
import {TranscriptRecovery,compatibleRecovery,recoveryWave,transcribeRecovery} from "../lib/niza-transcript-recovery.ts";
import {LiveInputTurns} from "../lib/live-transcript-turn.ts";
const rig=(android=false,incompatible)=>{
 let now=100,scope="ficha-101:rev1",valid=true,stamp=null,resolve,requests=0,accepted=[],events=[],activeSignal;
 const r=new TranscriptRecovery({android,incompatible,stamp:()=>stamp,now:()=>now,scope:()=>scope,valid:()=>valid,newVoice:()=>{},suspendAuthority:()=>events.push("suspended"),observe:e=>events.push(e),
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
 for(const [status,body,reason] of [[429,{limiteIa:true},"quota"],[429,{},"http"],[422,{code:"audio_no_speech"},"no_speech"],[502,{},"provider"],[408,{},"timeout"],[200,{},"format"],[403,{},"auth"]]){
  response=Response.json(body,{status});const before=calls;await assert.rejects(transcribeRecovery(wav,500,new AbortController().signal),e=>e.reason===reason);assert.equal(calls,before+1);
 }
 response=Response.json({code:"audio_busy"},{status:429});const c=new AbortController(),before=calls;
 await assert.rejects(transcribeRecovery(wav,500,c.signal,()=>c.abort()),e=>e.reason==="cancelled");assert.equal(calls,before+1);assert.equal(cancellations,1);
});

function replyRig(){
 let now=100,scope="A",question="propuesta",heard=false,stamp=null,count=0,accepts=0;
 const r=new TranscriptRecovery({scope:()=>scope,question:()=>question,now:()=>now,stamp:()=>stamp,
   isolatedAnswer:()=>heard?{scope,question,turn:1,partial:""}:null,valid:()=>true,
   newVoice(){},suspendAuthority(){},observe(){},transcribe:async()=>{count++;return "Sí";},
   accept(){accepts++;return true;}});
 const run=(ms,voice=false,isolated=true)=>{for(let i=0;i<ms;i+=20){now+=20;r.frame(new Int16Array(320),voice,isolated)}};
 const ask=(exact=true)=>{run(600);heard=exact;run(500,false,false);};
 const answer=(ms=320)=>{heard=false;run(ms,true);stamp={turn:2,partial:"Sí",scope,question};r.partial(stamp,true);};
 return {r,run,ask,answer,change:()=>question="otra",move:()=>scope="B",get count(){return count},get accepts(){return accepts}};
}
test("una respuesta rápida a la pregunta exacta mantiene la frase completa y la vinculación al turno",async()=>{
 for(const pause of [140,200,240,300]){
  const a=replyRig();a.ask();a.run(pause);a.answer();a.run(1500);
  await new Promise(res=>setImmediate(res));
  assert.equal(a.count,1,String(pause));assert.equal(a.accepts,1);
 }
});
test("el inicio rápido no rescata un solapamiento, una respuesta truncada o un permiso distinto",()=>{
 for(const setup of [a=>a.ask(false),a=>{a.ask();a.change()},a=>{a.ask();a.move()},a=>{a.ask();a.run(60,true,false)},a=>{a.ask();a.run(60,true)}]){
  const a=replyRig();setup(a);a.run(140);a.answer();a.run(1800);assert.equal(a.count,0);
 }
 const b=replyRig();b.ask();b.run(40);b.answer();b.run(1500);
 assert.equal(b.count,0);assert.equal(b.r.captureStage("propuesta"),"capture_early");
});
test("la salida que vuelve tras el fin de la respuesta queda fuera del WAV y no tapa una rectificación",async()=>{
 for(const correction of [false,true]){
  const a=replyRig();a.ask();a.run(400);a.answer();a.run(500);a.run(200,correction,false);
  assert.equal(a.count,0);a.run(1000,false,false);await new Promise(res=>setImmediate(res));
  assert.equal(a.count,correction?0:1);assert.equal(a.accepts,correction?0:1);
 }
 const b=replyRig();b.ask();b.run(400);b.answer();b.run(120);b.run(1500,false,false);
 assert.equal(b.count,0);assert.equal(b.r.captureStage("propuesta"),"capture_output");
 const c=replyRig();c.ask();c.run(400);c.answer(60);c.run(1800);
 assert.equal(c.r.captureStage("propuesta"),"capture_short");
});
test("el plazo del transcriptor no consume el tiempo del dictado, el audio sigue limitado a 35 s",async()=>{
 for(const over of [false,true]){
  const a=rig();a.frames(6);a.frames(6,true);a.partial("Prepara");a.frames(over?710:210,true);a.frames(32);
  assert.equal(a.requests,over?0:1);await a.finish("Prepara la evolución");
  assert.equal(a.accepted.length,over?0:1);
 }
});
test("una rectificación sin delta también cancela la anterior justo después de la salida remota",async()=>{
 const a=replyRig();a.ask();a.run(400);a.answer();a.run(500);a.run(80,false,false);
 a.run(40);a.run(300,true);a.run(1500);
 await new Promise(res=>setImmediate(res));
 assert.equal(a.count,0);assert.equal(a.accepts,0);
});
test("una salida desconocida no se toma por una pregunta oída ni permite terminar la respuesta",async()=>{
 const a=replyRig();a.ask();a.run(400);a.answer();a.run(500);
 a.r.frame(new Int16Array(320),false,false,false);a.run(1500);
 await new Promise(res=>setImmediate(res));assert.equal(a.count,0);
});
test("un inicio y un delta con el mismo ID nuevo pueden adelantarse al primer bloque de audio local",()=>{
 const t=new LiveInputTurns();
 t.read({type:"session.input_transcript.delta",item_id:"orden",delta:"Revisa"});
 t.recoverFinal("Revisa","Revisa");t.asked();
 t.read({type:"session.output_transcript.delta",start_ms:120,end_ms:370,delta:"¿Guardo la evolución?"});
 t.read({type:"input_audio_buffer.speech_started",item_id:"respuesta"});
 const delta={type:"session.input_transcript.delta",item_id:"respuesta",delta:"Sí"};
 for(const item_id of ["orden","desconocido",undefined])assert.ok(t.recoveredConflict({...delta,item_id}));
 assert.equal(t.recoveredConflict(delta),false);assert.equal(t.read(delta).begin,true);
});
test("a 44,1 kHz el micrófono y el analizador resuelven la misma pausa antes del sí",async t=>{
 const {attachTranscriptRecovery}=await import("../lib/niza-transcript-recovery.ts");
 const track={enabled:true,readyState:"live",muted:false},stream=()=>({getAudioTracks:()=>[track]});
 const mic=stream(),remote=stream(),node={connect(){},disconnect(){}},processor={...node};
 let size=0,output=true,now=1,heard=true,partial=null,accepted=0;
 const analyser={...node,getFloatTimeDomainData:data=>data.fill(output ? .2 : 0)};
 const ctx={state:"running",createMediaStreamSource:()=>node,createAnalyser:()=>analyser,
  createScriptProcessor:n=>{size=n;return processor;},createGain:()=>({...node,gain:{value:0}}),close(){}};
 const previous=globalThis.document;
 globalThis.document={addEventListener(){},removeEventListener(){}};
 t.after(()=>{if(previous)globalThis.document=previous;else delete globalThis.document});
 const recovery=new TranscriptRecovery({scope:()=>"s",question:()=>"q",now:()=>now,valid:()=>true,stamp:()=>partial,
  isolatedAnswer:()=>heard?{scope:"s",turn:1,question:"q",partial:""}:null,newVoice(){},suspendAuthority(){},
  transcribe:async()=>"Sí",accept:()=>{accepted++;return true},observe(){}});
 const stop=attachTranscriptRecovery(ctx,()=>({mic,remote,valid:true,quiet:false}),recovery);
 try{
  assert.equal(size,analyser.fftSize);assert.ok(size>0&&size<=1024);
  function feed(ms,voice=false){
   for(let i=0;i<Math.floor(ms*44.1/size);i++){
    now+=size/44.1;
    processor.onaudioprocess({inputBuffer:{sampleRate:44100,getChannelData:()=>new Float32Array(size).fill(voice ? .15 : 0)}});
   }
  }
  feed(460);output=false;
  // De una pausa de 171 ms se pueden perder hasta dos tramas en los bordes.
  feed(171-2*size/44.1);heard=false;feed(300,true);
  partial={scope:"s",turn:2,question:"q",partial:"Sí"};recovery.partial(partial,true);
  feed(1600);await new Promise(res=>setImmediate(res));assert.equal(accepted,1);
 }finally{stop()}
});

test("Android: un parcial ordinario que precede al primer bloque de audio se vincula al mismo turno",async()=>{
 const a=rig(true);a.frames(6);a.partial("Evolución",1,true);a.frames(6,true);a.frames(30);
 assert.equal(a.requests,1);await a.finish("Evolución");assert.equal(a.accepted.length,1);
 for(const action of [a=>a.move(),a=>a.r.nativeFinal(),a=>a.frames(8),a=>a.r.speechStart()]){
   const b=rig(true);b.frames(6);b.partial("Evolución",1,true);action(b);b.frames(6,true);b.frames(30);
   assert.equal(b.requests,0);
 }
});
test("Android: si Niza contesta tras medio segundo de silencio, conserva solo el tramo aislado",async()=>{
 const a=rig(true);a.frames(6);a.frames(8,true);a.partial("Evolución");a.frames(10);a.frames(20,false,false);
 assert.equal(a.requests,1);await a.finish("Evolución");assert.equal(a.accepted.length,1);
 const b=rig(true);b.frames(6);b.frames(8,true);b.partial("Evolución");b.frames(4);b.frames(20,false,false);
 assert.equal(b.requests,0);
});
test("Android: ampliar el parcial mientras se transcribe exige validar la última versión una sola vez",async()=>{
 for(const [delta,result,expected] of [["Dictar evolución","Dictar evolución",1],["Dictar evolución","Dictar",0],["No dictar","No dictar",0]]){
   const a=rig(true);a.frames(6);a.frames(6,true);a.partial("Dictar");a.frames(24);
   assert.equal(a.requests,1);a.partial(delta);await a.finish(result);
   assert.equal(a.requests,1);assert.equal(a.accepted.length,expected);
   if(expected)assert.equal(a.accepted[0].s.partial,delta);
 }
});

// 29-dic-2026: «Sí, no guardes» llegaba como «Sí» y otra voz cortaba el respaldo antes de oír el resto.
const answerRig=()=>{
 let now=100,scope="A",valid=true,done,signal;const cut=[],accepted=[];let requests=0;
 const stamp={turn:3,scope:"A",partial:"Sí",question:"q"};
 const r=new TranscriptRecovery({stamp:()=>stamp,question:()=>"q",now:()=>now,scope:()=>scope,valid:()=>valid,newVoice(){},suspendAuthority(){},observe(){},
  transcribe:(_w,_m,s)=>{requests++;signal=s;return new Promise(ok=>done=ok);},accept:(_s,t)=>{accepted.push(t);return true;},cutAnswer:(a,t)=>cut.push([a.question,a.turn,t])});
 const frames=(n,voice=false,isolated=true)=>{for(let i=0;i<n;i++){now+=50;r.frame(new Int16Array(800),voice,isolated);}};
 frames(6);frames(8,true);r.partial(stamp,true);
 return {r,frames,cut,accepted,finish:async t=>{done?.(t);await new Promise(ok=>setImmediate(ok));},get requests(){return requests},get signal(){return signal},move:()=>scope="B",wait:ms=>now+=ms};
};
test("otra voz no borra la negativa ya grabada; tampoco puede autorizar",async()=>{
 for(const interrupt of [a=>{a.frames(24);a.frames(4,true);},a=>{a.frames(24);a.frames(4,true,false);a.frames(1,true);},a=>a.frames(2,true,false),a=>{a.frames(24);a.r.speechStart();}]){
  const a=answerRig();interrupt(a);
  assert.equal(a.requests,1);assert.equal(a.signal.aborted,false);assert.equal(a.r.hearingCut(),true);
  await a.finish("Sí, no guardes");
  assert.deepEqual(a.cut,[["q",3,"Sí, no guardes"]]);assert.deepEqual(a.accepted,[]);assert.equal(a.r.hearingCut(),false);
 }
});
test("la respuesta cortada no cruza de ficha, no retiene más de 4,5 s y cede ante el final nativo",async()=>{
 const a=answerRig();a.frames(24);a.frames(4,true);a.move();a.frames(1);assert.equal(a.r.hearingCut(),false);await a.finish("Sí, no guardes");assert.deepEqual(a.cut,[]);
 const b=answerRig();b.frames(24);b.frames(4,true);b.wait(4501);assert.equal(b.r.hearingCut(),false);await b.finish("Sí, no guardes");assert.equal(b.cut.length,1,"un «no» tardío todavía detiene");
 const c=answerRig();c.frames(24);c.r.nativeFinal();assert.equal(c.r.hearingCut(),false);assert.equal(c.signal.aborted,true);
});

test("el respaldo incompatible solo se observa en el turno vigente y nunca se acepta",async()=>{
  const seen=[];
  for(const stale of [true,false]){
    const a=rig(false,(s,text)=>seen.push([s.turn,text]));
    a.clip();if(stale)a.move();
    await a.finish("No, no guardes.");
    assert.deepEqual(a.accepted,[]);
    assert.equal(seen.length,stale?0:1);
  }
  assert.deepEqual(seen,[[1,"No, no guardes."]]);
});
