import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {dispatchPlan,decodeOrder,DispatchSignal,closeDispatch} from "../lib/niza-dispatch.ts";
import {tools} from "../lib/niza-operations.ts";
import {TurnEffects,executionPolicy} from "../lib/niza-execution.ts";
import {EngineSwitch,ENGINE_CONFIRM_MS} from "../lib/niza-engines.ts";
import {runCausalLab} from "../lib/niza-causal-lab.ts";
import {validCausalTimeline} from "../lib/niza-causal-trace.ts";

test("las 162 rutas comparten política sin conceder permisos por la clasificación",()=>{
  assert.equal(Object.keys(tools).length,162);
  for(const name of Object.keys(tools)){
    const plan=dispatchPlan(name,{});
    assert.deepEqual(plan.policy,executionPolicy(name,{}),name);
    if(plan.queueRead||plan.detached||plan.policy.retryRead)assert.equal(plan.policy.kind,"read",name);
    if(plan.policy.reservation!=="none")assert.ok(plan.requiresRecords,name);
    assert.equal(dispatchPlan(name,decodeOrder("[]")).queueRead,false);
  }
  for(const raw of ["null","5","{"])assert.equal(decodeOrder(raw),undefined);
  assert.equal(dispatchPlan("get_patient_record",{patientId:7}).requiresRecords,false);
  assert.equal(dispatchPlan("get_patient_record",{}).requiresRecords,true);
  assert.equal(dispatchPlan("get_budget_operation_status",{}).queueRead,false);
  assert.equal(dispatchPlan("select_engine",{}).requiresRecords,false);
  for(const name of ["fill_clinical_document","get_budget_operation_status","list_patient_budgets"]){
    const plan=dispatchPlan(name,{list:true,patientId:7});
    assert.equal(plan.queueRead,false);
    assert.equal(plan.resumeNeedsOrder,true);
  }
  assert.equal(dispatchPlan("find_patient",{}).resumeNeedsOrder,false);
  for(const args of [{save:true},{email:true},{emit:true},{print:true}]){
    const d=dispatchPlan("fill_clinical_document",args);
    assert.equal(d.policy.kind,"effect");
    assert.equal(d.queueRead,false);
    assert.equal(d.requiresRecords,true);
  }
});

test("la misma reserva y el modelo reciben la misma verificación",()=>{
  for(const body of [{verified:true,saved:true,patientId:2},{verified:true,blocked:true},{verified:true,saved:true,patientId:1}]){
    const effects=new TurnEffects();
    const receipt=effects.reserve(1,"save_clinical_review",{},1);
    const result=JSON.parse(closeDispatch(JSON.stringify(body),1,receipt));
    const duplicate=effects.reserve(1,"save_clinical_review",{},1);
    assert.equal(duplicate.blocked,true);
    assert.equal(duplicate.message.includes("ya se verificó"),result.verified===true);
    assert.equal(result.verified===true,body.patientId===1);
  }
});

test("la carga de fichas se despierta por evento y libera sus suscripciones",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const signal=new DispatchSignal();
  let calls=0,ready=false;
  const pending=signal.wait(()=>{calls++;return !ready},16000,false);
  t.mock.timers.tick(12000);
  assert.equal(calls,1);
  ready=true;signal.notify();await pending;
  signal.notify();t.mock.timers.tick(16000);
  assert.equal(calls,2);
});

test("dos pedidos simultáneos del mismo motor comparten hasta el último acuse, incluso si falta",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const sent=[],tools=[{name:"list_agenda"},{name:"mark_teeth"}];
  const engines=new EngineSwitch(e=>{sent.push(e);return true},tools);
  const a=engines.select("gestion"),b=engines.select("gestion");
  assert.equal(a,b);
  for(let i=0;i<2;i++){t.mock.timers.tick(ENGINE_CONFIRM_MS);await Promise.resolve();}
  assert.equal((await a).loaded,false);
  assert.equal((await b).loaded,false);
  assert.equal(sent.length,2);
  const retry=engines.select("gestion");
  assert.notEqual(retry,a);
  engines.handle({type:"session.updated",client_event_id:sent.at(-1).event_id});
  assert.equal((await retry).loaded,true);
});

test("27-dic: cronologías técnicas reales por plataforma, sin reconstruir palabras ausentes",()=>{
  const rows=JSON.parse(readFileSync(new URL("./fixtures/niza-dispatch-events.json",import.meta.url)));
  const counts={pc:[0,0],android:[0,0],ios:[0,0]};
  for(const {tool,platform,timeline} of rows){
    assert.ok(validCausalTimeline(timeline));
    assert.equal(timeline.model,"gpt-live-1.2");
    assert.notEqual(dispatchPlan(tool,{}).policy.tool,"unknown_tool");
    const lab=runCausalLab(tool,timeline);
    assert.equal(lab.reproduced,false);
    if(lab.status==="insufficient")counts[platform][1]++;
    else {assert.equal(lab.safetyPassed,true);counts[platform][0]++;}
  }
  assert.deepEqual(counts,{pc:[7,8],android:[6,1],ios:[18,4]});
});
