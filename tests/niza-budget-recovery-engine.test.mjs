import test from "node:test";
import assert from "node:assert/strict";
import { inEngine } from "../lib/niza-engines.ts";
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
