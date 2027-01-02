import assert from "node:assert/strict";
import {test} from "node:test";
import {OutputEcho,recoveryWave} from "../lib/niza-transcript-recovery.ts";
import {uploadIncident} from "../lib/niza-audio-capture.ts";
import {operationReceipt,ReportQueue} from "../lib/niza-operation-client.ts";
import {controlTone,controlFrame,operationEvent} from "./fixtures/niza-resources.mjs";

const tick=()=>new Promise(resolve=>setImmediate(resolve));

test("revocar la grabación durante un acuse pendiente libera el WAV sin agotar el plazo",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  t.mock.method(globalThis,"fetch",()=>assert.fail("No debe subir audio"));
  const controller=new AbortController();
  const frame=controlFrame(),wave=recoveryWave([frame],frame.length);
  const grant={until:Date.now()+60000};
  const delivery=uploadIncident(grant,new Promise(()=>{}),wave,controller.signal);
  controller.abort();
  assert.equal(await Promise.race([delivery,tick().then(()=>"pending")]),false);
  assert.equal(fetch.mock.callCount(),0);
});

test("detener la cola mientras falla un envío no deja programado un reintento",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  let calls=0;
  const q=new ReportQueue(async()=>{calls++;return false;});
  q.push(operationEvent());
  q.stop();
  await tick();
  t.mock.timers.tick(60000);
  assert.equal(calls,1);
  // Una vuelta explícita tras recuperar la red conserva el evento local.
  await q.flush();q.stop();
  assert.equal(calls,2);
});

test("un cierre calculado en servidor no puede bloquear los siguientes diagnósticos del cliente",async()=>{
  const old=operationEvent({result:"stalled"}),next=operationEvent();
  let stored=JSON.stringify([old,next]);
  const attempts=[];
  const q=new ReportQueue(async batch=>{
    attempts.push(...batch);
    return batch.map(({id,result})=>({id,result}));
  },{getItem:()=>stored,setItem:(_,value)=>{stored=value;}});
  try{
    await q.flush();
    assert.deepEqual(attempts,[next]);
    assert.equal(stored,"[]");
  }finally{q.stop();}
});

test("un evento sustituido sin enviar resuelve su acuse sin heredar el del reemplazo",async()=>{
  const {promise,resolve}=Promise.withResolvers();
  const q=new ReportQueue(async batch=>{
    await promise;
    return batch.map(({id,result})=>({id,result}));
  });
  try{
    const first=operationEvent(),old=operationEvent({result:"running"}),next={...old,result:first.result};
    q.push(first);q.push(old);q.push(next);
    resolve();await tick();
    assert.equal(await operationReceipt(first),true);
    assert.equal(await Promise.race([operationReceipt(old),tick().then(()=>"pending")]),false);
    assert.equal(await operationReceipt(next),true);
  }finally{q.stop();}
});

test("la firma de diagnóstico no acepta campos añadidos mientras se envía el lote anterior",async()=>{
  const {promise,resolve}=Promise.withResolvers();
  let stored="[]";
  const seen=[];
  const q=new ReportQueue(async batch=>{
    seen.push(...batch);await promise;
    return batch.map(({id,result})=>({id,result}));
  },{getItem:()=>stored,setItem:(_,v)=>{stored=v;}});
  try{
    const first=operationEvent(),changed=operationEvent(),last=operationEvent();
    q.push(first);q.push(changed);
    changed.name="PRIVADO";
    q.push(last);
    assert.doesNotMatch(stored,/PRIVADO/);
    resolve();await tick();
    assert.deepEqual(seen,[first,last]);
    assert.equal(stored,"[]");
  }finally{resolve();q.stop();}
});

test("varios cuadros conservan todas las muestras PCM en orden y con signo, sin copiar los bordes",async()=>{
  const frame=controlFrame(),signed=new Int16Array([100,-100]);
  const frames=[signed,frame.subarray(1),signed.subarray(1)];
  const count=frames.reduce((sum,next)=>sum+next.length,0);
  const wav=recoveryWave(frames,count);
  const bytes=new DataView(await wav.arrayBuffer());
  assert.equal(bytes.byteLength,count*2+44);
  assert.equal(bytes.getUint32(40,true),count*2);
  let offset=44;
  for(const part of frames)for(const sample of part){assert.equal(bytes.getInt16(offset,true),sample);offset+=2;}
  assert.throws(()=>recoveryWave(frames,count-1),RangeError);
});

test("el eco solo usa los últimos 160 ms y se elimina al interrumpir o recibir audio inválido",()=>{
  const tone=controlTone(),delayed=tone.map(x=>x*.3);
  const next=tone.map((x,i)=>x*Math.cos(i));
  const quiet=new Float32Array(tone.length);
  for(const rate of [16000,44100,48000]){
    const echo=new OutputEcho();
    echo.sample(quiet,tone,rate);
    assert.equal(echo.sample(delayed,next,rate),true);
    for(let i=0;i<Math.ceil(.16*rate/1024);i++)echo.sample(quiet,next,rate);
    assert.equal(echo.sample(delayed,next,rate),false);
    echo.sample(quiet,tone,rate);
    echo.sample(quiet,next.subarray(1),rate);
    assert.equal(echo.sample(delayed,next,rate),false);
    echo.sample(quiet,tone,rate);echo.clear();
    assert.equal(echo.sample(delayed,next,rate),false);
  }
});

test("lote sin acuse exacto, reemplazo en curso y respuesta tardía mantienen la identidad del desenlace",async()=>{
  for(const delivered of [true,false]){
    const {promise,resolve}=Promise.withResolvers();
    const first=operationEvent({result:"running"}),last={...first,result:"verified"};
    const sent=[];
    let stored="[]";
    const q=new ReportQueue(async batch=>{
      sent.push(batch);
      if(batch.includes(first)){
        await promise;
        if(!delivered)return false;
      }
      return batch.map(({id,result})=>({id,result}));
    },{getItem:()=>stored,setItem:(_,v)=>{stored=v;}});
    try{
      q.push(first);q.push(last);resolve();
      await tick();
      assert.equal(await operationReceipt(first),delivered);
      if(!delivered){
        assert.deepEqual(JSON.parse(stored),[last]);
        await q.flush();
      }
      assert.equal(await operationReceipt(last),true);
      assert.deepEqual(sent,[[first],[last]]);
      assert.equal(stored,"[]");
    }finally{q.stop();}
  }
});

test("el reenvío respeta el máximo de seis eventos por lote y excluye registros vencidos",async t=>{
  t.mock.timers.enable({apis:["Date"],now:Date.now()});
  const {promise,resolve}=Promise.withResolvers();
  const batches=[];
  const q=new ReportQueue(async batch=>{
    batches.push(batch);
    await promise;
    return batch.map(({id,result})=>({id,result}));
  });
  try{
    const first=operationEvent(),stale=operationEvent();
    q.push(first);q.push(stale);
    t.mock.timers.tick(2*86400000);
    const rest=Array.from({length:7},()=>operationEvent());
    for(const item of rest)q.push(item);
    resolve();await tick();
    assert.equal(await operationReceipt(stale),false);
    assert.deepEqual(batches,[[first],rest.slice(0,6),rest.slice(6)]);
  }finally{resolve();q.stop();}
});
