import {test} from "node:test";
import assert from "node:assert/strict";
import {packRecording,readRecording} from "../lib/niza-audio-incident.ts";
import {compareJourneys,targets,compareDecision} from "../lib/niza-journey-comparison.ts";
import {recoveryWave} from "../lib/niza-transcript-recovery.ts";

const wave=recoveryWave([new Int16Array(4800).fill(200)],4800);
async function sample(turn,reply=false,cut=""){
 const at=Date.now()-100000+turn*1000,session=crypto.randomUUID();
 const event={id:crypto.randomUUID(),flow:targets[turn%2],at,mode:"screen",platform:"pc",browser:"edge",build:0,
   tool:"make_budget",result:"ready",signal:"none",ms:0,requested:0,confirmed:0,checked:null,points:[]};
 const info={event,live:"texto confidencial",final:true,model:"",reference:"",origin:"",offer:"",question:reply?"¿Continuar?":"",
   state:{at,session,turn,target:"match",patientId:2,section:"",tab:"",draftId:"draft"},
   capture:{session,turn,voiced:4800,partial:"",incompatible:"",cut}};
 const bytes=new Uint8Array(await packRecording(info,reply?{question:wave,reply:wave}:{order:wave}).arrayBuffer());
 assert.ok(readRecording(bytes,Date.now(),true));
 return {event,bytes};
}
test("Los dos motores reciben una sola decisión de voz, con orden temporal y sin efectos",async()=>{
 const xs=await Promise.all([sample(1),sample(2,true),sample(3,false,"overlap")]);
 const events=xs.map(x=>x.event),calls=[];
 const r=await compareJourneys([...events,events[0]].reverse(),events,0,{
  active:async()=>true,open:async e=>xs.find(x=>x.event.id===e.id).bytes,
  send:async(rec,pcm,q)=>{
    calls.push(q);assert.equal(pcm.length,14400);
    return {name:"show_budget_draft",args:"{}",words:"Muéstrame el borrador"};
  }
 },12);
 assert.deepEqual(calls,["","¿Continuar?"]);
 assert.deepEqual(r.rows.map(x=>x.status),["compared","compared","review"]);
 assert.equal(r.rows[0].draft,"added");
 assert.doesNotMatch(JSON.stringify(r),/confidencial|Continuar|Muéstrame|patientId|draftId/);
 const before=readRecording(xs[0].bytes,Date.now(),true);
 assert.equal(compareDecision(before,{name:"make_budget",args:"{}",words:"Ármame un presupuesto"}).resume,"added");
 assert.equal(compareDecision(before,{name:"make_budget",args:"{}",words:""}).resume,"unknown");
});
test("Otra ficha, otro flujo, permiso revocado o fecha distinta impiden reproducir",async()=>{
 const x=await sample(1),e=x.event;
 const h={open:async()=>x.bytes,active:async()=>true,send:assert.fail};
 for(const other of [{...e,flow:crypto.randomUUID()},{...e,at:e.at+1},{...e,tool:"mark_teeth"}])
   assert.equal((await compareJourneys([other],[e],0,h,12)).sent,0);
 assert.equal(await compareJourneys([e],[e],0,{...h,active:async()=>false},12),undefined);
 assert.equal((await compareJourneys([e],[e],e.at+1,h,12)).sent,0);
 const rec=readRecording(x.bytes,Date.now(),true);
 const {sizes,...info}=rec.info;
 info.state.target="different";delete info.state.patientId;
 const bytes=new Uint8Array(await packRecording(info,rec.clips).arrayBuffer());
 assert.equal((await compareJourneys([e],[e],0,{...h,open:async()=>bytes},12)).sent,0);
});

import {liveLab} from "../lib/niza-live-lab.ts";
test("El comparador conserva el cierre tardío, transmite el segmento completo y no devuelve acciones",async()=>{
 const events={},sent=[],decisions=[];
 const emit=m=>events.message({data:JSON.stringify(m)});
 const socket={accept(){},close(){},addEventListener(n,f){events[n]=f;},send(raw){
  const m=JSON.parse(raw);sent.push(m.type);
  if(m.type==="session.start")queueMicrotask(()=>emit({type:"session.started",session:{model:"gpt-live-1.2"}}));
  if(m.type==="session.input_audio.append"&&sent.length===2)queueMicrotask(()=>{
   emit({type:"session.input_transcript.delta",delta:"inicio"});
   emit({type:"response.output_item.done",item:{type:"function_call",name:"mark_teeth",arguments:"{}"}});
   emit({type:"session.input_transcript.done",transcript:"corrección"});
  });
  if(m.type==="session.close")queueMicrotask(()=>emit({type:"session.closed",session:{model:"gpt-live-1.2"}}));
 }};
 const kind={instructions:"",intelligence:{model:"test"},tools:[{name:"mark_teeth"}],observeDecision:(...x)=>decisions.push(x)};
 const result=await liveLab("test","test",new Uint8Array(9600),kind,null,{platform:"pc",browser:"edge"},async()=>({status:101,webSocket:socket}));
 assert.equal(result.closed,true);assert.equal(sent.filter(x=>x==="session.input_audio.append").length,17);
 assert.deepEqual([...new Set(sent)],["session.start","session.input_audio.append","session.close"]);
 assert.deepEqual(decisions,[["mark_teeth","{}","corrección","inicio",false,false]]);
});

import {libraryOwner,libraryVault,readExamples,syncExamples} from "../app/niza-replay.ts";
test("Consultar y descifrar una grabación no sincroniza, ni siquiera con ejemplos pendientes",async()=>{
 const objects=new Map(),writes=[];
 const bucket={
  async put(key,value,opts){
    writes.push(key);
    const blob=new Blob([value]);
    objects.set(key,{key,customMetadata:opts?.customMetadata,arrayBuffer:()=>blob.arrayBuffer()});return true;
  },
  get:async key=>objects.get(key),
  list:async({prefix})=>({objects:[...objects.values()].filter(o=>o.key.startsWith(prefix))}),
  delete:assert.fail
 };
 const secret=crypto.randomUUID(),owner=await libraryOwner("local");
 const vault=await libraryVault({BUCKET:bucket,SESSION_SECRET:secret},owner);
 const {event,bytes}=await sample(1);
 assert.ok(await vault.store(event,bytes,Date.now(),{tool:event.tool,result:event.result,platform:"pc",reply:"0"}));
 writes.length=0;
 const data=await readExamples(bucket,owner,vault);
 assert.equal(data.pending.length,1);
 assert.equal(data.runs[0].expected,event.tool);
 assert.deepEqual(await vault.open(data.entries[0]),bytes);
 const other=await libraryVault({BUCKET:bucket,SESSION_SECRET:secret},await libraryOwner("other"));
 assert.equal(await other.open(event),null);
 assert.deepEqual(writes,[]);
 await syncExamples(bucket,owner,vault);
 assert.equal(writes.length,1);
 assert.equal((await readExamples(bucket,owner,vault)).pending.length,0);
 assert.equal(writes.length,1);
});
