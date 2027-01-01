import test from "node:test";
import assert from "node:assert/strict";
import {guideStart,guideHear} from "../lib/dictation/perio-guide.ts";
import {packRecording,readRecording} from "../lib/niza-audio-incident.ts";
import {recoveryWave} from "../lib/niza-transcript-recovery.ts";
import {planPerio,newJourney} from "../lib/perio-replay.ts";
import {runPerioNight} from "../app/perio-night.ts";
import {runMeta,readRun,pickForNight} from "../lib/niza-voice-library.ts";

const id=()=>crypto.randomUUID(),flow=id(),session=id(),since=Date.now()-90000;
const wave=recoveryWave([new Int16Array(4800).fill(250)],4800);
function fixture(platform,turn=1){
 const pc=platform==="pc";
 const event={platform,id:id(),flow,at:since+turn*1000,build:0,browser:platform==="ios"?"safari":"chrome",mode:pc?"screen":"hands",tool:pc?"audio_route_check":"save_periodontal_exam",result:pc?"read":turn===1?"waiting":"verified",signal:"none",ms:0,requested:0,confirmed:0,checked:null,points:pc?[{stage:"audio_perio_sample",code:"ok",ms:0}]:[]};
 const before=guideStart({},"",16,true).state;
 const out=guideHear(before,"dos");
 const guide={before,numbering:"chile",expected:JSON.stringify([out.apply,out.records,out.markedAbsent,out.state])};
 const info={event,model:"",live:pc?"dos":"respuesta"+turn,final:true,reference:"",origin:"",offer:"",question:pc?"":"¿Continuar?",...(pc?{guide}:{state:{at:event.at,session,turn,target:"match",patientId:17,section:"",tab:""},capture:{session,turn,voiced:4800,partial:"",incompatible:"",cut:""}})};
 const entry={at:event.at,id:event.id,meta:{platform,tool:event.tool,result:event.result,...(pc?{guide:"1",review:"1"}:{reply:"1"})}};
 const run=planPerio([entry],[],since,1,6)[0];
 return {entry,run,info,clips:pc?{order:wave}:{reply:wave,question:wave}};
}
async function execute(items,active=async()=>true,words="dos"){
 const saved=[],calls=[],raw=new Map();
 for(const x of items){
   const bytes=new Uint8Array(await packRecording(x.info,x.clips).arrayBuffer());
   assert.ok(readRecording(bytes,Date.now(),true));raw.set(x.run.id,bytes);
 }
 const n=await runPerioNight({OPENAI_API_KEY:"test",BUCKET:{head:async()=>true},
   DB:{prepare:()=>({bind:()=>({first:async()=>({created_at:"test"}),all:async()=>({results:[]})})})}},"owner",{since,space:"test"},items.map(x=>x.run),2,async r=>raw.get(r.id),active,async r=>saved.push(r),
 async(_,platform)=>({instructions:platform}),async(_key,_owner,pcm,kind,_expected,profile)=>{
   assert.equal(pcm.length,14400);assert.ok(kind.instructions.startsWith(profile.platform));
   calls.push([profile.platform,JSON.parse(kind.context)]);return {state:"ok",picked:"save_periodontal_exam",closed:true};
 },async clip=>{assert.equal(clip.size,wave.size);return {text:words}},async()=>true,async()=>{});
 return {saved,calls,n};
}
test("PC, Android e iPhone reproducen PCM sin ejecutar acciones y comparan por versión",async()=>{
 const xs=[fixture("pc"),fixture("android"),fixture("ios"),fixture("ios",2)];
 xs[2].info.final=false;xs[2].info.live="fragmento";
 xs[2].info.reference="recuperado";
 const {saved,calls,n}=await execute(xs);
 assert.equal(n,4);assert.deepEqual(saved.map(r=>r.outcome),["ok","ok","ok","ok"]);
 assert.equal(calls[1][1].previous,"");assert.match(calls[2][1].previous,/recuperado/);assert.doesNotMatch(calls[2][1].previous,/fragmento/);
 for(const r of saved){
   const m=runMeta(r);assert.equal(readRun(r.at+"-"+r.id,m).perio,r.perio);
   assert.doesNotMatch(JSON.stringify(m),/respuesta|Continuar|depth|before/);
 }
 assert.equal(planPerio(xs.map(x=>x.entry),saved,since,2,6).length,0);
 assert.equal(pickForNight(saved,3,12).length,0);
 xs[0].run=saved[0];
 const changed=(await execute(xs.slice(0,1),async()=>true,"tres")).saved[0];
 assert.equal(changed.previous,"ok");assert.equal(changed.outcome,"other");
});
test("Turnos repetidos, sin pregunta, incompatibles o con cambio de ficha quedan fuera",async()=>{
 const a=fixture("ios"),b=fixture("ios"),c=fixture("android"),d=fixture("android",2);
 c.info.question="";d.info.capture.cut="overlap";
 const {saved,n}=await execute([a,b,c,d]);assert.equal(n,1);
 assert.deepEqual(saved.slice(1).map(x=>x.outcome),Array(3).fill("incomplete"));
 a.info.state={target:"different"};
 assert.equal((await newJourney()(a,a.run,assert.fail,assert.fail)).outcome,"incomplete");
});
test("Revocar permiso antes del envío impide llamadas y resultados",async()=>{
 let count=0;const x=fixture("pc");
 const {saved,n}=await execute([x],async()=>++count===1);assert.equal(n,0);assert.equal(saved.length,0);
 assert.equal(planPerio([x.entry],[],Date.now(),1,6).length,0);
 delete x.entry.meta.guide;assert.equal(planPerio([x.entry],[],since,1,6).length,0);
});

