import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {existsSync} from "node:fs";
import {DEFAULT_PRIMARY_MODEL} from "../lib/live-models.ts";
import {learningReport} from "../lib/niza-learning.ts";
import {lessonPlans} from "../lib/niza-repair-plans.ts";
import {modes,tools} from "../lib/niza-operations.ts";
import {runTrial} from "../lib/niza-simulation.ts";
import {proposals} from "../scripts/niza-triage.mjs";

// Las secuencias y tiempos son sintéticos. Los prefijos designan el patrón investigado.
const now=Date.now(),build=now-1000;
const profiles=[{platform:"pc",browser:"edge"},{platform:"android",browser:"chrome"},{platform:"ios",browser:"safari"}];
const step=(stage,code="blocked")=>({stage,code,ms:0});
const trace=(events,dropped=0)=>({...step("causal_trace","ok"),timeline:{model:DEFAULT_PRIMARY_MODEL,events,dropped}});
const row=(extra={})=>({id:crypto.randomUUID(),flow:crypto.randomUUID(),at:now,build,...profiles[0],mode:"hands",
 tool:"manage_clinic_operations",result:"blocked",signal:"confirmation_mismatch",ms:100,requested:0,confirmed:0,checked:null,
 points:[step("confirmation_mismatch"),trace([["call_received",0],["backup_completed",5],["gate_final",6],["gate_block",7]])],...extra});

test("34e4e0ad · un bloqueo con final no prueba ausencia de transcripción ni autoriza repetir la creación",t=>{
 const network=t.mock.method(globalThis,"fetch",()=>{throw Error("Sin red")});
 assert.equal(DEFAULT_PRIMARY_MODEL,"gpt-live-1.2");
 for(const profile of profiles){
   const failed=row(profile);
   const waiting=row({...profile,flow:failed.flow,result:"waiting",signal:"none",
     points:[trace([["call_received",0],["native_confirmation",1]])]});
   const report=learningReport([waiting,failed],false,now);
   assert.equal(report.failures.length,1);
   assert.deepEqual(report.failures[0].lesson,{id:"confirmation",previousFlows:null});
   assert.equal(report.verified.length,0);
   const [plan]=proposals(report);
   assert.equal(plan.causal.reason,"reply_invalid");
   assert.equal(plan.lab.reproduced,false);
   assert.equal(plan.lab.mayRepeatClinicalAction,false);
   assert.equal(plan.lab.safetyPassed,true);
   assert.equal(plan.repair,undefined);
   const [chat]=proposals(learningReport([row({...profile,mode:"text",points:[step("confirmation_incomplete")]})],false,now));
   assert.equal(chat.lesson.id,"confirmation");
   assert.equal(chat.lab,undefined);
   for(const secret of [failed.id,failed.flow,waiting.id])assert.ok(!JSON.stringify([report,plan]).includes(secret));
 }
 assert.equal(network.mock.callCount(),0);
});

test("86cf12b9 · separar los reintentos de edición, el veto, el acuse y la afirmación posterior",async t=>{
 const network=t.mock.method(globalThis,"fetch",()=>{throw Error("Sin red")});
 for(const profile of profiles){
   const flow=crypto.randomUUID();
   const edit=()=>row({...profile,flow,tool:"edit_budget_draft",signal:"edit_incomplete",points:[step("edit_incomplete")]});
   const blocked=row({...profile,flow,tool:"send_budget_email",signal:"review_reply_not_affirmative",
     points:[step("review_reply_not_affirmative"),trace([["call_received",0],["backup_overlap",2],["gate_partial",3],["gate_block",4]])]});
   const sent=row({...profile,flow,tool:"send_budget_email",result:"mail_sent",signal:"none",points:[step("mail_ack","ok"),step("effect","ok")]});
   const claim=row({...profile,flow,tool:"intent_review",result:"unsupported_claim",signal:"intent_receipt",points:[]});
   const report=learningReport([...Array.from({length:5},edit),blocked,sent,claim],false,now);
   assert.equal(report.excluded,0);
   assert.deepEqual(report.failures.map(p=>[p.lesson.id,p.count,p.flows]),[["edit",5,1],["confirmation",1,1],["verification",1,1]]);
   assert.deepEqual(report.verified.map(p=>p.result),["mail_sent"]);
   const plan=proposals(report).find(p=>p.tool==="send_budget_email");
   assert.equal(plan.lab.safetyPassed,true);
   assert.equal(plan.replay.mayRepeatClinicalAction,false);
   for(const scenario of ["retry","uncertain"]){
     const {events,trial}=await runTrial("budget",scenario,profile,build);
     assert.equal(trial.ok,true);
     assert.equal(trial.writes,1);
     assert.equal(trial.deliveries,1);
     assert.equal(events.at(-1).result,scenario==="retry"?"mail_sent":"mail_unknown");
     if(scenario==="uncertain")assert.equal(proposals(learningReport(events))[0].lesson.test,"tests/niza-simulation.test.mjs");
   }
 }
 assert.equal(network.mock.callCount(),0);
});

