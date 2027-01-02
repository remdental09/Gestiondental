import test from "node:test";
import assert from "node:assert/strict";
import {IncidentCapture} from "../lib/niza-audio-capture.ts";
import {readRecording,reviewOnly} from "../lib/niza-audio-incident.ts";
import {attachTranscriptRecovery} from "../lib/niza-transcript-recovery.ts";
import {closeLiveSideband} from "../lib/live-sideband.ts";
import {confirmedLiveClose} from "../lib/live-close.ts";

const event=(overrides={})=>({id:crypto.randomUUID(),flow:crypto.randomUUID(),at:Date.now(),build:0,
  platform:"pc",browser:"edge",mode:"screen",tool:"send_budget_email",result:"blocked",
  signal:"review_turn_same",ms:4530,requested:0,confirmed:0,checked:null,points:[],...overrides});
function fixture(t,saved=true){
  const sent=[],links=[],loss=[];
  const capture=new IncidentCapture(Date.now()+60000,()=>"test",()=>undefined,
    async(_,body)=>{sent.push(body);return saved},()=>{},true,reason=>loss.push(reason),(e,id)=>links.push([e.id,id]));
  capture.model="gpt-live-1.2";
  t.after(()=>capture.stop());
  return {capture,sent,links,loss};
}
for(const [platform,browser,rate] of [["pc","edge",48000],["android","chrome",48000],["ios","safari",44100]]){
  test(platform+" · el eco tras una pausa no recorta la grabación ni entra en el PCM",async t=>{
    const previous=globalThis.document;
    globalThis.document=new EventTarget();
    t.after(()=>{if(previous===undefined)delete globalThis.document;else globalThis.document=previous});
    for(const kind of ["solo eco","sin pausa","voz simultánea"]){
      const {capture,sent}=fixture(t);
      const stream=()=>({getAudioTracks:()=>[{enabled:true,readyState:"live",muted:false}]});
      const state={valid:true,quiet:false,mic:stream(),remote:stream()};
      const node=()=>({connect(){},disconnect(){}});
      const processor=node(),recoveryFrames=[];
      const close=attachTranscriptRecovery({state:"running",createMediaStreamSource:node,createChannelMerger:node,
        createScriptProcessor:n=>n===1024?processor:node(),createGain:()=>({...node(),gain:{}}),close(){}},
        ()=>state,{tick(){},interrupt(){},orderCaptured:()=>false,frame:(pcm,voice,isolated)=>recoveryFrames.push([voice,isolated])},capture);
      try{
        const tone=(amplitude,hz)=>Float32Array.from({length:1024},(_,i)=>amplitude*Math.sin(2*Math.PI*hz*i/rate));
        const mic=tone(.12,380),speaker=tone(.65,640),silent=tone(0,0);
        const pulse=(local,out=silent)=>processor.onaudioprocess({inputBuffer:{
          sampleRate:rate,numberOfChannels:2,getChannelData:i=>i?out:local}});
        for(let i=0;i<15;i++)pulse(mic);
        capture.words(1,"material de prueba",false);
        if(kind!=="sin pausa")for(let i=0;i<10;i++)pulse(silent);
        pulse(kind==="voz simultánea"?mic:speaker,speaker);
        assert.deepEqual(recoveryFrames.at(-1),[true,false],"el diagnóstico no concede permisos al coordinador");
        capture.observe(event({platform,browser,tool:"make_budget",result:"waiting",signal:"none"}),1);
        capture.finish();
        assert.equal(sent.length,1);
        const recording=readRecording(new Uint8Array(await sent[0].arrayBuffer()),Date.now(),true);
        assert.ok(recording);
        assert.equal(reviewOnly(recording.info),kind!=="solo eco");
        const pcm=new Int16Array(await recording.clips.order.arrayBuffer(),44);
        assert.ok(pcm.every(x=>Math.abs(x)<4000));
        assert.equal(recording.info.capture.voiced,15*Math.floor(1024*16000/rate));
      }finally{close()}
    }
  });
}

test("un reintento de correo bloqueado en el mismo turno enlaza el audio solo tras el acuse",async t=>{
  t.mock.timers.enable({apis:["Date","setTimeout"],now:Date.now()});
  for(const mode of ["repetido","sin acuse","otra ficha","otro recorrido","otro turno","enviado"]){
    const {capture,sent,links,loss}=fixture(t,mode!=="sin acuse");
    const a=event(),speak=turn=>{capture.frame(new Int16Array(4800).fill(510),true,true);capture.words(turn,"sí",true)};
    capture.target(36,1);speak(36);capture.observe(a,36);
    t.mock.timers.tick(21000);
    const b=event({flow:mode==="otro recorrido"?crypto.randomUUID():a.flow,
      ...(mode==="enviado"?{result:"mail_sent",signal:"none"}:{})});
    if(mode==="otra ficha")capture.target(36,2);
    if(mode==="otro turno")speak(37);
    capture.observe(b,mode==="otro turno"?37:36);
    capture.finish();await new Promise(resolve=>setImmediate(resolve));
    assert.equal(sent.length,["otro recorrido","otro turno","enviado"].includes(mode)?2:1,mode);
    assert.deepEqual(links,mode==="repetido"?[[b.id,a.id]]:[],mode);
    if(mode==="sin acuse")assert.ok(loss.includes("audio_library_upload"));
  }
});

test("solo el acuse de cierre explícito del servidor confirma el saldo personal",async()=>{
  for(const [status,data,ok] of [[200,{closed:true},true],[200,{closed:false},false],[202,{serverManaged:true},false],
    [200,{closed:1},false],[409,{reservationReleased:true},false]]){
    const response=Response.json(data,{status});
    assert.equal(await confirmedLiveClose(response),ok);
    if(status===409)assert.deepEqual(await response.json(),data);
  }
  assert.equal(await confirmedLiveClose(new Response("HTML")),false);
});

test("el acuse de cierre conserva su plazo completo tras una apertura lenta",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  let signal;
  const pending=closeLiveSideband("session","test",async(_,init)=>{
    signal=init.signal;
    const callbacks={};
    t.mock.timers.tick(6000);
    return {status:101,webSocket:{accept(){},close(){},addEventListener(k,f){callbacks[k]=f},
      send(){setTimeout(()=>callbacks.message({data:JSON.stringify({
        type:"session.closed",session:{id:"session"},reason:"close_requested",usage:{seconds:25}})}),6000)}}};
  });
  await Promise.resolve();
  t.mock.timers.tick(6100);
  assert.equal(signal.aborted,false);
  assert.equal((await pending).usage.seconds,25);
});
