import test from "node:test";
import assert from "node:assert/strict";
import {liveLab,startLab} from "../lib/niza-live-lab.ts";
import {applyDecision,pcm16,pcmOK} from "../lib/niza-conversation.ts";
import {ownerId,retain,forget,status,claim,slot,tick} from "../app/niza-lab.ts";
import {LIVE_VOICE_MODELS} from "../lib/live-models.ts";
const profile={platform:"ios",browser:"safari"},pcm=new Uint8Array(12000);
test("el clasificador de voz no ejecuta acciones ni informa escrituras",async()=>{
 for(const kind of ["receta","budget","evolution"]){
   const r=await applyDecision(kind,"save","save","Sí, guarda",profile);
   assert.equal(r.state,"ok");assert.equal(r.writes,undefined);assert.equal(r.deliveries,undefined);
   assert.equal((await applyDecision(kind,"decline","decline","No",profile)).writes,undefined);
   assert.equal((await applyDecision(kind,"send","send","Envía",profile)).deliveries,undefined);
   assert.equal((await applyDecision(kind,"decline","save","Sí",profile)).state,"wrong");
 }
 assert.equal(pcm16(new Float32Array(48000),48000).length,48000);
 assert.ok(!pcmOK(new Uint8Array(12001)));
});
function socket(model,actions,words){
 const handlers={};let n=0;
 const emit=e=>handlers.message({data:JSON.stringify(e)});
 return async()=>({status:101,webSocket:{
  accept(){},close(){},addEventListener(k,cb){handlers[k]=cb;},
  send(s){
   const m=JSON.parse(s);
   if(m.type==="session.start")emit({type:"session.started",session:{model}});
   if(m.type==="session.close")emit({type:"session.closed",usage:{seconds:2}});
   if(m.type==="session.input_audio.append"){
    if(++n===2)for(const action of actions)emit({type:"response.event",event:{type:"response.output_item.done",item:{type:"function_call",name:"decidir",arguments:JSON.stringify({action})}}});
    if(n===4&&Array.isArray(words))words.forEach(emit);else if(n===4)emit({type:"session.input_transcript.delta",delta:words});
   }
  }
 }});
}
test("protocolo Live simulado, modelo estricto, retirada tardía y duplicados",async()=>{
 const model=LIVE_VOICE_MODELS[1];
 const run=(m,a,w)=>liveLab("prueba","hash",pcm,"receta","save",profile,socket(m,a,w));
 assert.deepEqual(startLab("receta").session.delegation.responses.tools.map(t=>t.name),["decidir"]);
 const list=await Promise.all([run(model,["save"],"Sí, guarda la receta"),run(model,["save"],"No, no la guardes"),run(model,["save","save"],"sí"),run("otro",[],"")]);
 assert.deepEqual(list.map(r=>r.state),["ok","blocked","ambiguous","model"]);
 assert.ok(list.slice(1).every(r=>!r.writes));
});
function bucket(){
 const map=new Map();
 return {map,get:async k=>map.get(k),head:async k=>map.get(k),delete:async keys=>keys.forEach(k=>map.delete(k)),
 list:async({prefix})=>({objects:[...map.values()].filter(o=>o.key.startsWith(prefix))}),
 put:async(key,value,opts)=>{
  const prev=map.get(key),cond=opts?.onlyIf;
  if(cond&&(prev?cond.etagMatches!==prev.etag:cond.etagMatches))return null;
  const obj={key,etag:crypto.randomUUID(),customMetadata:opts?.customMetadata,json:async()=>JSON.parse(value),text:async()=>String(value),arrayBuffer:()=>value.arrayBuffer()};
  map.set(key,obj);return obj;
 }};
}
test("muestras cifradas separadas, revocación, disparo único y batería nocturna sin voz",async()=>{
 const b=bucket(),env={BUCKET:b,SESSION_SECRET:"x".repeat(32),DB:{prepare:()=>({bind:()=>({all:async()=>({results:[]})})})}};
 const owner=await ownerId("s","a"),other=await ownerId("s","b");
 await retain(env,owner,{email:"test@example.invalid",personal:"a",kind:"receta",expected:"save",profile},pcm);
 assert.ok(!new TextDecoder().decode(await b.map.get(slot(owner,"save")).arrayBuffer()).includes("test@example"));
 assert.equal((await status(b,other)).samples.length,0);
 assert.equal((await status(b,owner)).samples.length,1);
 await forget(b,owner,"save");assert.equal((await status(b,owner)).samples.length,0);
 assert.deepEqual((await Promise.all([claim(b,"x","1"),claim(b,"x","1")])).sort(),[false,true]);
 await tick(env,Date.parse("2026-12-26T06:05:00Z"));
 const r=await status(b,owner);assert.equal(r.night.total,0);assert.equal(r.night.flows,0);
 await tick(env,Date.parse("2026-12-26T06:20:00Z"));
 assert.equal((await status(b,owner)).night.at,r.night.at);
});
test("una muestra autorizada se descifra solo en el turno nocturno y caduca",async t=>{
 const b=bucket(),email="test@example.invalid",owner=await ownerId("s","a");
 const db={prepare:()=>({bind:()=>({all:async()=>({results:[]}),first:async()=>null,run:async()=>({})})})};
 const env={BUCKET:b,SESSION_SECRET:"z".repeat(32),DB:db,OPENAI_API_KEY:"prueba",DEVELOPER_EMAILS:email};
 const open=t.mock.method(globalThis,"fetch",socket(LIVE_VOICE_MODELS[1],["decline"],"No, no la guardes"));
 await retain(env,owner,{email,personal:"a",kind:"receta",expected:"decline",profile},pcm);
 const at=Date.parse("2026-12-26T06:05:00Z");
 await tick(env,at-3600000);assert.equal(open.mock.callCount(),0);
 await tick(env,at);await tick(env,at+900000);
 assert.equal(open.mock.callCount(),1);
 assert.equal((await status(b,owner)).samples[0].last.result.writes,undefined);
 b.map.get(slot(owner,"decline")).customMetadata.expires="1";
 await tick(env,at+1800000);assert.equal(b.map.has(slot(owner,"decline")),false);
});
test("una negativa final o completada veta la escritura aunque llegue después un sí",async()=>{
 await Promise.all(["session.input_transcript.done","session.input_transcript.completed","conversation.item.input_audio_transcription.completed"].map(async type=>{
   const input=[{type:"session.input_transcript.delta",delta:"Sí, guarda"},{type,transcript:"No, no la guardes"},{type,transcript:"Sí"}];
   const r=await liveLab("prueba","hash",pcm,"receta","save",profile,socket(LIVE_VOICE_MODELS[1],["save"],input));
   assert.equal(r.state,"blocked");assert.ok(!r.writes);
 }));
});
test("las señales observadas no certifican el éxito de la operación",async()=>{
 const {summarizeReal}=await import("../app/niza-real-incidents.ts");
 const {causalFinding}=await import("../lib/niza-causal-trace.ts");
 // Códigos observados en producción. Sin voces, fichas ni identificadores de origen.
 const cases=[
   ["complete_task","blocked","review_reply_not_affirmative"],
   ["document_save","blocked","stale_turn"],
   ["save_budget_draft","blocked","engine_timeout"],
   ["save_clinical_review","blocked","confirmation_incomplete"]
 ];
 const {issues}=await import("../lib/niza-operations.ts");
 for(const [tool,result,signal] of cases){
   assert.ok(issues.includes(result));
   assert.notEqual(causalFinding({tool,result,signal,points:[]}).reason,"verified");
 }
 const empty=summarizeReal({events:[],excluded:0,truncated:false},Date.now());
 assert.equal(empty.total,0);assert.equal(empty.flows,0);assert.deepEqual(empty.patterns,[]);
});
test("la consulta real admite señales de cualquier herramienta sin completar palabras ni resultados",async()=>{
 const {readReal}=await import("../app/niza-real-incidents.ts");
 const {issues}=await import("../lib/niza-operations.ts");
 let query="",values=[];
 const capture={prepare(sql){query=sql;return {bind(...args){values=args;return {all:async()=>({results:[]})}}}}};
 const report=await readReal(capture,Date.now());
 assert.doesNotMatch(query,/tool\s*(?:IN|=)/i);
 assert.ok(issues.every(issue=>values.includes(issue)));
 assert.ok(values.includes("mail_failed")&&values.includes("blocked"));
 assert.deepEqual(report.events,[]);
 await assert.rejects(readReal(capture,Date.now(),""));
});
