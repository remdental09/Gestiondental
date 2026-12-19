import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isExplicitNewBudgetRequest, liveBudgetFunctions } from "../lib/live-budget.ts";
import { inEngine } from "../lib/niza-engines.ts";
import { nizaInstructions } from "../lib/niza-instructions.ts";

test("presupuesto nuevo se prepara sin abrir la aplicación",()=>{
 for(const engine of ["directo","clinico","gestion"]){
  assert.ok(inEngine("open_budget_draft",engine));
  const rules=nizaInstructions(engine,{engines:true},"");
  assert.match(rules,/Presupuesto nuevo: identifica al paciente/);
  assert.match(rules,/sin abrir su ficha/);
  assert.match(rules,/Solo si el profesional pide expresamente verlo/);
 }
 const tool=liveBudgetFunctions.find(t=>t.name==="open_budget_draft");
 assert.deepEqual(tool.parameters.required,["patientId"]);
 assert.match(tool.description,/sin abrir ventanas/);
 assert.ok(liveBudgetFunctions.some(t=>t.name==="show_budget_draft"));
});

test("recupera solo una petición inequívoca de borrador nuevo",()=>{
 for(const phrase of ["Necesito nuevo presupuesto","Niza, hazme un presupuesto nuevo","abre otro presupuesto","Nuevo presupuesto, por favor","Quiero un nuevo presupuesto"])assert.equal(isExplicitNewBudgetRequest(phrase),true,phrase);
 for(const phrase of ["Muéstrame los presupuestos","No necesito nuevo presupuesto","¿Cuánto cuesta un nuevo presupuesto?","Abre el presupuesto anterior","Necesito nuevo presupuesto para Ana","En el nuevo presupuesto agrega una corona","Revisa el nuevo presupuesto","¿Existe un nuevo presupuesto?"])assert.equal(isExplicitNewBudgetRequest(phrase),false,phrase);
});

test("la recuperación prepara el borrador sin navegar ni guardar",()=>{
 const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
 assert.match(panel,/recoverNewBudget=requestedItem\?.type==="function_call" && requestedItem.name==="list_patient_budgets" && isExplicitNewBudgetRequest/);
 assert.match(panel,/recoverNamedBudget=requestedItem\?.type==="function_call"/);
 assert.match(panel,/if\(recoverNewBudget\|\|recoverNamedBudget\)callArgs=\{patientId:callArgs.patientId\}/);
 assert.match(panel,/budgetDraftTools.has\(item.name\)/);
 assert.match(panel,/item.name==="show_budget_draft"&&!isBudgetDisplayRequest/);
 const page=readFileSync(new URL("../app/page.tsx",import.meta.url),"utf8");
 const create=page.split('if(name==="open_budget_draft"){')[1].split('if(name==="show_budget_draft"){')[0];
 assert.match(create,/setBudgetHidden\(true\)/);
 assert.match(create,/bindBudgetDraft\(mode/);
 assert.doesNotMatch(create,/navigateTo\(|setModal\(|setPrintingBudgetId\(/);
 assert.match(create,/prepared:true,shown:false,saved:false/);
 const show=page.split('if(name==="show_budget_draft"){')[1].split('let origin:BudgetDraftOrigin;\n    try{origin=checkDraftOrigin();if(origin.patientId!==args.patientId')[0];
 assert.match(show,/navigateTo\("Ficha clínica",patient.id,"presupuestos"\)/);
 assert.match(show,/setBudgetHidden\(false\);setModal\(origin.mode\)/);
});
