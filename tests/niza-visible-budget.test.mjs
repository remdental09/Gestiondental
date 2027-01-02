import test from "node:test";
import assert from "node:assert/strict";
import { directDraftView, explicitMobileDisplay } from "../lib/live-show-phrase.ts";
import { draftViewRoute } from "../lib/niza-budget-coordinator.ts";
import { isBudgetDisplayRequest } from "../lib/niza-budget-presentation.ts";
import { settledDraftView } from "../lib/live-transcript-turn.ts";
import { resumesWork } from "../lib/live-order-resume.ts";

const ask="Muéstramelo. Muéstramelo que no lo veo.";
const route=(tool,text=ask,args={},patient=4,owner=4,id="d")=>draftViewRoute(tool,JSON.stringify(args),text,patient,owner,id);
test("Una repetición explicando que no ve el borrador sigue siendo solo una petición de vista",()=>{
  for(const text of [ask,"Muéstramelo que no lo veo","Ábrelo, porque todavía no lo veo","Enséñame el borrador, no lo veo en pantalla"]){
    assert.ok(directDraftView(text),text);
    assert.ok(explicitMobileDisplay(text),text);
    assert.ok(isBudgetDisplayRequest(text,true),text);
    assert.ok(settledDraftView(text,500,700,2000),text);
    assert.ok(!settledDraftView(text,500,700,1200),text);
    assert.ok(resumesWork(text),text);
    for(const tool of ["show_budget_draft","get_budget_draft","list_budget_drafts","open_budget_draft","find_ui_element","get_screen_state","look_at_screen"]){
      const call=route(tool,text);
      assert.equal(call?.name,"show_budget_draft",tool);
      assert.deepEqual(JSON.parse(call.arguments),{patientId:4,draftId:"d"});
    }
  }
  assert.equal(isBudgetDisplayRequest(ask,false),false);
  assert.equal(directDraftView(ask,false),false);
});
test("No se selecciona otro borrador ni se transforman acciones, condiciones o retiradas",()=>{
  for(const text of ["no lo veo","no quiero verlo","no me lo muestres","si no lo veo muéstramelo","muéstramelo que no lo veo, espera","el paciente dijo muéstramelo","muéstrame la ficha","muéstrame el presupuesto anterior","abre otro borrador","muéstramelo y guárdalo","muéstramelo, no, mejor no"]){
    assert.equal(route("show_budget_draft",text),undefined,text);
  }
  for(const args of [{patientId:7},{draftId:"e"},{confirmationId:"old"},{budgetId:1},{newDraft:true},{ref:"a"},{query:"otro borrador"},{offset:1}]){
    assert.equal(route("show_budget_draft",ask,args),undefined);
  }
  for(const name of ["save_budget_draft","send_budget_email","discard_budget_draft","edit_budget_draft","make_budget","click"])assert.equal(route(name),undefined);
  assert.equal(route("show_budget_draft",ask,{},5),undefined);
  assert.equal(route("show_budget_draft",ask,{},4,4,null),undefined);
});
test("El rescate usa el editor por identidad solo ante destino inequívoco",()=>{
  for(const [tool,args] of [["press_button",{label:"Mostrar borrador"}],["click",{label:"Abrir",expect:"Borrador de presupuesto"}],["find_ui_element",{query:"Abrir borrador"}]]){
    const call=route(tool,ask,args);
    assert.deepEqual(call,{name:"show_budget_draft",arguments:JSON.stringify({patientId:4,draftId:"d"})});
  }
  for(const args of [{label:"Abrir"},{label:"Eliminar"},{label:"Mostrar borrador",ref:"a"},{label:"Mostrar borrador",context:"otro"},{label:"Mostrar borrador",expect:"ficha"},{label:"Mostrar borrador",confirmationId:"id"}])assert.equal(route("press_button",ask,args),undefined);
});
