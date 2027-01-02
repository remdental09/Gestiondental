import {controlFrame} from "./fixtures/niza-resources.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {IncidentCapture,uploadIncident} from "../lib/niza-audio-capture.ts";
import {audioRetention,consentWindow,readRecording,packRecording,compareIncident,needsEvidence} from "../lib/niza-audio-incident.ts";
import {recoveryWave} from "../lib/niza-transcript-recovery.ts";
import {incidentVault,purgeVoiceIncidents} from "../lib/niza-audio-vault.ts";
import {ClinicalMonitor} from "../lib/niza-operation-client.ts";
import {learningReport} from "../lib/niza-learning.ts";
import {proposals} from "../scripts/niza-triage.mjs";

const frame=controlFrame();
const wave=recoveryWave([frame],frame.length);
const toBytes=async blob=>new Uint8Array(await blob.arrayBuffer());
const event=(overrides={})=>({id:crypto.randomUUID(),flow:crypto.randomUUID(),at:Date.now(),build:Date.now()-1000,platform:"ios",
  browser:"safari",mode:"hands",tool:"save_clinical_review",result:"blocked",signal:"context",ms:1000,
  requested:0,confirmed:0,checked:null,points:[{stage:"confirmation_incomplete",code:"blocked",ms:2}],...overrides});
