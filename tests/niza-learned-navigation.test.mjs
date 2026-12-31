import {test} from "node:test";
import assert from "node:assert/strict";
import {chooseGuide} from "../lib/niza-guide-choice.ts";
import {action,currentScope,linkScope,resetDemonstrations,approved,conDemostracion,connectDemonstration,demoOrder,divergence,guideKey,hint,ordenDemostracion,readRuns,runKey,strategy} from "../lib/niza-demonstration.ts";

const now=Date.now();
const run=(actor,...codes)=>({actor,at:now,partial:false,steps:codes.map((code,index)=>({code,ms:index*200}))});
// Hitos de los casos de regresión. No son capturas clínicas ni transcripciones.
const start="Ficha · presupuestos",opened="Ventana de presupuesto abierta",closed="Ventana de presupuesto cerrada";
const reference=run("Profesional",start,"Mostrar borrador",opened,"Valor modificado","Cerrar",closed);

test("0f07084b · localizar el primer desvío al recuperar el editor, aunque la ruta se reúna más tarde",()=>{
 const attempt=run("Niza",start,"Borrador en pausa",opened,"Valor modificado","Cerrar",closed);
 const first=divergence(reference,attempt);
 assert.equal(first.row,2);
 assert.equal(first.previous.code,start);
 assert.equal(first.expected.code,opened);
 assert.equal(first.observed.code,"Borrador en pausa");
 assert.equal(first.rejoins.code,opened);
 assert.equal(divergence(reference,reference),null);
 const steps=strategy(reference);
 assert.equal(hint(steps,start,"","show_budget_draft","")?.control,"Mostrar borrador");
 assert.equal(hint(steps,start,"","show_budget_draft","")?.expect,opened);
 assert.equal(hint(steps,"Agenda","","show_budget_draft",""),undefined);
 assert.equal(hint(steps,start,"","save_budget_draft","Mostrar borrador"),undefined);
});
test("dbc24fe8 · la falta del hito de cierre es una desviación, no un permiso para repetir",()=>{
 const observed=run("Niza",start,opened,"Valor modificado","Cerrar");
 const first=divergence(reference,observed);
 assert.equal(first.observed,undefined);assert.equal(first.expected.code,closed);
 const steps=strategy(reference);
 assert.equal(hint(steps,start,"Ventana de presupuesto","close_window","")?.expect,closed);
 assert.equal(hint(steps,start,"Ventana","close_window",""),undefined);
 assert.equal(hint(steps,start,"","close_window",""),undefined);
});
test("Una guía requiere fuente humana completa, paso causal admisible y aprobación inequívoca sin vencimiento",()=>{
 assert.equal(approved([reference],String(now),now),reference);
 for(const other of [{...reference,partial:true},{...reference,actor:"Niza"},
  run("Profesional",start,"Guardar",opened),run("Profesional",start,"Mostrar borrador","Editar",opened),
  run("Profesional",start,"Clic",opened),run("Profesional",start,"Ventana abierta","Cerrar","Ventana cerrada")]){
  assert.deepEqual(strategy(other),[]);assert.equal(approved([other],String(now),now),undefined);
 }
 assert.equal(approved([reference],String(now),now-1),undefined);
 for(const at of [now+8*60*60*1000+1,now+366*86400000])assert.equal(approved([reference],String(now),at),reference);
 assert.equal(approved([reference,reference],String(now),now),undefined);
 assert.deepEqual(readRuns(JSON.stringify([run("Profesional","Control · no permitido")])),[]);
 assert.equal(action("Nombre libre de un botón"),"Clic");
 assert.equal(action("Agenda"),"Control · Agenda");
 const late=run("Profesional","Inicio",action("Agenda"),"Agenda");
 assert.equal(strategy(late)[0].expect,"Agenda");
 late.steps[2].ms=8000;assert.deepEqual(strategy(late),[]);
});
test("Demostración solo bajo orden directa del desarrollador, con cancelación y sin ejecutar escrituras",()=>{
 for(const text of ["No inicies la demostración","¿Puedes iniciar la demostración?", "Inicia la demostración y guarda","Detente","Guarda","Inicia la demos"])assert.equal(demoOrder(text),undefined);
 assert.equal(demoOrder("Niza, observa cómo hago este presupuesto y aprende."),"teacher");
 assert.equal(demoOrder("Inicia la demostración de Niza"),"attempt");
 assert.equal(demoOrder("La última demostración funcionó, aprueba la guía."),"approve");
 assert.equal(demoOrder("Aprueba la guía"),undefined);
 assert.equal(demoOrder("Descartar demostración"),"discard");
 assert.equal(demoOrder("Detén y guarda la demostración"),"finish");
 assert.equal(demoOrder("Desactiva la guía de demostración"),"disable");
 assert.equal(ordenDemostracion("Inicia la demostración",false),false);
 assert.equal(ordenDemostracion("Inicia la demostración",true),false);
});
test("La guía orienta la inspección de voz y chat solo cuando coincide el control y hay atasco",()=>{
 const originalDoc=Object.getOwnPropertyDescriptor(globalThis,"document");
 const originalStorage=Object.getOwnPropertyDescriptor(globalThis,"sessionStorage");
 const active=new Map();
 const saved={id:"a".repeat(64),approvedAt:now-366*86400000,enabled:true,steps:strategy(reference)};
 const disconnect=connectDemonstration({screen:()=>start,handle:()=>true,guides:()=>[saved]});
 try{
  Object.defineProperty(globalThis,"document",{value:{hidden:false,querySelectorAll:()=>[]},configurable:true});
  Object.defineProperty(globalThis,"sessionStorage",{value:{getItem:k=>active.get(k),removeItem:k=>active.delete(k),setItem:(k,v)=>active.set(k,v)},configurable:true});
  const args={query:"Mostrar borrador"};
  const blocked=JSON.stringify({uiIssue:"ui_missing",done:false});
  const assisted=JSON.parse(conDemostracion("find_ui_element",blocked,true,args));
  assert.equal(assisted.demonstration.expect,opened);
  assert.equal(assisted.done,false);assert.equal(assisted.uiIssue,"ui_missing");
  assert.equal(conDemostracion("find_ui_element",blocked,false,args),blocked);
  assert.equal(conDemostracion("find_ui_element",blocked,true,{query:"otro"}),blocked);
  for(const flag of ["blocked","needsConfirmation","needsVoiceConfirmation","pressed","done","uncertain","saved","cancelled","verified","error","visualVerified"]){
   const value=JSON.stringify({uiIssue:"ui_missing",[flag]:true});
   assert.equal(conDemostracion("find_ui_element",value,true,args),value);
  }
  for(const [tool,result] of [["look_at_screen",{done:true,uiIssue:"ui_missing"}],["find_ui_element",{done:true,total:0,matches:[]}],["list_buttons",{buttons:[],fields:[],selects:[]}]]){
   const raw=JSON.stringify(result);
   assert.equal(JSON.parse(conDemostracion(tool,raw,true,args)).demonstration.expect,opened);
   assert.equal(conDemostracion(tool,raw,true,{...args,context:"otra"}),raw);
   assert.equal(conDemostracion(tool,raw,true,{}),raw);
  }
  saved.enabled=false;
  active.set(guideKey,String(now));active.set(runKey,JSON.stringify([reference]));
  assert.equal(conDemostracion("find_ui_element",blocked,true,args),blocked);
  assert.equal(linkScope("scopeA"),true);
  active.set(guideKey,"1");active.set(runKey,"[]");active.set(runKey+".start","1");
  assert.equal(currentScope("scopeA"),true);linkScope("scopeA");assert.ok(active.has(guideKey));
  assert.ok(linkScope("scopeB"));assert.equal(currentScope("scopeA"),false);
  assert.ok(!active.has(guideKey)&&!active.has(runKey)&&!active.has(runKey+".start"));
  resetDemonstrations();assert.equal(currentScope("scopeB"),false);
 }finally{
  disconnect();
  if(originalDoc)Object.defineProperty(globalThis,"document",originalDoc);else delete globalThis.document;
  if(originalStorage)Object.defineProperty(globalThis,"sessionStorage",originalStorage);else delete globalThis.sessionStorage;
 }
});

