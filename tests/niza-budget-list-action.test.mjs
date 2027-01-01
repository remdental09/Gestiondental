import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isActiveBudgetDiscardRequest, isListedBudgetControl, listedBudgetOrder, sameListedBudgetDrafts, visibleListedBudgetDrafts } from "../lib/niza-budget-list-action.ts";
import { budgetDiscardAuthorization } from "../lib/niza-budget-presentation.ts";
import { runBudgetSave } from "../lib/niza-budget-save.ts";
import { askVoiceConfirmation, takeVoiceConfirmation } from "../lib/live-voice-confirm.ts";

const a={draftId:"draft-a",patientId:7,label:"Plan ficticio · Control"};
const b={draftId:"draft-b",patientId:7,label:"Plan ficticio · Corona"};
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");

test("órdenes completas de la lista se reconocen sin autorizar dudas o referencias ajenas",()=>{
  for(const text of ["Guárdalo","Guarda el presupuesto","Guárdalo sin precio","Pulsa Guardar","Guárdalo y envíalo"])
    assert.equal(listedBudgetOrder(text,[a])?.action,"save",text);
  for(const text of ["Descártalo","Descarta este borrador","¿Puedes descartarlo?","Elimínalo","Bórralo","Pulsa Descartar"]){
    assert.equal(isActiveBudgetDiscardRequest(text),true,text);
    assert.equal(listedBudgetOrder(text,[a])?.action,"discard",text);
    assert.equal(budgetDiscardAuthorization({text,approved:false,orderTurn:null,turn:1}),"order");
  }
  for(const text of ["No lo guardes","No lo descartes","¿Por qué no guarda?","Descarta el presupuesto de otra ficha","Cuando termine, descártalo","Elimina los otros 3","Sí"])
    assert.equal(listedBudgetOrder(text,[a]),null,text);
  assert.equal(listedBudgetOrder("Guárdalo",[]),null);
});

test("solo se toma la lista visible de la ficha y se rechazan cambios o duplicados",()=>{
  const row=d=>({dataset:{nizaBudgetDraftId:d.draftId,nizaBudgetDraftLabel:d.label}});
  const list={dataset:{nizaBudgetDraftList:"7"},closest:()=>null,getClientRects:()=>[{}],querySelectorAll:()=>[row(a),row(b)]};
  const root={querySelectorAll:()=>[list]};
  assert.deepEqual(visibleListedBudgetDrafts(root,7),[a,b]);
  assert.deepEqual(visibleListedBudgetDrafts(root,8),[]);
  assert.deepEqual(visibleListedBudgetDrafts({querySelectorAll:()=>[{...list,closest:()=>({})}]},7),[]);
  assert.deepEqual(visibleListedBudgetDrafts({querySelectorAll:()=>[{...list,querySelectorAll:()=>[row(a),row(a)]}]},7),[]);
  assert.equal(sameListedBudgetDrafts([a,b],[b,a]),true);
  assert.equal(sameListedBudgetDrafts([a],[b]),false);
  assert.equal(sameListedBudgetDrafts([a],[a,b]),false);
});

test("guardar usa el borrador mostrado y vuelve a comprobar su identidad antes de escribir",async()=>{
  const calls=[];
  let visible=[b];
  const target=listedBudgetOrder("Guárdalo",[b]).drafts[0];
  const result=await runBudgetSave({text:()=>"Guárdalo",supplied:{draftId:target.draftId,patientId:target.patientId},
    activePatient:target.patientId,editorControl:true,confirmed:false,
    current:()=>sameListedBudgetDrafts([target],visible),offerConfirmation:()=>{throw Error("No debe preguntar otra vez");},
    handler:async(name,args)=>{
      calls.push({name,args});
      return name==="get_budget_draft"?{ok:true,draftId:b.draftId,patientId:7,revision:"3"}:{ok:true,saved:true,verified:true,draftId:b.draftId};
    }});
  assert.equal(result.verified,true);
  assert.deepEqual(calls,[{name:"get_budget_draft",args:{draftId:"draft-b",patientId:7}},
    {name:"save_budget_draft",args:{draftId:"draft-b",patientId:7,revision:"3"}}]);
  visible=[a,b];
  assert.equal(sameListedBudgetDrafts([target],visible),false);
});

test("descartar pide un solo sí para los identificadores exactos",()=>{
  const exact={patientId:7,draftIds:[b.draftId]};
  const q=askVoiceConfirmation("discard_budget_draft",exact,"¿Descartar el borrador ficticio?");
  assert.equal(takeVoiceConfirmation("discard_budget_draft",{...exact,draftIds:[a.draftId],confirmationId:q.confirmationId}),false);
  const next=askVoiceConfirmation("discard_budget_draft",exact,"¿Descartar el borrador ficticio?");
  assert.equal(takeVoiceConfirmation("discard_budget_draft",{...exact,confirmationId:next.confirmationId}),true);
  assert.equal(takeVoiceConfirmation("discard_budget_draft",{...exact,confirmationId:next.confirmationId}),false);
});

test("los controles de lista se enrutan al motor y la confirmación manual no bloquea el navegador",()=>{
  const panel=read("components/gpt-live-panel.tsx"),list=read("components/budget-open-drafts.tsx");
  assert.match(panel,/listedBudgetOrder\(utteranceRef.current,listedAtCall\)/);
  assert.match(panel,/listTarget\?\{draftId:listTarget.draftId,patientId:listTarget.patientId\}/);
  assert.match(panel,/needsChoice:true,reason:"several_drafts"/);
  assert.match(panel,/\(!listOrder\|\|listCurrent\(\)\)/);
  assert.match(list,/data-niza-budget-draft-list=\{patientId\}/);
  assert.match(list,/AlertDialogContent/);
  assert.doesNotMatch(list,/window\.confirm/);
  const button={matches:()=>true,closest:()=>({}),getAttribute:()=>null,textContent:"Descartar"};
  assert.equal(isListedBudgetControl({ref:"e1"},()=>button),true);
  assert.equal(isListedBudgetControl({ref:"e1"},()=>({...button,closest:()=>null})),false);
  assert.equal(isListedBudgetControl({label:"Abrir"},()=>null),true);
});
