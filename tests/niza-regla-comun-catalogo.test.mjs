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
const names=(await clinicalFunctions("fixture",{vademecum:true})).map(f=>f.name);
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
