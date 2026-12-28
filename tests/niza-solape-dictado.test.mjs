import test from "node:test";
import assert from "node:assert/strict";
import { attachTranscriptRecovery, TranscriptRecovery } from "../lib/niza-transcript-recovery.ts";

function setup(android=false){
  let now=100, scope="A", stamp=null, finish, signal;
  const waves=[], accepted=[], notes=[], events=[], overlap=[];
  const r=new TranscriptRecovery({android,now:()=>now,scope:()=>scope,stamp:()=>stamp,valid:()=>true,
    newVoice(){},suspendAuthority(){},observe:s=>events.push(s),observeOverlap:s=>overlap.push(s),
    transcribe:async(w,ms,s)=>{waves.push(w);signal=s;return new Promise(res=>finish=res)},
    accept:(_,text)=>{accepted.push(text);return true},fragment:(_,text)=>notes.push(text)});
  function feed(ms,voice=false,isolated=true,known=true){
    for(let t=0;t<ms;t+=10){now+=10;r.frame(new Int16Array(160).fill(isolated?voice?123:0:9999),voice,isolated,known)}
  }
  function partial(text="Agregar",turn=1){stamp={scope,turn,partial:text};r.partial(stamp,turn!==1)}
  function start(tail){feed(500);feed(550,true);partial();feed(tail)}
  return {advance(ms){now+=ms},r,waves,accepted,notes,events,overlap,feed,start,partial,move(){scope="B"},get signal(){return signal},
    async resolve(text="Agregar control"){finish?.(text);await new Promise(res=>setImmediate(res))},
    async end(text){await this.resolve(text);r.cancel()}};
}

test("si la transcripción termina durante el eco, el siguiente bloque conserva el texto sin repetir la orden",async()=>{
  const a=setup();a.start(500);a.feed(1000,true,false);
  await a.resolve();a.feed(500,true,false);
  assert.deepEqual(a.accepted,["Agregar control"]);assert.deepEqual(a.notes,["Agregar control"]);
  assert.equal(a.waves.length,1);a.r.cancel();
});

for(const device of ["pc","android"]){
  for(const tail of [450,690,700,1400])test(device+" conserva el dictado previo a la salida, pausa de "+tail+" ms",async()=>{
    const a=setup(device==="android");a.start(tail);a.feed(1500,true,false);
    assert.equal(a.waves.length,1);assert.deepEqual(a.overlap,["preserved"]);
    const pcm=new Int16Array(await a.waves[0].arrayBuffer(),44);
    assert.equal(pcm.filter(x=>x===123).length,8800);
    assert.ok(!pcm.includes(9999));await a.end();
    assert.deepEqual(a.accepted,["Agregar control"]);assert.deepEqual(a.events,["requested","recovered"]);
  });
}
test("si corta la frase conserva solo lo anterior como texto de consulta, sin ejecutar",async()=>{
  for(const tail of [0,200,440]){
    const a=setup();a.start(tail);if(tail)a.feed(100,false,false);a.feed(1500,true,false);
    assert.equal(a.waves.length,1);assert.equal(a.r.has(1),false);
    assert.ok(!new Int16Array(await a.waves[0].arrayBuffer(),44).includes(9999));
    await a.end();assert.deepEqual(a.notes,["Agregar control"]);assert.deepEqual(a.accepted,[]);
  }
});
test("una interrupción real, otro paciente, un final o una rectificación invalidan el rescate",async()=>{
 for(const tail of [0,1400])for(const change of [a=>a.move(),a=>a.r.nativeFinal(),a=>a.r.speechStart(),a=>a.partial("No",2),a=>a.feed(20,true,false,false),a=>a.feed(300,true),a=>a.r.cancel()]){
   const a=setup();a.start(tail);a.feed(1500,true,false);change(a);await a.end();
   assert.deepEqual(a.notes,[]);assert.deepEqual(a.accepted,[]);
 }
});
test("sin atribución, con negación incompatible o un sí suelto no se aprovecha el eco",async()=>{
 for(const words of ["Sí","S","No",""]){
   const a=setup();a.feed(500);a.feed(550,true);if(words)a.partial(words);a.feed(1400);a.feed(1500,true,false);await a.end(words);
   assert.deepEqual(a.accepted,[]);assert.deepEqual(a.notes,[]);
 }
 const a=setup();a.start(1400);a.feed(300,true,false);await a.end("No agregar");assert.deepEqual(a.accepted,[]);
});

for(const rate of [44100,48000])test("captura de dos canales a "+rate+" Hz separa el dictado del eco",async()=>{
  const a=setup(), previous=globalThis.document;
  globalThis.document=new EventTarget();
  const track=()=>({getAudioTracks:()=>[{enabled:true,muted:false,readyState:"live"}]});
  const state={valid:true,quiet:false,mic:track(),remote:track()};
  const node=()=>({connect(){},disconnect(){}});
  const processor=node();
  const close=attachTranscriptRecovery({state:"running",createMediaStreamSource:node,
    createChannelMerger:node,createScriptProcessor:()=>processor,createGain:()=>({...node(),gain:{}}),close(){}},()=>state,a.r);
  try{
    const tone=amplitude=>Float32Array.from({length:1024},(_,i)=>amplitude*Math.sin(2*Math.PI*440*i/rate));
    const silence=tone(0),local=tone(.1),remote=tone(.8);
    function send(ms,mic,out=silence){
      for(let t=0;t<ms;t+=1024000/rate){
        a.advance(1024000/rate);
        processor.onaudioprocess({inputBuffer:{sampleRate:rate,numberOfChannels:2,getChannelData:i=>i?out:mic}});
      }
    }
    send(500,silence);send(800,local);a.partial();send(510,silence);send(1550,remote,remote);
    assert.equal(a.waves.length,1);
    const pcm=new Int16Array(await a.waves[0].arrayBuffer(),44);
    assert.ok(pcm.some(x=>x>3000)&&pcm.every(x=>Math.abs(x)<3300));
    await a.end();assert.deepEqual(a.accepted,["Agregar control"]);
  }finally{close();if(previous===undefined)delete globalThis.document;else globalThis.document=previous}
});