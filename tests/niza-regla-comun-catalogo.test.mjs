import {NIZA_ENGINES,inEngine,selectEngineFunction} from "../lib/niza-engines.ts";
import {dispatchPlan} from "../lib/niza-dispatch.ts";
import {tools} from "../lib/niza-operations.ts";
import {incidentLesson,lessonPlans} from "../lib/niza-repair-plans.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {executionPolicy} from "../lib/niza-execution.ts";
import {declinesAction,voiceWithdrawal} from "../lib/live-voice-confirm.ts";
import {ReviewReply} from "../lib/niza-review-acceptance.ts";

// El catálogo real que recibe Niza: una función nueva entra sola en esta revisión.
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve("wrangler"))("esbuild");
const bundle=await build({stdin:{contents:"export {clinicalFunctions} from './lib/live-clinical.ts'",resolveDir:process.cwd(),loader:"ts"},
 alias:{"@":"."},bundle:true,platform:"node",format:"esm",write:false,logLevel:"error",
 plugins:[{name:"aislado",setup(b){b.onResolve({filter:/^cloudflare:workers$/},()=>({path:"env",namespace:"test"}));
  b.onLoad({filter:/.*/,namespace:"test"},()=>({contents:"export const env = {}"}));}}]});
const {clinicalFunctions}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const catalog=await clinicalFunctions("fixture",{vademecum:true});
const names=catalog.map(f=>f.name);
test("auditoría del catálogo servido, sus variantes y el selector de motor",()=>{
 const seen=new Set(),variants=new Set();
 const distribution={};
 for(const f of [...catalog,selectEngineFunction]){
   const name=f.name;
   assert.ok(!seen.has(name),name+" duplicada");
   seen.add(name);
   const p=f.parameters.properties;
   assert.ok(NIZA_ENGINES.some(e=>inEngine(name,e)),name);
   const actions=p.action?.enum??[],operations=p.operation?.enum??[];
   const cases=[{},...actions.map(action=>({action})),
     ...operations.map(operation=>({...actions.includes("prepare")?{action:"prepare"}:{},operation}))];
   if(name==="make_budget")cases.push({save:true});
   if(name==="fill_clinical_document")for(const flag of ["list","save","emit","print","downloadPdf","email"])cases.push({[flag]:true});
   for(const args of cases){
     const id=name+JSON.stringify(args);
     variants.add(id);
     const plan=dispatchPlan(name,args),policy=plan.policy;
     assert.notEqual(policy.tool,"unknown_tool",id);
     assert.ok(Object.hasOwn(tools,policy.tool),id);
     distribution[policy.kind]=(distribution[policy.kind]??0)+1;
     if(policy.kind==="effect"||policy.kind==="draft"){
       assert.ok(plan.resumeNeedsOrder&&plan.awaitBackup&&!policy.retryRead,id);
       assert.notEqual(policy.reservation,"none",id);
       assert.ok(!!lessonPlans[incidentLesson({result:"unverified",signal:"network",mode:"text",stages:[]})]);
     }
     if(args.action==="list"||args.operation==="list")assert.equal(policy.kind,"read",id);
     if(args.action==="apply"||args.action==="execute")assert.equal(policy.kind,"effect",id);
   }
 }
 console.log("Niza catálogo",seen.size,"rutas auditadas",variants.size,distribution);
 assert.ok(seen.size>=141&&variants.size>240);
});
// Se juzga con el nombre que usa el panel (`policy.tool`). stop_ui_actions no escribe.
const effects=[...new Set(names.map(name=>executionPolicy(name,{})).filter(p=>p.kind==="effect").map(p=>p.tool))].filter(n=>n!=="unknown_tool");
const stops=(tool,text)=>declinesAction(tool,text)||voiceWithdrawal(tool,"effect",text);

test("el catálogo trae las acciones que escriben",()=>assert.ok(effects.length>40,String(effects.length)));
test("ninguna acción lee como negativa una orden que solo menciona un «no» del paciente",()=>{
 for(const tool of effects)for(const text of ["Hazlo, el paciente no refiere dolor","Dale, hazlo ahora","Hazlo por favor, no tiene alergias"])
  assert.equal(stops(tool,text),false,tool+": "+text);
});
test("toda acción se detiene con una negativa clara",()=>{
 for(const tool of effects)for(const text of ["No","No, espera","Detente","No lo hagas"])assert.equal(stops(tool,text),true,tool+": "+text);
});
test("en toda acción, «sí» acepta, «no» cancela y el silencio no autoriza",()=>{
 const answer=(tool,text)=>{const r=new ReviewReply();r.offered("x",1,"¿Confirmas esta acción?",tool);if(text)r.hear(2,text);return r.problem("x");};
 for(const tool of effects){
  assert.equal(answer(tool,"Sí"),undefined,tool);
  for(const text of ["No","No lo hagas","No, espera"])assert.equal(answer(tool,text),"review_declined",tool+": "+text);
  assert.ok(answer(tool,""),tool);
 }
});

test("2e84f8cd · cuando hay una propuesta, el criterio verbal y escrito es común al catálogo servido",()=>{
 for(const {name} of [...catalog,selectEngineFunction]){
  for(const [text,yes] of [["Autorizo.",true],["Sí, autorizado",true],["Perfecto, sí",true],["Sí, sí",true],
   ["Muéstramelo en pantalla",false],["Sí, autorizado a otro precio",false],["No te autorizo",false],["¿Autorizo?",false]]){
   const reply=new ReviewReply(),question="¿Confirmas esta acción?";
   reply.offered("x",1,question,name);
   reply.hear(2,text);
   assert.equal(reply.agreed("x"),yes,name+" · voz · "+text);
   assert.equal(ReviewReply.confirmsProposal(name,text,question),yes,name+" · chat · "+text);
  }
 }
});
