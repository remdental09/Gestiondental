import test from "node:test";
import assert from "node:assert/strict";
import {learningReport} from "../lib/niza-learning.ts";
import {proposals} from "../scripts/niza-triage.mjs";

const now=Date.now();
const event=(overrides={})=>({id:crypto.randomUUID(),flow:crypto.randomUUID(),at:now,build:now-1000,platform:"ios",mode:"hands",browser:"safari",tool:"save_budget_draft",result:"blocked",signal:"context",ms:1000,requested:1,confirmed:0,checked:0,points:[{stage:"context",code:"blocked",ms:5}],...overrides});
test("el triage conserva el recorrido técnico observado y lo compara con una ruta verificada del mismo canal",()=>{
 const good=event({result:"verified",signal:"none",confirmed:1,checked:1,points:[{stage:"context",code:"ok",ms:5},{stage:"write",code:"ok",ms:30},{stage:"post_read",code:"ok",ms:10}]});
 const other={...good,id:crypto.randomUUID(),flow:crypto.randomUUID(),platform:"android"};
 const report=learningReport([event(),good,other],false,now);
 const [plan]=proposals(report);
 assert.deepEqual(plan.replay.observed,["context.blocked"]);
 assert.deepEqual(plan.replay.reference.stages,["context.ok","write.ok","post_read.ok"]);
 assert.equal(plan.replay.reference.flows,1);
 assert.equal(plan.replay.status,"technical_only");
 assert.equal(plan.replay.mayRepeatClinicalAction,false);
 assert.equal(plan.replay.reproduced,false);
 assert.doesNotMatch(JSON.stringify(plan),new RegExp(good.id+"|"+good.flow));
});
test("una secuencia incompleta, desconocida o sin referencia no demuestra una reproducción",()=>{
 const report=learningReport([event()],false,now);
 let [p]=proposals(report);
 assert.equal(p.replay.reference,null);
 assert.equal(p.replay.reproduced,false);
 report.failures[0].stages=["context.blocked","PRIVATE_PATIENT_DATA"];
 [p]=proposals(report);
 assert.equal(p.replay.observed,null);
 assert.equal(p.replay.status,"insufficient");
 assert.doesNotMatch(JSON.stringify(p),/PRIVATE_PATIENT_DATA/);
});
test("los datos recibidos no se convierten en comandos ni se mezclan con referencias de otro entorno",()=>{
 const report=learningReport([event()],false,now);
 report.verified=[{...report.failures[0],platform:"android",result:"verified",stages:["write.ok"],flows:99}];
 report.failures[0].stages=["context.blocked"];
 const [p]=proposals(report);
 assert.equal(p.replay.reference,null);
 assert.equal(p.replay.mayRepeatClinicalAction,false);
});
