import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { budgetEditorSaveKey, isBudgetEditorSaveControl } from "../lib/niza-budget-ui-save.ts";
import { isBudgetSaveRequest, isActiveBudgetSaveRequest, isBudgetUndefinedValueAuthorization, isBudgetPatientNavigationRequest } from "../lib/niza-budget-presentation.ts";
import { isBudgetEmailRequest } from "../lib/live-budget-delivery.ts";

test("la orden compuesta conserva la intención de guardar y la solicitud de correo",()=>{
  for(const phrase of ["Ok guarda y envíalo","Guárdalo y envíalo","Guarda el presupuesto y envíalo"]){
    assert.equal(isBudgetSaveRequest(phrase),true,phrase);
    assert.equal(isActiveBudgetSaveRequest(phrase),true,phrase);
    assert.equal(isBudgetEmailRequest(phrase,true),true,phrase);
    assert.equal(isBudgetUndefinedValueAuthorization(phrase),false,phrase);
  }
  assert.equal(isBudgetUndefinedValueAuthorization("Guárdalo sin precio y envíalo"),true);
  for(const phrase of ["No guardes el presupuesto y envíalo","Guarda la receta y envíala","Cuando esté listo, guárdalo y envíalo"])
    assert.equal(isBudgetSaveRequest(phrase),false,phrase);
});

test("solo el Guardar del editor activo se dirige al motor de presupuestos",()=>{
  const button=(text,tag=true)=>({textContent:text,getAttribute:()=>null,matches:()=>tag});
  const save=button("Guardar"), close=button("Cerrar"), other=button("Guardar");
  const dialog={hasAttribute:name=>name==="data-niza-budget-editor",contains:el=>[save,close].includes(el)};
  const refs=ref=>({e1:save,e2:close,e3:other})[ref]??null;
  const check=(name,args,d=dialog)=>isBudgetEditorSaveControl(name,args,d,refs);
  assert.equal(check("press_button",{label:"Guardar"}),true);
  assert.equal(check("click",{ref:"e1"}),true);
  assert.equal(check("click",{ref:"e2"}),false);
  assert.equal(check("click",{ref:"e3",label:"Guardar"}),false);
  assert.equal(check("click",{ref:"e1",hover:true}),false);
  assert.equal(check("click",{label:"Guardar cambios de otra ficha"}),false);
  assert.equal(check("press_button",{label:"Guardar"},{...dialog,hasAttribute:()=>false}),false);
  assert.equal(check("type_text",{label:"Guardar"}),false);
});

test("el editor y el ejecutor comparten la ruta de guardado verificado",()=>{
  const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
  assert.match(read("app/page.tsx"),/data-niza-budget-editor=\{\(modal==="budget"\|\|modal==="editBudget"\)/);
  const panel=read("components/gpt-live-panel.tsx");
  assert.match(panel,/isBudgetEditorSaveControl\(requestedItem.name,JSON.parse\(requestedItem.arguments\|\|"\{\}"\),activeDialog\(\),elementForRef\)/);
  assert.match(panel,/recoverBudgetSave \? \{\.\.\.requestedItem,name:"save_budget_draft"\}/);
  assert.match(panel,/result=await runBudgetSave\(/);
});

test("una orden de presupuesto no autoriza abrir secciones o fichas automáticamente",()=>{
  for(const phrase of ["¿Puedes hacer un presupuesto para el paciente?","Guarda y envíalo","Muéstrame el presupuesto","No abras la ficha"])
    assert.equal(isBudgetPatientNavigationRequest(phrase),false,phrase);
  for(const phrase of ["Abre la ficha del paciente","Muéstrame la ficha","Ir a la agenda"])
    assert.equal(isBudgetPatientNavigationRequest(phrase),true,phrase);
});


test("la orden referencial se ata al editor capturado y no a un borrador recordado",()=>{
  for(const phrase of ["Guárdalo","Pulsa Guardar","¿Puedes hacer clic en el botón Guardar?","Guárdalo sin precio"])
    assert.equal(budgetEditorSaveKey("editor-b",false,phrase),"editor-b",phrase);
  for(const phrase of ["No pulses Guardar","¿Por qué falla Guardar?","Guarda el presupuesto de otra ficha"])
    assert.equal(budgetEditorSaveKey("editor-b",false,phrase),null,phrase);
  assert.equal(budgetEditorSaveKey("editor-b",true,""),"editor-b");
  assert.equal(budgetEditorSaveKey(null,true,"Guárdalo"),null);
});
