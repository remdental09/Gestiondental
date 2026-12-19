import test from "node:test";
import assert from "node:assert/strict";
import { resolveBudgetSave } from "../lib/niza-budget-save.ts";

test("guardar por voz recupera la revisión del borrador activo", async () => {
  const calls=[];
  const handler=async(name,args)=>{calls.push([name,args]);return {ok:true,patientId:7,revision:"r2"}};
  const result=await resolveBudgetSave("Guárdalo",{},7,handler,()=>true);
  assert.deepEqual(result,{args:{patientId:7,revision:"r2"}});
  assert.deepEqual(calls,[["get_budget_draft",{patientId:7}]]);
});
test("no guarda sin orden, con otro paciente ni con revisión antigua", async () => {
  const handler=async()=>({ok:true,patientId:7,revision:"r2"});
  for(const [text,args,id] of [["No lo guardes",{},7],["Guárdalo",{patientId:8},7],["Guárdalo",{revision:"r1"},7],["Guárdalo",{},null]]) {
    assert.ok("error" in await resolveBudgetSave(text,args,id,handler,()=>true));
  }
});
test("una lectura tardía no autoriza guardar", async () => {
  let active=true;
  const result=await resolveBudgetSave("Guardar presupuesto",{},7,async()=>{active=false;return {ok:true,patientId:7,revision:"r2"}},()=>active);
  assert.ok("error" in result);
});
