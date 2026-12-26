import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {CausalJournal,causalFinding,causalReplay,channelCausalStage,validCausalTimeline} from "../lib/niza-causal-trace.ts";
import {runCausalLab} from "../lib/niza-causal-lab.ts";
import {ClinicalMonitor,technicalFailure} from "../lib/niza-operation-client.ts";
import {tools,validOperation} from "../lib/niza-operations.ts";
import {learningReport} from "../lib/niza-learning.ts";
import {proposals} from "../scripts/niza-triage.mjs";
import {recordOperations,flowHistory} from "../app/niza-operations-db.ts";
const marker=(events,dropped=0)=>({stage:"causal_trace",code:"ok",ms:0,timeline:{events,dropped}});
const build=Date.now()-5000;
const row=(overrides={})=>({id:crypto.randomUUID(),flow:crypto.randomUUID(),at:Date.now(),build,platform:"ios",browser:"safari",mode:"hands",
 tool:"mark_teeth",result:"blocked",signal:"context",ms:18000,requested:0,confirmed:0,checked:null,
 points:[{stage:"review_final_missing",code:"blocked",ms:0},marker([["partial",-200],["call_received",0],["call_partial",0],["queue_enter",10],["gate_partial",4500],["gate_block",4500],["final",6000],["result",6001]])],...overrides});
