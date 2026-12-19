import test from "node:test";
import assert from "node:assert/strict";
import { importedPlanStatus, matchesImportedPlan } from "../lib/niza-import-checks.ts";
import { encodeBudgetData } from "../lib/budget-plans.ts";

test("conciliación de presupuestos compara estado y prestaciones",()=>{
  const items=[{label:"Corona",amount:100000}];
  const stored={status:"Importado · en progreso",items:encodeBudgetData(items,{isAlternative:false,parentBudgetId:null})};
  const source={status:"Importado · en progreso",items};
  assert.equal(matchesImportedPlan(stored,source),true);
  assert.equal(matchesImportedPlan(stored,{...source,status:"Importado · finalizado"}),false);
  assert.equal(matchesImportedPlan(stored,{...source,items:[{label:"Corona",amount:200000}]}),false);
  assert.equal(matchesImportedPlan({...stored,items:"{mal"},source),false);
  assert.equal(importedPlanStatus("  "),"Importado");
  assert.equal(importedPlanStatus("  Finalizado  "),"Finalizado");
});
