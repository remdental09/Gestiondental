import test from "node:test";
import assert from "node:assert/strict";
import { draftViewChoices, planDraftView, RecentDraftView } from "../lib/niza-draft-display.ts";
import { draftViewRoute } from "../lib/niza-draft-view-route.ts";
import { resumesWork } from "../lib/live-order-resume.ts";
import { voiceOutcome } from "../lib/niza-operation-voice.ts";

const draft={patientId:7,draftId:"A"}, next={...draft,draftId:"B"};
const plan=(text,extra={})=>planDraftView({screen:7,active:draft,listed:[],args:{},text,
  desktopVoice:true,partial:true,answered:false,retry:false,...extra});

test("Solo en PC con pantalla, una petición de Live y un fragmento estable bastan para la vista identificada",()=>{
  for(const extra of [{},{active:null,listed:[draft]}])
    assert.deepEqual(plan("El borrador",extra),{kind:"show",source:"voice",target:draft});
  for(const extra of [{desktopVoice:false},{partial:false},{active:null},{active:null,args:draft}])
    assert.notEqual(plan("El borrador",extra).kind,"show");
  assert.equal(plan("Sí",{answered:true}).source,"answer");
  assert.notEqual(plan("Sí").kind,"show");
  assert.notEqual(plan("No",{answered:true}).kind,"show");
});

test("Peticiones expresas en voz y chat se limitan a mostrar el borrador",()=>{
  for(const text of ["Muéstrame el presupuesto","¿Podrías abrirlo?","¿Me puedes abrirlo?","Sí, muéstramelo",
    "No lo veo aún, ábrelo","Muéstramelo que no lo veo","Solo muéstrame el borrador",
    "Muéstrame el presupuesto antes de guardarlo","Muéstramelo sin guardar","Ábrelo de nuevo",
    "Muéstrame la cotización","Muéstrame el borrador de presupuesto","Muéstrame el presupuesto en la pantalla",
    "Muéstramelo ahora","Vuelve a mostrármelo","Vuelve a mostrarme el borrador","Muéstrame el presupuesto nuevamente"])
    assert.deepEqual(plan(text,{desktopVoice:false,partial:false}),{kind:"show",source:"request",target:draft},text);
  assert.ok(resumesWork("No lo veo aún, ábrelo"));
  assert.ok(!resumesWork("No lo veo aún"));
});

test("Las negativas, otros destinos y otras acciones no abren el editor, aunque haya una vista reciente",()=>{
  for(const text of ["","No lo abras","Detente","no lo veo pero no lo abras","No lo veo, espera","Solo dime el total",
    "Guarda el presupuesto","Envía el presupuesto","Cambiar el valor del presupuesto","Si te digo ábrelo",
    "El paciente dijo muéstramelo","Muéstrame la ficha","Abre la radiografía","ver el odontograma",
    "Abre la anamnesis","¿Está abierto el presupuesto?","Muéstrame la imagen","Muéstrame el presupuesto de ayer",
    "Muéstrame el presupuesto anterior","Muéstrame el presupuesto de otro paciente","Muéstrame el PDF del presupuesto"])
    for (const partial of [true,false]) assert.notEqual(plan(text,{retry:true,partial}).kind,"show",text);
});

test("Se comprueba la ficha y el borrador de origen y se rechazan argumentos ajenos a la vista",()=>{
  for(const [extra,reason] of [
    [{screen:9},"patient_mismatch"],[{args:{patientId:9}},"patient_mismatch"],[{args:next},"editor_changed"],
    [{listed:[next]},"editor_changed"],[{listed:[draft,next]},"several_drafts"],
    [{listed:[draft,next],active:null,args:next},"several_drafts"],
    [{screen:undefined,active:null,args:draft},"draft_identity_invalid"],
    [{args:{save:true}},"draft_identity_invalid"],[{args:{draftId:" "}},"draft_identity_invalid"],
    [{args:{patientId:"7"}},"draft_identity_invalid"],[{active:null,screen:undefined},"draft_identity_invalid"]
  ]) assert.deepEqual(plan("Muéstrame el presupuesto",extra),{kind:"stop",reason});
});

