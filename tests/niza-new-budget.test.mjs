import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isExplicitNewBudgetRequest, liveBudgetFunctions } from "../lib/live-budget.ts";
import { inEngine } from "../lib/niza-engines.ts";
import { nizaInstructions } from "../lib/niza-instructions.ts";

test("nuevo presupuesto es navegación directa en todos los motores",()=>{
 for(const engine of ["directo","clinico","gestion"]){
  assert.ok(inEngine("open_budget_draft",engine));
  const rules=nizaInstructions(engine,{engines:true},"");
  assert.match(rules,/necesito nuevo presupuesto/);
  assert.match(rules,/SIN budgetId ni título obligatorio/);
  assert.match(rules,/No llames list_patient_budgets ni preguntes por folios/);
 }
 const tool=liveBudgetFunctions.find(t=>t.name==="open_budget_draft");
 assert.deepEqual(tool.parameters.required,["patientId"]);
 assert.match(tool.description,/title es opcional/);
});

test("recupera solo una petición inequívoca de borrador nuevo",()=>{
 for(const phrase of ["Necesito nuevo presupuesto","Niza, hazme un presupuesto nuevo","abre otro presupuesto","Nuevo presupuesto, por favor","Quiero un nuevo presupuesto"])assert.equal(isExplicitNewBudgetRequest(phrase),true,phrase);
 for(const phrase of ["Muéstrame los presupuestos","No necesito nuevo presupuesto","¿Cuánto cuesta un nuevo presupuesto?","Abre el presupuesto anterior","Necesito nuevo presupuesto para Ana","En el nuevo presupuesto agrega una corona","Revisa el nuevo presupuesto","¿Existe un nuevo presupuesto?"])assert.equal(isExplicitNewBudgetRequest(phrase),false,phrase);
});

test("la recuperación usa el editor real con ficha activa y no guarda ni lista anteriores",()=>{
 const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
 assert.match(panel,/recoverNewBudget=requestedItem\?.type==="function_call" && requestedItem.name==="list_patient_budgets" && isExplicitNewBudgetRequest/);
 assert.match(panel,/item = recoverNewBudget \? \{\.\.\.requestedItem,name:"open_budget_draft"\} : requestedItem/);
 assert.match(panel,/if\(recoverNewBudget\)callArgs=\{patientId:callArgs.patientId\}/);
 assert.match(panel,/screenRef.current\?\.patientId!==args.patientId/);
 assert.match(panel,/budgetActionRef.current\?\.\(item.name,args/);
 const page=readFileSync(new URL("../app/page.tsx",import.meta.url),"utf8");
 assert.match(page,/if\(name==="open_budget_draft"\)\{\s*if\(printingBudgetId!==null\)return \{ok:false/);
 assert.match(page,/if\(quickBudgetOrigin.current\|\|budgetOriginRef.current\|\|modal\|\|modalRef.current\)/);
 assert.match(page,/if\(existing\)editBudget\(existing\);else \{startNewBudget\(\)/);
 assert.match(page,/opened:true,prepared:true,saved:false,patientId:selectedId,budgetId:existing\?\.id\?\?null/);
});
