import test from "node:test";
import assert from "node:assert/strict";
import {compareJourneys,targets,compareDecision} from "../lib/niza-scoped-journey.ts";
import {authorized,runTrial} from "../app/niza-scoped-trial.ts";
import {budgetPdfDigest} from "../lib/budget-document-proof.ts";
test("Solo la combinación exacta cuenta, ficha y fecha habilita el ensayo",async()=>{
 const key=await budgetPdfDigest(new TextEncoder().encode(JSON.stringify(["lab-v1","test",1,"date"])));
 const env={DB:{prepare:()=>({bind:()=>({first:async()=>({created_at:"date"})})})},BUCKET:{head:async k=>k==="niza-lab-target-v1-"+key}};
 assert.equal(await authorized(env,"test",1),true);
 assert.equal(await authorized(env,"test",2),false);
 assert.equal(await authorized(env,"other",1),false);
 assert.equal(await authorized(env,"test",0),false);
});
test("Un ensayo ya iniciado no se repite",async()=>{
 await runTrial({BUCKET:{head:async()=>true,put:assert.fail}});
});
test("Sin vinculación o con permiso retirado jamás envía",async()=>{
 const e={flow:targets[0],tool:"mark_teeth",at:2,id:"demo"};
 const hooks={active:async()=>false,open:assert.fail,allowed:assert.fail,send:assert.fail};
 assert.equal(await compareJourneys([e],[e],1,hooks,1),undefined);
 assert.equal((await compareJourneys([e],[],1,hooks,1)).missing,1);
 assert.equal((await compareJourneys([{...e,flow:"other"}],[e],1,hooks,1)).sent,0);
});
test("La comparación mantiene el contexto en memoria y no devuelve texto ni argumentos",()=>{
 const event={flow:targets[1],tool:"mark_teeth",result:"verified",checked:1,requested:2};
 const row=compareDecision({info:{event}},{words:"ármame un presupuesto",initial:"privado",name:event.tool,args:"privado"});
 assert.equal(row.receipt,false);
 assert.equal(row.wait,true);
 assert.equal(row.resume,"added");
 assert.equal(compareDecision({info:{event}},{words:"hazme un presupuesto",name:event.tool,args:"{}"}).resume,"same");
 assert.ok(!JSON.stringify(row).includes("privado"));
});
