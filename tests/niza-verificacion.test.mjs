import test from "node:test";
import assert from "node:assert/strict";
import {ClinicalMonitor} from "../lib/niza-operation-client.ts";
import {tools,validOperation} from "../lib/niza-operations.ts";
import {learningReport} from "../lib/niza-learning.ts";

const buttons={buttons:["Ajustes"],fields:[],selects:[]};
function run(order,tool,data,args={}){
  const rows=[],m=new ClinicalMonitor(e=>rows.push(e));
  m.intent.heard(1,"hands",order);
  const op=m.begin(tool,"hands",performance.now(),()=>[],undefined,args);
  op.finish(data);op.finish(data);
  m.intent.reply("Resultado.",true);
  m.stop("closed");
  assert.ok(rows.every(e=>validOperation(e)));
  return rows;
}
test("list_buttons distingue controles, pantalla vacía y errores",()=>{
  for(const data of [buttons,{...buttons,buttons:[]}]){
    const [op,intent]=run("Dime qué botones hay en pantalla","list_buttons",data);
    assert.equal(op.result,"read");
    assert.equal(intent.result,"intent_met");
  }
  for(const data of [{ok:true},{...buttons,fields:null},{...buttons,error:"error"},{...buttons,ok:false}]){
    const [op,intent]=run("Lista los botones","list_buttons",data);
    assert.notEqual(op.result,"read");
    assert.notEqual(intent?.result,"intent_met");
  }
});

import {outcome,reviewMatches} from "../lib/niza-verification.ts";

test("el catálogo completo distingue bloqueo, resultado sin prueba y orden no reconocida",()=>{
  const names=Object.keys(tools).filter(t=>!t.startsWith("stall_")&&!["intent_review","unknown_tool"].includes(t));
  assert.ok(names.length>=141);
  for(const tool of names){
    const [denied,intent]=run("Petición ambigua PRIVADO",tool,{blocked:true,error:"PRIVADO"});
    assert.equal(outcome(denied),"failed",tool);
    assert.equal(intent.result,"intent_unclear",tool);
    assert.doesNotMatch(JSON.stringify([denied,intent]),/PRIVADO/);
    const [noProof]=run("Petición ambigua",tool,{ok:true});
    assert.notEqual(outcome(noProof),"confirmed",tool);
  }
});

test("manos libres verifica las seis acciones observadas sin conservar contenido",()=>{
  const plan={found:true,ready:true,reviewId:"PRIVADO",revision:"PRIVADO",transcript:"PRIVADO"};
  for(const [order,tool,output] of [
    ["Busca al paciente de prueba","find_patient",{foundInApp:true,matchCount:1}],
    ["Abre la ficha","open_patient_record",{internalAccess:true,patientId:9123456,ok:true}],
    ["Cambia el motor","select_engine",{loaded:true,engineMatched:true}],
    ["Prepara una evolución","structure_clinical_evolution",{...plan,prepared:true}],
    ["Consulta la revisión","get_clinical_review_plan",plan],
    ["Modifica el borrador","amend_clinical_review",{updated:true,amendmentMatched:true}]
  ]){
    const [action,goal]=run(order,tool,output);
    assert.equal(outcome(action),"confirmed",tool);
    assert.equal(goal.result,"intent_met",tool);
    assert.doesNotMatch(JSON.stringify([action,goal]),/PRIVADO|9123456/);
  }
  assert.ok(reviewMatches(plan,"PRIVADO","PRIVADO"));
  assert.ok(!reviewMatches(plan,"otro","PRIVADO"));
  assert.ok(!reviewMatches(plan,"PRIVADO","otro"));
  assert.ok(!reviewMatches(plan,"PRIVADO","PRIVADO","2026-12-24"));
  assert.ok(!reviewMatches({...plan,inProgress:true},"PRIVADO"));
  for(const [name,data] of [
    ["amend_clinical_review",{updated:true,amendmentMatched:false}],
    ["select_engine",{loaded:true,engineMatched:false}],
    ["structure_clinical_evolution",{prepared:true}],
    ["open_patient_record",{shown:true}],
    ["register_budget_payment",{done:true}],
    ["create_appointment",{ok:true,updated:true}],
    ["save_clinical_review",{saved:true,verified:false}]
  ])assert.notEqual(outcome(run("Orden",name,data)[0]),"confirmed",name);
});

test("crear y modificar son objetivos distintos, el resultado técnico no basta",()=>{
  const [action,goal]=run("Modifica el borrador","structure_clinical_evolution",
    {prepared:true,found:true,ready:true,revision:"r",reviewId:"x"});
  assert.equal(outcome(action),"confirmed");
  assert.equal(goal.result,"different_action");
  assert.equal(run("Baja la pantalla","scroll_screen",{done:true,moved:true},{direction:"up"})[1].result,"unverified");
  assert.equal(run("Baja la pantalla","scroll_screen",{done:true,moved:true},{direction:"down"})[1].result,"intent_met");
  assert.equal(run("Consulta el estado de caja","get_cash_status",{verified:true})[1].result,"intent_met");
  assert.equal(run("Lista los botones y baja la pantalla","list_buttons",buttons)[1].result,"partial");
  assert.equal(run("No listes los botones","list_buttons",buttons)[1].result,"intent_unclear");
});

test("el informe conserva las cinco categorías, sin convertir historiales neutros en éxitos",()=>{
  const [base]=run("Lista los botones","list_buttons",buttons);
  const now=Date.now(),build=now-1000;
  const events=["read","failed","read","waiting","cancelled"].map((result,i)=>({
    ...base,id:crypto.randomUUID(),build,result,points:i===0?base.points:[]}));
  const report=learningReport(events,false,now);
  assert.deepEqual(report.comparisons[0].outcomes.after,{confirmed:1,failed:1,unchecked:1,pending:1,cancelled:1});
  assert.equal(report.verified.length,1);
  assert.equal(report.failures.length,1);
  assert.equal(report.comparisons[0].trend,"insufficient");
  assert.equal(report.excluded,0);
});
