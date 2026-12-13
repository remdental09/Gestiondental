import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {liveBudgetFunctions,liveBudgetNames,LIVE_BUDGET_INSTRUCTION} from "../lib/live-budget.ts";
import {askVoiceConfirmation,takeVoiceConfirmation} from "../lib/live-voice-confirm.ts";
const read=(p)=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("Niza anuncia y expone herramientas específicas de abonos recibidos",()=>{
 for(const name of ["prepare_budget_payment","register_budget_payment"]){
  assert.ok(liveBudgetNames.has(name));assert.ok(liveBudgetFunctions.some(fn=>fn.name===name));assert.ok(LIVE_BUDGET_INSTRUCTION.includes(name));
 }
 const prepare=liveBudgetFunctions.find(fn=>fn.name==="prepare_budget_payment");
 assert.deepEqual(prepare.parameters.required,["patientId","budgetId","amount","method"]);
 assert.equal(prepare.parameters.properties.amount.type,"integer");
 assert.match(LIVE_BUDGET_INSTRUCTION,/no cobrar dinero/);
});
test("la confirmación de un abono no sirve para otra revisión ni se reutiliza",()=>{
 const name="register_budget_payment",args={patientId:11,reviewId:"a"};
 const first=askVoiceConfirmation(name,args,"¿Confirmas el abono?");
 assert.equal(takeVoiceConfirmation(name,{...args,reviewId:"b",confirmationId:first.confirmationId}),false);
 const second=askVoiceConfirmation(name,args,"¿Confirmas el abono?");
 assert.equal(takeVoiceConfirmation(name,{...args,confirmationId:second.confirmationId}),true);
 assert.equal(takeVoiceConfirmation(name,{...args,confirmationId:second.confirmationId}),false);
});
test("integración de abonos: folio, alcance, saldo, versión, relectura y no repetir incertidumbre",()=>{
 const page=read("app/page.tsx"),panel=read("components/gpt-live-panel.tsx"),route=read("app/api/clinical/route.ts");
 assert.match(panel,/item.name==="register_budget_payment"/);
 assert.ok(page.includes('expectedBudgetScope:scope,expectedBudgetVersion:review.version,expectedPaid:review.paid,expectedPaymentCount:review.count'));
 assert.ok(page.includes('requestId:review.id'));
 assert.ok(page.includes('review.scope!==scope||review.patientId!==patientId'));
 assert.ok(page.includes('const after=await readFresh()'));
 assert.ok(page.includes('paymentId:saved.id'));
 assert.ok(page.includes('review.stage="uncertain"'));
 assert.ok(route.includes('input.expectedPaid!==paid||input.expectedPaymentCount!==existingPayments.length'));
 assert.ok(route.includes('existing.budgetId !== budgetId || existing.amount !== amount'));
});
