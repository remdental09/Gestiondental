import test from "node:test";
import assert from "node:assert/strict";
import {ClinicalMonitor} from "../lib/niza-operation-client.ts";
import {learningReport} from "../lib/niza-learning.ts";
import {validOperation} from "../lib/niza-operations.ts";
import {runLiveComputer} from "../lib/live-computer.ts";
import {revealUiElement} from "../lib/live-scroll-control.ts";

function observe(tool,output){
  const events=[],monitor=new ClinicalMonitor(e=>events.push(e));
  const m=monitor.begin(tool,"hands",performance.now(),()=>["queue","input"].map(stage=>({stage,code:"ok",ms:0})));
  m.finish(JSON.stringify({...output,view:["PRIVADO"],label:"PRIVADO"}));
  m.abandon();
  assert.equal(events.length,1);
  const event={...events[0],build:Date.now()-500,platform:"pc"};
  assert.ok(validOperation(event));
  assert.doesNotMatch(JSON.stringify(event),/PRIVADO/);
  return event;
}
test("clic sin objetivo y destino desconectado emiten señales distintas",async t=>{
  const old=Object.getOwnPropertyDescriptor(globalThis,"document");
  globalThis.document={};
  t.after(()=>{if(old)Object.defineProperty(globalThis,"document",old);else delete globalThis.document;});
  const click=observe("click",await runLiveComputer("click",{}));
  const scroll=observe("scroll_to_element",await revealUiElement({isConnected:false}));
  assert.equal(click.signal,"ui_target_required");
  assert.equal(scroll.signal,"ui_stale");
  assert.equal(learningReport([click,scroll]).blind,0);
});
test("la ventana emergente bloqueada y la expectativa incumplida no se confunden",()=>{
  const click=observe("click",{pressed:true,done:false,popupBlocked:true});
  assert.equal(click.signal,"ui_popup");
  const missing=observe("click",{pressed:true,done:false,verified:false});
  assert.equal(missing.signal,"ui_expectation");
  assert.equal(missing.result,"unverified");
  const confirmed=observe("click",{pressed:true,done:true,verified:true,onScreen:true});
  assert.equal(confirmed.result,"verified");
  assert.equal(confirmed.signal,"none");
  assert.ok(confirmed.points.some(p=>p.stage==="ui_click"&&p.code==="ok"));
  assert.ok(confirmed.points.some(p=>p.stage==="ui_visibility"&&p.code==="ok"));
});
test("distingue desplazamiento nulo, recorte, cancelación y llegada sin movimiento",()=>{
  const check=v=>observe("scroll_to_element",v);
  for(const moved of [true,false]){
    const fail=check({done:false,inView:false,moved,message:"PRIVADO"});
    assert.equal(fail.signal,moved?"ui_not_visible":"ui_no_motion");
    assert.deepEqual(fail.points.slice(-2).map(p=>p.stage),["ui_move","ui_visibility"]);
    const success=check({done:true,inView:true,moved});
    assert.equal(success.signal,"none");
    assert.ok(success.points.some(p=>p.stage==="ui_visibility"&&p.code==="ok"));
  }
  assert.equal(check({done:false,cancelled:true,inView:false,moved:false}).result,"cancelled");
});
test("no inventa motivos ni convierte una espera, un control oculto o el foco en éxito",()=>{
  assert.equal(observe("click",{done:false,uiIssue:"PRIVADO"}).signal,"unknown");
  assert.equal(observe("click",{needsVoiceConfirmation:true,question:"PRIVADO"}).result,"waiting");
  assert.equal(observe("click",{pressed:true,done:true,verified:true,onScreen:false}).signal,"ui_covered");
  assert.equal(observe("click",{pressed:true,done:true,verified:false}).signal,"ui_no_change");
  assert.equal(observe("click",{pressed:true,done:false,uiIssue:"ui_form_invalid"}).signal,"ui_form_invalid");
  assert.equal(observe("scroll_to_element",{done:false,inView:false,uiIssue:"ui_wrong_context"}).signal,"ui_wrong_context");
  assert.equal(observe("click",{done:false,pressed:false,uiIssue:"human_stop"}).result,"cancelled");
  assert.equal(observe("click",{done:false,pressed:false,message:"«PRIVADO» está desactivado"}).signal,"ui_disabled");
});
