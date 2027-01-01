import test from "node:test";
import assert from "node:assert/strict";
import {observePerioGate,perioGate} from "../lib/perio-handoff.ts";
import {observeClinicalVoice,clinicalVoiceActive,takePeriodontalVoice} from "../lib/clinical-voice-owner.ts";
import {libraryEvent,automaticGoal} from "../lib/niza-voice-library.ts";
import {packRecording,readRecording,reviewOnly} from "../lib/niza-audio-incident.ts";
import {recoveryWave} from "../lib/niza-transcript-recovery.ts";
import {guideStart,guideHear} from "../lib/dictation/perio-guide.ts";
import {PerioSession} from "../lib/perio-session.ts";

test("Cesión y retorno: no confundir reserva con ambas pistas silenciadas",()=>{
  const mic={enabled:true,readyState:"live"},speaker={...mic};
  const off=observePerioGate(()=>({connected:true,input:{getAudioTracks:()=>[mic]},output:{getAudioTracks:()=>[speaker]}}));
  const stop=observeClinicalVoice(()=>{mic.enabled=speaker.enabled=!clinicalVoiceActive();});
  try{
    const release=takePeriodontalVoice();
    assert.equal(perioGate(true),"waiting");
    mic.enabled=true;assert.equal(perioGate(true),"overlap");
    mic.readyState="ended";assert.equal(perioGate(true),"unknown");mic.readyState="live";
    release();assert.equal(perioGate(false),"back");
    speaker.enabled=false;assert.equal(perioGate(false),"held");
  }finally{off();stop();}
  assert.equal(perioGate(true),"offline");
});
test("Valores de más no son ruido ni cambian el sitio",()=>{
 const start=guideStart({},"",18,true).state;
 const response=guideHear(start,"dos tres cuatro");
 assert.ok(response.wrongCount);assert.equal(response.apply,undefined);
 assert.equal(response.state.pos,start.pos);assert.match(response.say,/esperaba/);
});
test("El clip de la guía se reproduce en privado y no es una orden de Live",async()=>{
 const event={id:crypto.randomUUID(),flow:crypto.randomUUID(),at:Date.now(),build:0,platform:"pc",browser:"edge",mode:"screen",tool:"audio_route_check",result:"read",signal:"none",ms:0,requested:0,confirmed:0,checked:null,points:[{stage:"audio_perio_sample",code:"ok",ms:0}]};
 const wave=recoveryWave([new Int16Array(4800).fill(210)],4800);
 const data=packRecording({event,model:"",live:"dos",final:true,reference:"",origin:"",question:"",offer:""},{order:wave});
 const bytes=new Uint8Array(await data.arrayBuffer());
 const record=readRecording(bytes,Date.now(),true);
 assert.ok(record);assert.equal(record.clips.order.size,wave.size);
 assert.equal(reviewOnly(record.info),true);assert.equal(readRecording(bytes),null);
 assert.equal(automaticGoal(event.tool,event.result,false),undefined);
 assert.equal(libraryEvent({...event,points:[{stage:"audio_perio_capture",code:"ok",ms:0}]}),false);
});
test("No se habilita grabación antes del permiso, con permiso denegado ni tras cierre",async t=>{
 t.mock.method(globalThis,"fetch",async (url,options)=>Response.json(String(url).includes("operations")?{recorded:true,receipts:JSON.parse(options.body)}:{off:true}));
 const session=new PerioSession();assert.equal(session.sample(),undefined);
 await new Promise(r=>setTimeout(r,15));assert.equal(session.sample(),undefined);
 session.close();assert.equal(session.sample(),undefined);await new Promise(r=>setTimeout(r,20));
});

test("Solo se archiva audio autorizado después del recibo de la operación",async t=>{
 const uploads=[],events=[];
 const original=globalThis.OfflineAudioContext;
 globalThis.OfflineAudioContext=class{async decodeAudioData(){return {sampleRate:16000,length:4800,duration:0.3,getChannelData:()=>new Float32Array(4800).fill(0.04)};}};
 t.after(()=>{if(original)globalThis.OfflineAudioContext=original;else delete globalThis.OfflineAudioContext;});
 t.mock.method(globalThis,"fetch",async(url,options)=>{
  if(url.includes("operations")){
   const batch=JSON.parse(options.body);events.push(...batch);return Response.json({recorded:true,receipts:batch});
  }
  if(url.endsWith("arm"))return Response.json({grant:"synthetic",scope:"mock",until:Date.now()+60000});
  if(url.endsWith("store")){uploads.push(new Uint8Array(await options.body.arrayBuffer()));return Response.json({ok:true});}
  throw Error("Unexpected route");
 });
 const session=new PerioSession();assert.equal(session.sample(),undefined);
 await new Promise(r=>setTimeout(r,25));
 const send=session.sample();assert.ok(send);assert.equal(await send(new Blob(["audio sintético"]),"tres"),true);
 session.close();await new Promise(r=>setTimeout(r,25));
 assert.equal(uploads.length,1);
 const record=readRecording(uploads[0],Date.now(),true);
 assert.ok(record&&reviewOnly(record.info));assert.equal(record.info.event.flow,session.flow);
 assert.ok(events.some(e=>e.id===record.info.event.id));
 assert.ok(events.some(e=>e.points[0].stage==="audio_perio_archived"));
 assert.ok(!JSON.stringify(events).includes("tres"));
});