test("Varias guías pueden compartir un paso, pero Niza no debe adivinar entre destinos incompatibles",()=>{
 const step={from:"Agenda",dialog:"",control:"Volver",expect:"Inicio"};
 assert.equal(hint([step,{...step}],"Agenda","","press_button","Volver"),step);
 assert.equal(hint([step,{...step,expect:"Pacientes"}],"Agenda","","press_button","Volver"),undefined);
});

test("Voz y chat eligen entre varias guías solo en la revisión mostrada, sin interpretar cifras clínicas",()=>{
 const guides=["a","b"].map(k=>({id:k.repeat(64),enabled:true,approvedAt:now,steps:strategy(reference)}));
 const decide=(text,pending,revision="actual",at=now)=>chooseGuide(demoOrder(text),guides,revision,pending,at);
 const ask=decide("Niza, desactiva la guía de demostración");
 assert.match(ask.message,/Qué guía/);
 assert.equal(ask.change,undefined);
 for(const text of ["2","la segunda","sí","no desactives la guía","guía 2 y guarda","¿La guía dos?"])
  assert.equal(demoOrder(text),undefined);
 for(const text of ["la guía dos","la segunda guía","la guía número 2"]){
  assert.deepEqual(decide(text,ask.pending).change,{op:"disable",id:guides[1].id});
  assert.equal(decide(text,ask.pending,"otra").change,undefined);
  assert.equal(decide(text,ask.pending,"actual",now+61000).change,undefined);
  assert.equal(decide(text).change,undefined);
 }
 guides[1].enabled=false;
 assert.deepEqual(decide("Reactiva la guía").change,{op:"enable",id:guides[1].id});
 const remove=decide("Elimina la guía de demostración");
 const confirm=decide("La guía dos",remove.pending);
 assert.equal(confirm.change,undefined);
 assert.equal(decide("Confirmo eliminar la guía dos",remove.pending).change,undefined);
 assert.equal(decide("Confirmo eliminar la guía uno",confirm.pending).change,undefined);
 assert.deepEqual(decide("Confirmo eliminar la guía dos",confirm.pending).change,{op:"remove",id:guides[1].id});
 assert.equal(decide("Cancela el cambio de guía",confirm.pending).pending,undefined);
});
