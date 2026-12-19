import test from "node:test";
import assert from "node:assert/strict";
import { importedPlanStatus, matchesImportedPlan, importedPaymentDetails, matchesImportedPayment } from "../lib/niza-import-checks.ts";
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

test("conciliación de pagos detecta cambios de método y concepto",()=>{
  const source={requestId:"imp:pay:abc",amount:10000,paidOn:"2026-12-19",method:"transferencia",concept:"Abono"};
  const stored={...source};
  assert.equal(matchesImportedPayment(stored,source),true);
  assert.equal(matchesImportedPayment(stored,{...source,method:"efectivo"}),false);
  assert.equal(matchesImportedPayment(stored,{...source,concept:"Otro abono"}),false);
  assert.deepEqual(importedPaymentDetails({method:"  ",concept:"  Abono  "}),{method:"otro",concept:"Abono"});
});
