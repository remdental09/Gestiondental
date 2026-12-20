import test from "node:test";
import assert from "node:assert/strict";
import { EngineSwitch, inEngine } from "../lib/niza-engines.ts";
import { readFileSync } from "node:fs";

test("las operaciones del borrador están disponibles desde el motor directo",()=>{
  for(const name of ["open_budget_draft","get_budget_draft","edit_budget_draft","save_budget_draft","get_budget_operation_status","list_budget_drafts","resume_budget_draft","validate_budget_draft"])
    assert.equal(inEngine(name,"directo"),true,name);
});
test("la recuperación decide tras esperar la transcripción y conserva el turno",()=>{
  const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
  const start=panel.indexOf("const requested=requestedItem!");
  const wait=panel.indexOf("await new Promise(resolve=>window.setTimeout(resolve,50))",start);
  const decision=panel.indexOf("const recoverBudgetSave=budgetTranscriptFinalRef.current",start);
  assert.ok(start>=0&&wait>start&&decision>wait);
  assert.match(panel.slice(decision,decision+500),/budgetTurnRef.current===budgetTurnAtCall/);
});

test("guardar sigue ejecutándose si un cambio de motor quedó sin acuse",async()=>{
  let sent=0;
  const engines=new EngineSwitch(()=>{sent++;return false;},[{name:"save_budget_draft"},{name:"list_patient_evolutions"}],10);
  assert.equal((await engines.select("clinico")).loaded,false);
  const before=sent;
  assert.equal(engines.engine,"desconocido");
  assert.equal(await engines.ensure("save_budget_draft"),undefined);
  assert.equal(sent,before);
});


test("la recuperación conserva el borrador explícito y rechaza referencias incompatibles",async()=>{
  const {selectBudgetRecoveryTarget}=await import("../lib/niza-budget-save.ts");
  assert.deepEqual(selectBudgetRecoveryTarget({draftId:"draft-1",patientId:7},null,null,undefined),{draftId:"draft-1",patientId:7});
  assert.deepEqual(selectBudgetRecoveryTarget({patientId:7},null,null,undefined),{patientId:7});
  assert.deepEqual(selectBudgetRecoveryTarget({},"draft-1",7,7),{draftId:"draft-1",patientId:7});
  assert.equal(selectBudgetRecoveryTarget({draftId:"draft-2"},"draft-1",7,7),null);
  assert.equal(selectBudgetRecoveryTarget({patientId:8},"draft-1",7,7),null);
  assert.equal(selectBudgetRecoveryTarget({},"draft-1",7,8),null);
  assert.equal(selectBudgetRecoveryTarget({patientId:"7"},null,null,undefined),null);
});
