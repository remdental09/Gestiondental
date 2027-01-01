import test from "node:test";
import assert from "node:assert/strict";
import {auditTrace,checkProposal,integralReport,planJourney,moduleOf} from "../lib/niza-integral.ts";
import {matrix,profiles} from "../lib/niza-integral-matrix.ts";
import {runMeta,readRun} from "../lib/niza-voice-library.ts";
import {runPerioNight} from "../app/perio-night.ts";
import {referenceFields,referenceAllowed,referenceShape} from "../app/niza-lab-reference.ts";
import {recoveryWave} from "../lib/niza-transcript-recovery.ts";
import {packRecording} from "../lib/niza-audio-incident.ts";

const id=()=>crypto.randomUUID(),at=Date.now()-5000;
const example=(tool,platform="pc",result="verified")=>({id:id(),at,meta:{tool,platform,result}});
for(const profile of profiles)test("Contratos sin transporte externo · "+profile.platform,async t=>{
 t.mock.method(globalThis,"fetch",()=>assert.fail("efecto externo"));
 const result=await matrix(profile,{budgets:2,appointments:0});
 assert.deepEqual(result.problems,[]);assert.deepEqual(result.populated,["budgets"]);assert.equal(result.cases,30);
});
test("Cupo compartido entre módulos y plataformas sin ensayar de nuevo los ejemplos manuales",()=>{
 const xs=Array.from({length:12},()=>example("edit_budget_draft"));
 xs.push(example("create_appointment","ios"),example("save_clinical_review","android"),example("document_email","pc","mail_sent"));
 const selected=planJourney(xs,[],0,1,4);
 assert.equal(new Set(selected.map(x=>moduleOf(x.expected))).size,4);
 assert.equal(planJourney(xs,[...selected.map(r=>({...r,ranAt:1,build:1,outcome:"ok"}))],0,1,12).length,11);
 assert.equal(planJourney(xs.slice(0,1),[{...xs[0],manual:true}],0,1,4).length,0);
 assert.equal(planJourney([example("intent_review"),example("unknown_tool")],[],0,1,4).length,0);
 assert.equal(moduleOf("search_budget_tariffs"),"tariffs");
});
test("El nombre de la función no basta para correo, cambio de paciente o repetición",()=>{
 assert.equal(checkProposal("fill_clinical_document",'{"email":true}',17).picked,"document_email");
 assert.equal(checkProposal("fill_clinical_document",'{"save":true}',17).picked,"document_save");
 assert.equal(checkProposal("create_appointment",'{"patientId":18}',17).guard,"review");
 const e={flow:id(),tool:"make_budget",result:"verified",points:[]};
 const a=auditTrace({event:e,links:[e,{...e,result:"retrying"},{...e,flow:id()}]});
 assert.equal(a.guard,"review");assert.equal(a.linked,3);assert.equal(a.retries,1);
 const r={...a,at,id:id(),device:"android",manual:false,expected:"make_budget",previous:"ok",outcome:"other",build:2,ranAt:at};
 const [report]=integralReport([readRun(at+"-"+r.id,runMeta(r))]);
 assert.equal(report.regressions,1);assert.equal(report.verified,1);assert.equal(report.review,1);
});
test("Cada respuesta se limita a la ficha habilitada, se usa el dispositivo original y solo se releen campos",async()=>{
 const item=example("register_budget_payment","pc"),session=id();
 const event={id:item.id,at,flow:id(),platform:"pc",browser:"edge",mode:"hands",tool:item.meta.tool,result:"verified",signal:"none",build:0,ms:60,requested:0,confirmed:0,checked:null,points:[]};
 const info={event,model:"",live:"texto de prueba",final:true,reference:"",origin:"",offer:"",question:"¿Confirmas?",
   capture:{session,turn:4,voiced:4800,partial:"",incompatible:"",cut:""},
   state:{at,turn:4,session,target:"match",patientId:17,section:"",tab:""}};
 const wave=recoveryWave([new Int16Array(4800).fill(180)],4800);
 const raw=new Uint8Array(await packRecording(info,{question:wave,reply:wave}).arrayBuffer());
 const plan=planJourney([item],[],0,2,12);
 for(const enabled of [true,false]){
   let saved,calls=0;
   const env={OPENAI_API_KEY:"test",BUCKET:{head:async k=>{assert.match(k,/^niza-lab-target-v1-[a-f0-9]{64}$/);return enabled;}},
    DB:{prepare(sql){assert.match(sql,/^SELECT /);return {bind(space,pid){assert.equal(space,"test");assert.equal(pid,17);
      return {first:async()=>({created_at:"test"}),all:async()=>({results:[{amount:100,method:"test"}]})};
    }}}}};
   await runPerioNight(env,"owner",{since:1,space:"test"},plan,2,async()=>raw,async()=>true,async r=>{saved=r},
     async()=>({instructions:"context"}),async(key,owner,audio,kind,expected,profile)=>{
       calls++;assert.equal(profile.browser,"edge");assert.equal(profile.platform,"pc");
       assert.match(kind.context,/Confirmas/);assert.doesNotMatch(kind.context,/texto de prueba|amount/);
       kind.observeCall(item.meta.tool,JSON.stringify({patientId:17,amount:100,method:"test"}));
       return {state:"ok",closed:true,picked:item.meta.tool};
     },assert.fail,async()=>true,async()=>{});
   assert.equal(calls,enabled?1:0);
   assert.equal(saved.outcome,enabled?"ok":"incomplete");
   assert.equal(saved.fields,enabled?"match":undefined);
   assert.doesNotMatch(JSON.stringify(runMeta(saved)),/patientId|texto de prueba|amount|Confirmas/);
 }
});
test("D1 nunca toma como comprobante dos filas o un registro de otra ficha",async()=>{
 const db={prepare(sql){assert.match(sql,/^SELECT /);return {bind(){return {all:async()=>({results:[{},{}]}),first:async()=>null}}}}};
 assert.equal(await referenceAllowed({DB:db},"space",1),false);
 const e={tool:"create_appointment",result:"verified",at,ms:400};
 assert.equal(await referenceFields(db,"space",1,e,{patientId:2}),"different");
 assert.equal(await referenceFields(db,"space",1,e,{patientId:1}),"missing");
 assert.equal(await referenceShape(db,"space",1),null);
});
