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
// Abono a un tratamiento concreto por voz y regla de Luis (14-dic-2026): Niza nunca anula ni retira un pago.
import {cartola,splitAcross,sanitizeAllocations} from "../lib/payment-allocation.ts";
import {nizaInstructions} from "../lib/niza-instructions.ts";
test("abono por voz a una prestación del folio: se reparte hasta su saldo y el servidor lo acepta",()=>{
 const items=[{label:"Endodoncia 3.6",amount:200000},{label:"Corona 3.6",amount:300000}];
 const before=cartola(items,[{id:1,amount:50000,paidOn:"2026-12-01",allocations:[{index:0,label:"Endodoncia 3.6",amount:50000}]}]);
 const allocations=splitAcross(200000,[0],items,before);
 assert.deepEqual(allocations,[{index:0,label:"Endodoncia 3.6",amount:150000}]);
 assert.deepEqual(sanitizeAllocations(allocations,items,200000),allocations);
 const page=read("app/page.tsx");
 assert.ok(page.includes("splitAcross(amount,[...new Set(picked as number[])],budget.items,cartola(budget.items,linked))"));
 assert.ok(page.includes("...(review.allocations.length?{allocations:review.allocations}:{})"));
 assert.ok(page.includes("!sameAllocations(saved)"),"sin relectura de asignaciones no hay verificado");
 const prepare=liveBudgetFunctions.find(fn=>fn.name==="prepare_budget_payment");
 assert.equal(prepare.parameters.properties.items.type,"array");
});
test("Niza corrige pagos mediante revisión y no repite escrituras inciertas",()=>{
 const text=nizaInstructions("presupuestos",{vademecum:false,engines:true},"");
 assert.match(text,/manage_patient_finance/);
 assert.match(text,/Aplica solo tras confirmar el resumen/);
 assert.match(text,/no repitas una escritura incierta/);
 const register=liveBudgetFunctions.find(fn=>fn.name==="register_budget_payment");
 assert.match(register.description,/No cobra dinero/);
 assert.match(register.description,/corregir un pago/);
 assert.match(register.description,/anular o retirar un pago lo hace siempre una persona/);
});