const data={model:"gpt-live-1.2",live:"Sí",final:false,reference:"Sí, guárdala",origin:"",question:"",offer:"",event:event()};
function harness(t){
  const sent=[],state={scope:"A",question:undefined};
  const cap=new IncidentCapture(Date.now()+30000,()=>state.scope,()=>state.question,async(e,body)=>{sent.push(body);return true;},()=>{});
  t.after(()=>cap.stop());cap.model=data.model;
  const say=(id,text,final=true)=>{cap.frame(frame,true,true);cap.words(id,text,final);};
  return {sent,state,cap,say};
}
test("almacena solo atascos de voz, nunca éxito, cancelación, texto ni la mera espera",()=>{
  for(const result of ["verified","cancelled","waiting","running","ready","intent_met","intent_unclear"])
    assert.equal(needsEvidence(event({result,points:[]})),false);
  for(const signal of ["human_stop","record_stop","closed"])assert.equal(needsEvidence(event({signal})),false);
  assert.equal(needsEvidence(event({mode:"text"})),false);
  assert.ok(needsEvidence(event({tool:"intent_review",result:"intent_unclear",points:[{stage:"voice_partial",code:"ok",ms:1}]})));
  assert.ok(needsEvidence(event({result:"waiting"})));
  assert.ok(!needsEvidence(event({result:"verified"})));
  assert.ok(!needsEvidence(event({result:"intent_unclear",points:[{stage:"voice_partial"},{stage:"asked_data"}]})));
});
test("orden, pregunta y respuesta aisladas, sin confundir el parcial con la segunda lectura",async t=>{
  const {sent,state,cap,say}=harness(t);
  say(1,"Prepara la prueba");state.question="q";cap.ask("q","¿Confirmas?",1);
  cap.remote(frame,true);cap.output("¿Guardo?",true);cap.ask("q","¿Confirmas?",1);
  say(2,"Sí",false);cap.words(2,"Sí, guárdala",true,true);
  cap.observe(data.event,2);cap.observe(data.event,2);cap.observe(event(),2);
  assert.equal(sent.length,1);
  const {info,clips}=readRecording(await toBytes(sent[0]));
  assert.deepEqual(Object.keys(clips),["order","question","reply"]);
  assert.equal(info.origin,"Prepara la prueba");assert.equal(info.question,"¿Guardo?");
  assert.equal(info.live,"Sí");assert.equal(info.final,false);assert.equal(info.reference,"Sí, guárdala");
  assert.ok(compareIncident(info).mismatch);assert.equal(compareIncident(info,"¡SÍ!").mismatch,false);
});
test("no usa audio mezclado, de otro turno, otra propuesta, otra ficha o tras apagar",async t=>{
  const {sent,state,cap,say}=harness(t);
  cap.frame(frame,true,false);cap.words(1,"mezcla",true);cap.observe(event(),1);
  say(2,"primera");state.question="q";cap.ask("q","¿Listo?",2);
  state.scope="B";cap.observe(event(),2);
  say(3,"segunda");state.question="q2";cap.ask("q2","¿Listo?",3);
  state.question="q3";say(4,"tercera");cap.observe(event(),55);cap.observe(event(),4);
  cap.stop();say(5,"final");cap.observe(event(),5);
  assert.equal(sent.length,1);
  const r=readRecording(await toBytes(sent[0]));
  assert.equal(r.info.live,"tercera");assert.equal(r.info.origin,"");assert.equal(r.clips.reply,undefined);
});
test("rechazo tardío conserva el turno exacto, sin voz ni texto en el informe agregado",async t=>{
  const {cap,sent,say}=harness(t);
  const events=[],monitor=new ClinicalMonitor(e=>events.push(e));
  monitor.observer=(e,id)=>cap.observe(e,id);
  say(1,"texto reservado");const m=monitor.begin("save_clinical_review","hands",performance.now(),()=>[],1,{},1);
  say(2,"otra orden");m.step("confirmation_incomplete","blocked");m.finish({blocked:true});
  monitor.stop("closed");
  const r=readRecording(await toBytes(sent[0]));
  assert.equal(r.info.live,"texto reservado");
  assert.doesNotMatch(JSON.stringify(events),/reservado|otra orden|RIFF/);
  const report=learningReport(events.map(e=>({...e,build:data.event.build})));
  assert.doesNotMatch(JSON.stringify(report),/reservado|otra orden|RIFF/);
  assert.ok(proposals(report).some(p=>p.test==="tests/niza-audio-incident.test.mjs"));
});
test("formato cerrado, recortes dañados, metadatos extra, operación ajena al objetivo y caducidad",async()=>{
  const pack=async(changes={},clips={order:wave})=>toBytes(packRecording({...data,...changes},clips));
  const ok=await pack();
  assert.ok(readRecording(ok));assert.equal(readRecording(ok.slice(0,-1)),null);
  assert.equal(readRecording(await pack({raw:"extra"})),null);
  assert.equal(readRecording(await pack({event:event({mode:"text"})})),null);
  assert.equal(readRecording(await pack({}, {question:wave})),null);
  assert.equal(readRecording(await pack({}, {order:new Blob(["RIFF"])})),null);
  assert.equal(readRecording(ok,data.event.at+audioRetention+1),null);
  ok[ok.length-wave.size]=0;assert.equal(readRecording(ok),null);
});
test("sin acuse exacto, vencido o revocado no intenta entregar la grabación",async()=>{
  const signal=AbortSignal.abort(),grant={until:Date.now()+60000};
  assert.equal(await uploadIncident(grant,undefined,wave,signal),false);
  assert.equal(await uploadIncident(grant,Promise.resolve(true),wave,signal),false);
});
test("cifrado autenticado por propietario, emisión temporal, borrado y separación de objetos",async()=>{
  const map=new Map(),bucket={
    async put(k,v,opts){assert.equal(opts.onlyIf.etagDoesNotMatch,"*");if(map.has(k))return null;map.set(k,v);return {};},
    async list({prefix}){return {objects:[...map.keys()].filter(k=>k.startsWith(prefix)).sort().map(key=>({key}))};},
    async get(k){const v=map.get(k);return v&&{arrayBuffer:()=>v.slice().buffer};},
    async delete(keys){for(const k of [keys].flat())map.delete(k);}
  };
  const now=Date.now(),secret=crypto.randomUUID(),e=event({at:now}),f=event({at:now+1000});
  const a=await incidentVault(bucket,secret,"a".repeat(64)),b=await incidentVault(bucket,secret,"b".repeat(64));
  const {grant}=await a.arm(now);
  assert.equal(await a.authorized(grant,now),now);assert.ok(!await b.authorized(grant,now));
  assert.ok(!await a.authorized(grant,now+consentWindow));
  const bytes=await toBytes(packRecording({...data,event:e},{order:wave}));
  assert.ok(await a.store(e,bytes,now));assert.ok(!await a.store(e,bytes,now));
  assert.ok(await a.store(f,bytes,now));assert.deepEqual(await a.open(e,now),bytes);
  assert.equal((await b.list(now)).entries.length,0);assert.equal(await b.open(e,now),null);
  const [first,second]=map.keys();assert.doesNotMatch(new TextDecoder().decode(map.get(first)),/RIFF|guárdala/);
  const orig=map.get(second);map.set(second,map.get(first));await assert.rejects(()=>a.open(f,now));map.set(second,orig);
  map.set("adjunto",bytes);assert.equal(await a.open(e,now+audioRetention),null);
  await purgeVoiceIncidents(bucket,now+audioRetention);
  assert.ok(!map.has(first));assert.ok(map.has(second));assert.ok(map.has("adjunto"));
  await a.remove(f,now);assert.ok(!map.has(second));
});
test("atasco sin cierre usa el acuse de inicio y se cancela ante el cierre",async t=>{
  const {cap,sent,say}=harness(t);
  const e=event({result:"running",at:Date.now()-180010});
  say(1,"prueba");cap.observe(e,1);cap.observe({...e,result:"verified"},1);
  await new Promise(r=>setTimeout(r,15));assert.equal(sent.length,0);
  cap.observe({...e,id:crypto.randomUUID()},1);
  await new Promise(r=>setTimeout(r,15));assert.equal(sent.length,1);
  assert.equal(readRecording(await toBytes(sent[0])).info.event.result,"stalled");
});
test("cambio de destino oculto y propuesta reemplazada no arrastran la voz previa",t=>{
  const {cap,sent,say,state}=harness(t);
  say(1,"prueba");cap.target(1,1);cap.target(1,2);cap.observe(event(),1);
  say(2,"otra");state.question="a";cap.ask("a","¿Confirmas?",2);
  cap.frame(frame,true,true);state.question="b";cap.unanswered("a",3);cap.observe(event(),3);
  assert.equal(sent.length,0);
});
test("una respuesta con otro destino no se adjunta a la pregunta pendiente",t=>{
  const {cap,sent,say,state}=harness(t);
  say(1,"primera");cap.target(1,1);state.question="a";cap.ask("a","¿Confirmas?",1);
  say(2,"sí");cap.target(2,2);cap.observe(event(),2);
  assert.equal(sent.length,0);
});
test("tras una pausa el audio conserva la rectificación del mismo turno y excluye la voz siguiente",async t=>{
  const {cap,sent,say}=harness(t);
  say(1,"Sí",false);
  cap.frame(new Int16Array(11200),false,true);
  cap.frame(new Int16Array(3200).fill(-450),true,true);
  cap.words(1,"Sí, no guardes",true);
  cap.frame(new Int16Array(3200).fill(800),true,true);cap.words(2,"otra orden",true);
  cap.observe(event(),1);
  const {info,clips}=readRecording(await toBytes(sent[0]));
  const samples=new Int16Array(await clips.order.arrayBuffer(),44);
  assert.equal(info.live,"Sí, no guardes");
  assert.equal(samples[0],400);assert.equal(samples.at(-1),-450);assert.ok(!samples.includes(800));
});
test("varias pausas respetan 35 s y mantienen la última palabra",async t=>{
  const {cap,sent}=harness(t);
  for(let i=1;i<=4;i++){
    cap.frame(new Int16Array(160000).fill(i),true,true);
    cap.words(1,"fragmento "+i,i===4);
    cap.frame(new Int16Array(11200),false,true);
  }
  cap.observe(event(),1);
  const {clips}=readRecording(await toBytes(sent[0]));
  assert.equal(clips.order.size,44+35*32000);
  assert.equal(new Int16Array(await clips.order.arrayBuffer(),44).at(-1),4);
});
test("un dictado de 25 s conserva su evidencia hasta los tres minutos de la operación aunque entren otros turnos",async t=>{
  t.mock.timers.enable({apis:["Date","setTimeout"],now:Date.now()});
  const sent=[];
  const cap=new IncidentCapture(Date.now()+consentWindow,()=>"A",()=>undefined,async(e,body)=>{sent.push(body);return true;},()=>{});
  try{
    cap.frame(frame,true,true);cap.words(1,"orden larga",false);
    t.mock.timers.tick(25000);cap.words(1,"orden larga completa",true);
    const call=event({result:"running"});
    cap.observe(call,1);
    for(let turn=2;turn<=5;turn++){cap.frame(frame,true,true);cap.words(turn,"otra orden",true);}
    t.mock.timers.tick(179999);assert.equal(sent.length,0);
    t.mock.timers.tick(1);assert.equal(sent.length,1);
    const {info}=readRecording(await toBytes(sent[0]));
    assert.equal(info.event.result,"stalled");assert.equal(info.event.id,call.id);assert.equal(info.live,"orden larga completa");
  }finally{cap.stop();t.mock.timers.reset();}
});

test("al unir fragmentos, el límite conserva exactamente las últimas 35 s entre cuadros",async t=>{
  const {cap,sent}=harness(t);
  for(let i=0;i<170;i++)cap.frame(frame,true,true);
  cap.words(1,"Sí",false);
  cap.frame(new Int16Array(11200),false,true);
  cap.frame(new Int16Array(3200).fill(-450),true,true);
  cap.frame(new Int16Array(3200).fill(-450),true,true);
  cap.words(1,"Sí, no guardes",true);
  cap.observe(event(),1);
  const {clips}=readRecording(await toBytes(sent[0]));
  const samples=new Int16Array(await clips.order.arrayBuffer(),44);
  assert.equal(samples.length,35*16000);
  assert.equal(samples[0],400);
  assert.equal(samples.at(-6401),0);
  assert.equal(samples.at(-6400),-450);
});
