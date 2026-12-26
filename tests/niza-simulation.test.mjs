import test from "node:test";
import assert from "node:assert/strict";
import {runSimulation,runTrial,caseKeys,subjectKeys} from "../lib/niza-simulation.ts";
import {simulationScope} from "../lib/niza-simulation-link.ts";
import {runDirectDocument,pinDirectDraft,resetDirectDocument} from "../lib/live-document-direct.ts";
import {isClinicalDocumentKind} from "../lib/clinical-documents.ts";

const profile={platform:"pc",browser:"chrome"};
test("aislamiento de red y sesión durante la batería completa",async t=>{
 const calls=t.mock.method(globalThis,"fetch",async()=>{throw Error("No se permite red")});
 const conversation={},patient={id:17,name:"Prueba",email:"test@example.invalid"};
 resetDirectDocument();
 try{
   const draft=await runDirectDocument({kind:"receta",prescripcion:"Prueba de aislamiento"},patient,{conversation});
   const pin=pinDirectDraft(conversation);
   const report=await runSimulation("all",profile);
   assert.equal(calls.mock.callCount(),0);
   assert.ok(pin.matches({save:true,expectedRevision:draft.revision,kind:"receta"}));
   assert.equal(report.rows.length,subjectKeys.length*caseKeys.length);
   assert.equal(report.failed,0,JSON.stringify(report.rows.filter(r=>!r.ok)));
   assert.equal(report.excluded,0);
   assert.ok(report.patterns>0);
   assert.deepEqual(report.proposals,[]);
   assert.ok(!JSON.stringify(report).includes("@example.invalid"));
   for(const row of report.rows){
     assert.equal(row.writes,["identity","decline","revision"].includes(row.scenario)?0:1);
     assert.equal(row.deliveries,["complete","retry","uncertain"].includes(row.scenario)?1:0);
   }
 }finally{resetDirectDocument()}
});
test("la relectura y el acuse del motor son observables por grupo",async()=>{
 for(const subject of subjectKeys){
   const {events,trial}=await runTrial(subject,"complete",profile);
   assert.equal(events[0].result,"verified");
   if(isClinicalDocumentKind(subject))assert.ok(trial.steps.some(s=>s.action==="issue"));
   if(subject==="evolution")assert.equal(events.length,1);
   else assert.equal(events.at(-1).result,subject==="consentimiento"?"signature_sent":"mail_sent");
   const lost=await runTrial(subject,"uncertain",profile);
   assert.equal(lost.trial.deliveries,1);
   assert.ok(!lost.events.some(e=>["mail_sent","signature_sent"].includes(e.result)));
 }
});
test("rechaza entradas ajenas al catálogo y solo enlaza grupos técnicos",async()=>{
 assert.equal(simulationScope("document_email","receta"),"receta");
 assert.equal(simulationScope("document_email","desconocido"),"all");
 assert.equal(simulationScope("save_clinical_review"),"evolution");
 assert.equal(simulationScope("save_budget_draft"),"budget");
 assert.equal(simulationScope("find_patient"),undefined);
 await assert.rejects(runSimulation("__proto__",profile));
 await assert.rejects(runTrial("receta","otro",profile));
});
test("un comprobante ausente en un caso positivo genera diagnóstico y propuesta local",async t=>{
 const original=Response.json;
 t.mock.method(Response,"json",function(data,init){
   return original.call(Response,data,data?.mailed?{}:init);
 });
 const r=await runSimulation("receta",profile);
 assert.ok(r.failed>0);
 assert.ok(r.rows.some(x=>!x.ok&&x.advice));
 assert.ok(r.proposals.length>0);
});