test("El aviso solo recupera la misma presentación durante el turno actual o el siguiente y sin pausa ni cambio de vista",()=>{
  const recent=new RecentDraftView();
  const now={at:200,scope:1,section:"patient",tab:"budgets",turn:1,pause:0};
  assert.equal(recent.matches(draft,now),false);
  recent.remember(draft,now);
  assert.ok(recent.matches(draft,{...now,turn:2,at:30200}));
  for (const extra of [{scope:2},{turn:0},{turn:3},{at:199},{at:30201},{pause:1},{tab:"clinical"},{section:"home"}])
    assert.ok(!recent.matches(draft,{...now,...extra}));
  for(const target of [next,null,{...draft,patientId:8}]) assert.ok(!recent.matches(target,now));
  for(const text of ["No lo veo aún","todavía no aparece","sigo sin verlo","no veo el presupuesto"]){
    assert.equal(plan(text).kind,"stop");
    assert.equal(plan(text,{active:null,retry:true}).kind,"stop");
    assert.deepEqual(plan(text,{retry:recent.matches(draft,now)}),{kind:"show",target:draft,source:"retry"});
    const route=(name,raw="{}",retry=true)=>draftViewRoute(name,raw,text,7,7,"A",retry);
    assert.equal(route("get_budget_draft","{}",false),undefined);
    assert.equal(route("get_budget_draft",JSON.stringify(next)),undefined);
    for(const name of ["save_budget_draft","discard_budget_draft","send_budget_email","edit_budget_draft","click"])
      assert.equal(route(name),undefined);
    for(const name of ["show_budget_draft","get_budget_draft","look_at_screen"])
      assert.deepEqual(route(name),{name:"show_budget_draft",arguments:JSON.stringify(draft)});
  }
  recent.clear();
  assert.ok(!recent.matches(draft,now));
});

test("La elección de la consulta se limita a las referencias recientes verificadas de una sola ficha",()=>{
  const start={at:300,scope:3,section:"Inicio",turn:4,pause:0};
  const rows=[next,draft].map(row=>({...row,status:"draft",title:"Prueba"}));
  const options=draftViewChoices({drafts:rows},7,start);
  const choices=options({...start,turn:6});
  assert.deepEqual(choices,[next,draft]);
  const input={active:null,screen:undefined,choices,args:{draftId:"A"}};
  assert.deepEqual(plan("¿Puedes abrirlo?",input),{kind:"show",source:"request",target:draft});
  for(const extra of [{args:{}},{args:{draftId:"C"}},{screen:8},{active:next},{args:{...draft,patientId:8}}])
    assert.equal(plan("¿Puedes abrirlo?",{...input,...extra}).kind,"stop");
  for(const text of ["El borrador","No lo veo aún","Detente","Guarda el primero"])
    assert.equal(plan(text,{...input,retry:true}).kind,"stop");
  for(const extra of [{at:30301},{turn:7},{scope:4},{pause:1},{section:"Otra"}])
    assert.equal(options({...start,...extra}),undefined);
  for(const second of [rows[0],{...rows[1],patientId:8},{...rows[1],status:"saved"}])
    assert.equal(draftViewChoices({drafts:[rows[0],second]},7,start),undefined);
});

test("Diagnóstico distingue rescate de visibilidad verificada",()=>{
  for(const ok of [true,false]){
    const steps=[];
    voiceOutcome("show_budget_draft",{editorRescueAttempted:true,editorRescued:ok,visualVerified:ok},[],
      (stage,code)=>steps.push([stage,code]));
    assert.deepEqual(steps,[["dom_rescue",ok?"ok":"failed"],["draft_visible",ok?"ok":"failed"]]);
  }
});