test("Contrasta el contenido sin depender del orden de claves ni completar datos omitidos",async()=>{
 const {compareFields}=await import("../app/perio-night.ts");
 const site={depth:2,margin:0,bleeding:false,suppuration:false};
 const exam={teeth:{16:{sites:{MV:site}}}};
 assert.equal(compareFields(exam,{confirmed:true,...exam}),"match");
 assert.equal(compareFields(exam,{teeth:{16:{sites:{MV:{...site,depth:3}}}}}),"different");
 assert.equal(compareFields(exam,{teeth:{}}),"missing");
});

test("Solo una lectura de la ficha identificada, sin enviar sus valores al proveedor",async()=>{
 const x=fixture("ios",2);
 x.info.state={at:x.run.at,turn:2,session,target:"match",section:"",tab:"",patientId:9};
 const snapshot={teeth:{16:{sites:{MV:{depth:2,margin:0,bleeding:false,suppuration:false}}}}};
 const raw=new Uint8Array(await packRecording(x.info,x.clips).arrayBuffer());
 for(const count of [0,1,2]){
   let reads=0,result;
   const DB={prepare(sql){
     if(sql.startsWith("SELECT created_at"))return {bind:()=>({first:async()=>({created_at:"fixture"})})};
     assert.match(sql,/^SELECT teeth FROM periodontal_exams WHERE owner_id=\? AND patient_id=\?/);
     return {bind(space,target){assert.equal(space,"workspace");assert.equal(target,9);
       return {all:async()=>{reads++;return {results:Array(count).fill({teeth:JSON.stringify(snapshot)})}}};
     }};
   }};
   await runPerioNight({DB,BUCKET:{head:async()=>({})},OPENAI_API_KEY:"test"},"owner",{since,space:"workspace"},[x.run],2,async()=>raw,async()=>true,async r=>{result=r},
    async()=>({instructions:"test"}),async(_key,_owner,_pcm,kind)=>{
      assert.equal(reads,0);assert.doesNotMatch(kind.instructions,/bleeding/);
      kind.observeCall("save_periodontal_exam",JSON.stringify(snapshot));
      return {state:"ok",picked:"save_periodontal_exam",closed:true};
    },assert.fail,async()=>true,async()=>{});
   assert.equal(reads,1);assert.equal(result.fields,count===1?"match":"missing");
   assert.doesNotMatch(JSON.stringify(result),/bleeding|patientId/);
 }
});

test("Sin vínculo de ficha no se procesa la respuesta periodontal móvil",async()=>{
 const x=fixture("ios");delete x.info.state;
 const {n,saved}=await execute([x]);assert.equal(n,0);assert.equal(saved[0].outcome,"incomplete");
});