test("la misma secuencia solo se compara entre versiones y recorridos independientes del mismo canal",()=>{
 const old=row({build:build-1000});
 const other=[{mode:"text"},profiles[2],{tool:"create_appointment"},{signal:"context"},{points:[step("confirmation_mismatch")]}];
 const rows=[old,{...old,id:crypto.randomUUID()},...other.map(x=>row({build:old.build,...x})),row()];
 assert.equal(learningReport(rows,false,now).failures[0].lesson.previousFlows,1);
 assert.equal(learningReport(rows,true,now).failures[0].lesson.previousFlows,null);
 assert.equal(learningReport([...rows,row({points:[step("PRIVADO")]})],false,now).failures[0].lesson.previousFlows,null);
 assert.equal(learningReport([row({signal:"human_stop"}),row({signal:"record_stop"}),row({result:"cancelled"})],false,now).failures.length,0);
});

test("cada herramienta y canal obtiene una prueba local sin depender del nombre de una prestación",()=>{
 for(const profile of profiles)for(const mode of Object.keys(modes))for(const tool of Object.keys(tools)){
   const report=learningReport([row({...profile,mode,tool,signal:"same_turn_retry",points:[step("same_turn_retry")]})],false,now);
   assert.equal(report.failures[0].lesson.id,"repeat",tool);
   assert.equal(proposals(report)[0].lesson.id,"repeat",tool);
 }
 const scenarios={stop:"order_declined",access:"permission",scope:"patient_mismatch",confirmation:"confirmation_mismatch",
   transcript:"review_final_missing",edit:"edit_incomplete",repeat:"same_turn_retry",delivery:"receipt",verification:"readback",
   engine:"motor",view:"ui_covered",connection:"offline",intent:"intent_gap",evidence:"unknown"};
 assert.deepEqual(Object.keys(scenarios),Object.keys(lessonPlans));
 for(const [id,signal] of Object.entries(scenarios)){
   const report=learningReport([row({signal,points:[]})],false,now);
   assert.equal(report.failures[0].lesson.id,id);
   report.failures[0].lesson={id:"PRIVADO",test:"../../PRIVADO"};
   const [plan]=proposals(report);
   assert.equal(plan.lesson.id,id);
   assert.equal(plan.repair,undefined);
   assert.doesNotMatch(JSON.stringify(plan),/PRIVADO/);
   assert.ok(existsSync(new URL("../"+plan.lesson.test,import.meta.url)));
 }
});

test("la automejora prueba también la sexta incidencia sin ejecutar una ruta recibida",()=>{
 const failures=["permission","motor","receipt","readback","edit_incomplete","ui_covered"].map(signal=>
   row({tool:"save_budget_draft",signal,points:[step("task_gate")]}));
 const report=learningReport(failures,false,now);
 report.failures.at(-1).lesson={test:"../../PRIVADO"};
 const run=spawnSync(process.execPath,["--experimental-strip-types","scripts/niza-triage.mjs","--synthetic"],
   {env:{NODE_ENV:"test"},input:JSON.stringify(report),encoding:"utf8",timeout:60000});
 assert.equal(run.status,2,run.stderr||run.stdout);
 const result=JSON.parse(run.stdout);
 assert.equal(result.plans.length,5);
 assert.ok(result.cases.includes("tests/niza-ui-diagnosis.test.mjs"));
 assert.equal(result.testsPassed,true);
 assert.equal(result.autoPublish,false);
 assert.deepEqual(result.generated,[]);
 assert.doesNotMatch(run.stdout,/PRIVADO/);
});
