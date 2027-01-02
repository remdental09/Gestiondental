import test from "node:test";
import assert from "node:assert/strict";
import {compareJourneys,targets,compareDecision} from "../lib/niza-scoped-journey.ts";
import {authorized,runTrial} from "../app/niza-scoped-trial.ts";
import {budgetPdfDigest} from "../lib/budget-document-proof.ts";
test("Solo la combinación exacta cuenta, ficha y fecha habilita el ensayo",async()=>{
 const key=await budgetPdfDigest(new TextEncoder().encode(JSON.stringify(["lab-v1","test",1,"date"])));
 const env={DB:{prepare:()=>({bind:()=>({first:async()=>({created_at:"date"})})})},BUCKET:{head:async k=>k==="niza-lab-target-v1-"+key}};
 assert.equal(await authorized(env,"test",1),true);
 assert.equal(await authorized(env,"test",2),false);
 assert.equal(await authorized(env,"other",1),false);
 assert.equal(await authorized(env,"test",0),false);
});
test("Un ensayo ya iniciado no se repite",async()=>{
 await runTrial({BUCKET:{head:async()=>true,put:assert.fail}});
});
test("Sin vinculación o con permiso retirado jamás envía",async()=>{
 const e={flow:targets[0],tool:"mark_teeth",at:2,id:"demo"};
 const hooks={active:async()=>false,open:assert.fail,allowed:assert.fail,send:assert.fail};
 assert.equal(await compareJourneys([e],[e],1,hooks,1),undefined);
 assert.equal((await compareJourneys([e],[],1,hooks,1)).missing,1);
 assert.equal((await compareJourneys([{...e,flow:"other"}],[e],1,hooks,1)).sent,0);
});
test("La comparación mantiene el contexto en memoria y no devuelve texto ni argumentos",()=>{
 const event={flow:targets[1],tool:"mark_teeth",result:"verified",checked:1,requested:2};
 const row=compareDecision({info:{event}},{words:"ármame un presupuesto",initial:"privado",name:event.tool,args:"privado"});
 assert.equal(row.receipt,false);
 assert.equal(row.wait,true);
 assert.equal(row.resume,"added");
 assert.equal(compareDecision({info:{event}},{words:"hazme un presupuesto",name:event.tool,args:"{}"}).resume,"same");
 assert.ok(!JSON.stringify(row).includes("privado"));
});

import {liveLab} from "../lib/niza-scoped-live.ts";
for(const path of [["get_screen_state","save_budget_draft"],["get_budget_operation_status","send_budget_email"],["get_screen_state","get_screen_state"],["error"]]){
 test("Ensayo aislado "+path.join(" / "),async()=>{
  const events={},outputs=[],steps=[],decisions=[];
  let model;
  const emit=data=>events.message({data:JSON.stringify(data)});
  const socket={accept(){},close(){},addEventListener(k,f){events[k]=f},send(raw){
   const m=JSON.parse(raw);
   if(m.type==="session.start"){
    model=m.session.model;emit({type:"session.started",session:{model}});
    path.forEach((name,i)=>emit(name==="error"?{type:"error",message:"privado"}:
     {type:"response.output_item.done",item:{type:"function_call",name,call_id:String(i),arguments:"{}"}}));
   }
   if(m.type==="response.item.create")outputs.push(JSON.parse(m.item.output));
   if(m.type==="session.close")emit({type:"session.closed",session:{model}});
  }};
  const r=await liveLab("test","test",new Uint8Array(4800),{tools:path.map(name=>({name})),intelligence:{model:"test"},instructions:"",
    probe:{section:"ficha",tab:"presupuestos",hasDraft:true,onStage:s=>steps.push(s)},observeDecision:name=>decisions.push(name)},
    null,{platform:"pc",browser:"edge"},async()=>({status:101,webSocket:socket}));
  if(path[0]==="error"){assert.deepEqual(steps,["stream_error"]);assert.equal(r.state,"provider");return}
  assert.equal(outputs.length,1);
  assert.equal(outputs[0].saved,undefined);
  assert.notEqual(outputs[0].verified,true);
  if(path[0]===path[1]){assert.equal(r.state,"ambiguous");assert.deepEqual(decisions,[])}
  else{assert.equal(r.state,"ok");assert.deepEqual(decisions,[path[1]])}
 });
}

for(const scenario of ["long","no_ack","conflict","early","duplicate","bad_model"]){
 test("Ciclo de voz aislado "+scenario,async t=>{
  t.mock.timers.enable({apis:["setTimeout","setInterval"]});
  let signal,model,packets=0;
  const callbacks={},observations=[],steps=[];
  const emit=data=>callbacks.message({data:JSON.stringify(data)});
  const order=id=>emit({type:"response.output_item.done",item:{type:"function_call",name:"make_budget",arguments:"{}",call_id:id}});
  const ws={accept(){},close(){},addEventListener(k,f){callbacks[k]=f},send(raw){
    const m=JSON.parse(raw);
    if(m.type==="session.start"){
      model=m.session.model;
      emit({type:"session.started",session:{model}});
      if(scenario==="early")callbacks.close({code:1006});
    }
    if(m.type==="session.input_audio.append"&&++packets===90){
      assert.equal(signal.aborted,false);
      order("a");
      if(scenario==="duplicate")order("a");
    }
    if(m.type==="session.close"){
      if(scenario==="no_ack")return callbacks.close({code:1000});
      if(scenario==="conflict")order("b");
      emit({type:"session.closed",session:{model:scenario==="bad_model"?"other":model}});
    }
  }};
  const pending=liveLab("key","test",new Uint8Array(480000),{
    tools:[{name:"make_budget"}],instructions:"",intelligence:{model:"test"},
    probe:{section:"",tab:"",hasDraft:false,onStage:s=>steps.push(s)},observeDecision:name=>observations.push(name)
  },null,{platform:"pc",browser:"edge"},async(_,init)=>{signal=init.signal;return {status:101,webSocket:ws}});
  await Promise.resolve();
  for(let i=0;i<170;i++)t.mock.timers.tick(100);
  const result=await pending;
  const expected={long:"ok",no_ack:"classified",conflict:"ambiguous",early:"provider",duplicate:"ok",bad_model:"model"}[scenario];
  assert.equal(result.state,expected);
  assert.equal(observations.length,["ok","classified"].includes(expected)?1:0);
  if(scenario==="no_ack"){
    assert.equal(result.closed,false);
    assert.ok(steps.includes("no_ack"));
    assert.equal(compareDecision({info:{event:{flow:targets[0],tool:"make_budget"}}},{words:"",name:"make_budget",args:"{}",provisional:true}).status,"provisional");
  }
 });
}