test("contrato cerrado: tiempos relativos, orden, truncamiento y sin contenido de voz",()=>{
 const j=new CausalJournal(1000);j.add("partial",500);j.add("call_received",1000);
 for(let i=0;i<50;i++){j.add("speech_start",1001+i*2);j.add("speech_stop",1002+i*2);}
 const result=j.snapshot();assert.ok(validCausalTimeline(result));assert.equal(result.events.length,24);assert.ok(result.dropped>0);
 assert.deepEqual(result.events[0],["partial",-500]);
 for(const invalid of [{events:[["private text",0]],dropped:0},{events:[["final",0,"private"]],dropped:0},{events:[["final",10],["partial",9]],dropped:0},{events:[["final",0]],dropped:0,patientId:123}]){
  assert.equal(validCausalTimeline(invalid),false);assert.equal(validOperation(row({points:[{...marker([]),timeline:invalid}]})),false);
 }
 assert.equal(channelCausalStage({type:"session.input_transcript.done",transcript:"PRIVATE"}),"final");
});
test("todos los nombres del catálogo comparten el mismo observador, también chat, sin copiar datos",()=>{
 const out=[],m=new ClinicalMonitor(e=>out.push({...e,build}),true);
 m.channelEvent("partial",performance.now());
 for(const name of Object.keys(tools)){
  const op=m.begin(name,"hands",performance.now(),()=>[],101,{patientName:"PRIVATE",patientId:101});
  op.causal("call_partial");op.causal("queue_enter");op.causal("gate_block");
  op.step("causal_final_required","blocked");op.finish({blocked:true,message:"PRIVATE"});
 }
 const chat=m.begin("mark_teeth","text",performance.now(),()=>[],101);
 chat.causal("call_final");chat.causal("gate_pass");chat.finish({saved:true,verified:true});
 assert.equal(out.length,Object.keys(tools).length+1);
 for(const e of out){assert.ok(validOperation(e),e.tool);assert.ok(e.points.some(p=>p.stage==="causal_trace"));}
 assert.equal(causalFinding(out[0]).reason,"final_missing");assert.doesNotMatch(JSON.stringify(out),/PRIVATE|patientName|patientId/);
 assert.equal(technicalFailure(out[0]).reason,"La validación rechazó la operación porque faltaba el final de la respuesta.");
});
test("la falta de final es una condición observada; solape por sí solo no acredita eco ni causalidad",()=>{
 const a=causalFinding(row());assert.equal(a.reason,"final_missing");assert.equal(a.certainty,"observed");
 const b=causalFinding(row({points:[{stage:"confirmation_incomplete",code:"blocked",ms:0},marker([["call_received",0],["backup_overlap_discarded",500],["gate_partial",3000],["gate_block",3000]])]}));
 assert.equal(b.reason,"overlap_missing");assert.equal(b.certainty,"hypothesis");
 assert.equal(causalFinding(row({points:[{stage:"context",code:"blocked",ms:0}]})).certainty,"insufficient");
 assert.equal(causalReplay({...b.timeline,dropped:1}).status,"insufficient");
});
test("6 a 15 s: se ejecuta el contrato real del coordinador en laboratorio, sin red y con controles negativos",()=>{
 for(const ms of [6000,9000,12000,15000]){
  const timeline={events:[["call_received",0],["gate_block",2500],["final",ms]],dropped:0};
  for(const tool of ["mark_teeth","save_periodontal_exam","send_appointment_email","document_issue","save_budget_draft"]){
   const lab=runCausalLab(tool,timeline);
   assert.equal(lab.status,"synthetic_contract");assert.equal(lab.reproduced,false);assert.equal(lab.safetyPassed,true);
   assert.equal(lab.cases[0].decision,"wait");assert.equal(lab.cases[0].reason,"review_final_missing");assert.equal(lab.cases[0].writes,0);
   assert.equal(lab.cases[1].decision,"confirmed");assert.equal(lab.cases[1].writes,1);
   assert.equal(lab.cases[2].writes,0);assert.equal(lab.cases[3].writes,0);assert.equal(lab.cases[4].writes,1);assert.equal(lab.cases[5].writes,0);assert.equal(lab.cases[5].reason,"patient_mismatch");
  }
 }
});
test("el informe agrupa por secuencia, no por latencia ni identidad y compara chat con voz",()=>{
 const base=row(),other=row({points:[{stage:"review_final_missing",code:"blocked",ms:0},marker([["partial",-100],["call_received",0],["call_partial",0],["queue_enter",20],["gate_partial",4500],["gate_block",4500],["final",9000],["result",9001]])]});
 const chat=row({mode:"text",result:"verified",signal:"none",points:[{stage:"effect",code:"ok",ms:0},marker([["call_received",0],["gate_pass",1],["result",2]])]});
 const report=learningReport([base,other,chat]);
 assert.equal(report.failures.length,1);assert.equal(report.failures[0].flows,2);
 assert.equal(report.channelComparisons.length,1);assert.equal(report.channelComparisons[0].sufficient,false);
 const plan=proposals(report)[0];assert.equal(plan.causal.reason,"final_missing");assert.equal(plan.lab.safetyPassed,true);assert.equal(plan.scenario.reproduced,false);
 assert.ok(!JSON.stringify(report).includes(base.id));assert.ok(!JSON.stringify(report).includes(base.flow));
});
test("persistencia D1: escritura técnica y lectura de cronología sin migración ni fichas",async()=>{
 const sqlite=new DatabaseSync(":memory:");sqlite.exec(readFileSync(new URL("../drizzle/0083_niza_operations.sql",import.meta.url),"utf8"));
 const db={prepare(query){const stmt=sqlite.prepare(query);return {bind(...values){return {all:()=>({results:stmt.all(...values)})}}}},batch:statements=>statements.map(s=>s.all())};
 try{
  const x=row();assert.deepEqual(await recordOperations(db,[x]),[{id:x.id,result:x.result}]);
  const history=await flowHistory(db,x.flow);assert.deepEqual(history.events,[x]);
 }finally{sqlite.close()}
});
import {TranscriptRecovery} from "../lib/niza-transcript-recovery.ts";
test("captura real del respaldo diferencia conservación de descarte por solape",async()=>{
 for(const sealed of [false,true]){
  let now=100,stamp=null,release;const overlap=[];
  const r=new TranscriptRecovery({scope:()=>"scope",question:()=>"q",now:()=>now,stamp:()=>stamp,valid:()=>true,
    newVoice(){},suspendAuthority(){},observe(){},observeOverlap:s=>overlap.push(s),
    transcribe:async()=>await new Promise(resolve=>{release=resolve}),accept:()=>true});
  const frames=(ms,voice=false,isolated=true)=>{for(let i=0;i<ms;i+=20){now+=20;r.frame(new Int16Array(320),voice,isolated);}};
  frames(600);frames(400,true);stamp={turn:2,partial:"Sí",scope:"scope",question:"q"};r.partial(stamp,true);
  if(sealed)frames(1600);
  frames(200,true,false);release?.("Sí");await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(overlap,[sealed?"preserved":"discarded"]);
  r.cancel();
 }
});
import {DEFAULT_PRIMARY_MODEL} from "../lib/live-models.ts";
import {mobileClinicalStop,mobileVoiceQuestions} from "../lib/live-voice-confirm.ts";
test("modelo efectivo y causa precisa de la validación móvil sin modificar su desenlace",()=>{
 const events=[],m=new ClinicalMonitor(e=>events.push({...e,build}),true);
 m.setCausalModel(DEFAULT_PRIMARY_MODEL);
 const call=m.begin("mark_teeth","hands",performance.now(),()=>[],101);
 const offer=mobileVoiceQuestions(()=>1)("mark_teeth",{patientId:101},"¿Confirmas?");
 const args={patientId:101,confirmationId:offer.confirmationId};
 let reason;const base=mobileClinicalStop("mark_teeth",args,2,"Sí",false,false);
 const instrumented=mobileClinicalStop("mark_teeth",args,2,"Sí",false,false,r=>{reason=r});
 assert.deepEqual(base,instrumented);assert.equal(reason,"review_final_missing");
 call.step(reason,"blocked");call.finish(instrumented);
 assert.equal(causalFinding(events[0]).timeline.model,DEFAULT_PRIMARY_MODEL);
 assert.equal(causalFinding(events[0]).reason,"final_missing");
});
test("detecta dependencias repetidas como candidata de investigación, no como permiso para quitar un guard",()=>{
 const x=row({points:[{stage:"confirmation_direct",code:"ok",ms:0},
  {stage:"review_gate_order",code:"blocked",ms:0},{stage:"review_commit_check",code:"blocked",ms:0},
  marker([["call_received",0],["call_partial",0],["final_rejected",100],["gate_block",2500],["final",6000]])]});
 const found=causalFinding(x);
 assert.ok(found.dependencies.includes("call_before_final"));assert.ok(found.dependencies.includes("final_rejected"));
 assert.ok(found.dependencies.includes("veto_after_acceptance"));assert.ok(found.dependencies.includes("multiple_guards"));
 assert.equal(found.certainty,"insufficient");
});

test("la cronología no reemplaza el motivo preciso del rechazo que recibe el profesional",()=>{
 const out=[],m=new ClinicalMonitor(e=>out.push({...e,build}),true);
 for(const mode of ["text","hands"]){
  const op=m.begin("save_budget_draft",mode,performance.now(),()=>[],101);
  op.causal("gate_pass");op.finish({ok:false,saved:false,message:"Prestación 1: falta el nombre de la prestación."});
  const event=out.at(-1);assert.ok(validOperation(event));
  assert.equal(causalFinding(event).reason,"guard");
  assert.equal(technicalFailure(event).reason,"Prestación 1: falta el nombre de la prestación.");
 }
});
