import test from "node:test";
import assert from "node:assert/strict";
import {nextReasoning,requiredReasoning} from "../lib/live-adaptive-reasoning.ts";
import {checkBudgetEditCycle} from "../scripts/check-niza-budget-edit-cycle.mjs";

test("86cf12b9 · cinco lecturas previas sin rebajar el nivel para la edición",async()=>{
  assert.deepEqual(await checkBudgetEditCycle(),{retries:0,changes:[],guard:true});
});
test("las ambigüedades mantienen nivel alto y una lectura ajena conserva la política habitual",()=>{
  for(const name of ["get_budget_draft","search_budget_tariffs","resume_budget_draft","open_budget_draft","validate_budget_draft"]){
    for(const level of ["low","medium","high"])
      assert.equal(nextReasoning(name,'{"ok":true}',level),level);
    assert.equal(nextReasoning(name,'{"ambiguous":true}',"medium"),"high");
    assert.equal(requiredReasoning(name,"high"),"low");
  }
  assert.equal(nextReasoning("list_agenda",'{"ok":true}',"medium"),"low");
  assert.equal(requiredReasoning("make_budget","high"),"high");
});

import {checkBudgetReview} from "../scripts/check-niza-budget-edit-cycle.mjs";
import {namedPriceEdit,rememberBudget} from "../lib/niza-budget-revision.ts";
import {applyOneStep} from "../lib/budget-one-step.ts";

test("corrección de precio, negativa y acuse tardío en escenarios aislados",()=>{
  assert.deepEqual(checkBudgetReview(),{rows:1,amount:90000,tariff:120000,agreed:true,revoked:true,verified:1,unsupported:false});
});
test("precio por nombre sobre fila valorada mantiene pieza e identidad, sin duplicar ni elegir entre dos filas",()=>{
  const target={patientId:1,draftId:"example",revision:"2"};
  const item={label:"Control",teeth:[12],amount:120000,unitPrice:120000,quantity:1,itemId:crypto.randomUUID(),phase:"A"};
  const hist=items=>rememberBudget([],{ok:true,status:"ready",...target,items},5);
  const input=()=>({...target,target:"en_curso",items:[{treatment:"Control",price:"90 mil"}]});
  const order="Cambia el valor del control a 90 mil";
  const h=hist([item]),body=input();
  assert.equal(namedPriceEdit(h,body,5,order),true);
  const result=applyOneStep([item],body.items,{tariffs:[],numbering:"fdi",requireTariff:true});
  assert.equal(result.added,0);
  assert.equal(result.updated,1);
  assert.equal(result.items[0].itemId,item.itemId);
  assert.deepEqual(result.items[0].teeth,[12]);
  assert.equal(result.items[0].amount,90000);
  for(const [snap,c,extra,ask] of [[h,6,{}],[h,5,{revision:"1"}],[h,5,{patientId:7}],
    [hist([item,item]),5,{}],
    [hist([item,{...item,label:"Control de implante"}]),5,{},"Cambia el precio del control de implante a 90 mil"],
    [h,5,{},"Cambia el control de la 24 a 90 mil"],[h,5,{},"Cambia el control de la pieza 24 a 90 mil"]]){
    const candidate={...input(),...extra};
    assert.equal(namedPriceEdit(snap,candidate,c,ask??order),"edit_target_unclear");
    assert.deepEqual(candidate.items,input().items);
  }
  assert.equal(namedPriceEdit(h,input(),5,"Agrega otro control a 90 mil"),undefined);
});
