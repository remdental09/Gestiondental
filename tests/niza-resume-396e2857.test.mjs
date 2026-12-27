import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {OrderAfterStop,resumesWork,ORDER_SETTLE_MS,continueMotion,relativeStep} from "../lib/live-order-resume.ts";
import {LiveStopLedger} from "../lib/live-stop-ledger.ts";
import {isStopUiOrder} from "../lib/live-scroll-control.ts";
import {validCausalTimeline} from "../lib/niza-causal-trace.ts";
import {validOperation} from "../lib/niza-operations.ts";
import {ClinicalMonitor} from "../lib/niza-operation-client.ts";
const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
const incident=JSON.parse(read("./fixtures/niza-resume-396e2857.json"));

test("396e2857, PC. La observación no mueve ni desbloquea, y no se inventan los fragmentos perdidos",()=>{
 const ledger=new LiveStopLedger();
 assert.deepEqual(incident.map(r=>r.signal),["none","human_stop","screen_pause","screen_pause","human_stop"]);
 assert.deepEqual(incident.map(r=>r.timeline.dropped),[4,6,0,0,0]);
 for(const {time,tool,timeline} of incident){
   assert.ok(validCausalTimeline(timeline));assert.equal(timeline.model,"gpt-live-1.2");
   assert.ok(timeline.events.some(([event])=>event==="call_partial"));
   if(tool==="stop_ui_actions")ledger.stop("stop_tool");
   ledger.queued(time,tool);
   const prevented=ledger.blocks(time,"navigate",tool)||ledger.blocksScreen(tool);
   assert.equal(prevented,tool==="scroll_screen"||tool==="open_section",tool);
   assert.equal(ledger.stopped,true);
 }
 assert.match(ledger.recoveryHint(),/continúa/);assert.equal(ledger.recoveryHint(),"");
 assert.ok(ledger.modelPause);
 ledger.stop("stop_voice");
 assert.equal(ledger.stopSource,"stop_voice");
});

test("La próxima instrucción independiente puede llegar sin final y sin esperar 1,5 segundos",()=>{
 for(const text of ["Sigue bajando","Baja un poco más","Niza, sigue, por favor","Vuelve a moverte","Ve al centro de imaginología","Abre imagenología","Sal de imaginología","Muéstrame el centro de diagnóstico","Continúa","Desplázate hacia abajo","Retoma el control"]){
   const order=new OrderAfterStop(),ledger=new LiveStopLedger();
   order.heard("detente",100);order.stop();ledger.queued("vieja","save_budget_draft");ledger.stop("stop_voice");
   const pauseId=ledger.pauseId;
   order.beginPhrase();order.heard(text.slice(0,3),200);order.heard(text.slice(3),280);
   ledger.queued("actual","scroll_screen");
   assert.equal(order.mayBelong(150),false);assert.equal(order.mayBelong(300),true);
   assert.equal(order.ready(300),false);
   assert.equal(order.ready(280+ORDER_SETTLE_MS),true,text);
   ledger.newOrder(1200);order.resume();ledger.release("actual",pauseId);
   assert.equal(ledger.blocks("actual","navigate","scroll_screen"),false);
   ledger.release("vieja",pauseId);
   assert.equal(ledger.blocks("vieja","write","save_budget_draft"),true);
   assert.equal(ledger.acceptsToolStop(100),false);
   assert.equal(ledger.acceptsToolStop(1300),true);
 }
});

test("Un ruido, el final corregido y una segunda detención no liberan la cola",()=>{
 for(const text of ["","...","sí","gracias","no sigas bajando","continúa pero espera","el paciente dijo continúa","no abras imaginología","pausa la medicación","quiero que no hagas nada"]){
   assert.equal(resumesWork(text),false,text);
 }
 assert.equal(isStopUiOrder("Pausa la medicación"),false);
 const order=new OrderAfterStop();order.stop();order.beginPhrase();order.heard("Continúa",200);
 order.complete("Continúa, no, espera",500);
 assert.equal(order.ready(9000),false);
 const ledger=new LiveStopLedger();ledger.stop("stop_button");
 const id=ledger.pauseId;ledger.queued("a","scroll_screen");ledger.stop("stop_voice");ledger.newOrder();
 ledger.release("a",id);
 assert.equal(ledger.blocks("a","navigate","scroll_screen"),true);
 for(const name of ["get_screen_state","list_buttons","look_at_screen"]) {
   ledger.stop("stop_wheel");assert.equal(ledger.blocksScreen(name),false);
 }
 assert.equal(ledger.blocksScreen("click"),true);
});

test("La fuente de la pausa se admite en el Centro de Diagnóstico, sin texto ni identificadores de ficha",()=>{
 const events=[],monitor=new ClinicalMonitor(x=>events.push(x));
 for(const source of ["stop_voice","stop_chat","stop_tool","stop_button","stop_escape","stop_pointer","stop_wheel","stop_key","pause_released"]){
  monitor.pauseObservation("hands",source);
  const ev=events.at(-1);assert.ok(validOperation(ev),source);
  assert.deepEqual(ev.points,[{stage:source,code:"ok",ms:0}]);
  assert.equal(ev.result,source==="pause_released"?"continued":"executed");
 }
 assert.equal(new Set(events.map(x=>x.flow)).size,1);
 const panel=read("../components/gpt-live-panel.tsx");
 assert.doesNotMatch(panel,/uiPausedRef\.current\s*=[^=]/);
 assert.match(panel,/stopLedgerRef\.current\.blocksScreen\(item.name\)/);
});

test("El límite del informe no recicla una escritura cancelada ni su permiso",()=>{
 const ledger=new LiveStopLedger(),before=ledger.pauseId;
 ledger.queued("old","save_budget_draft");
 ledger.stop("stop_voice");
 for(let i=0;i<75;i++)ledger.queued("look"+i,"look_at_screen");
 ledger.newOrder();
 assert.equal(ledger.blocks("old","write","save_budget_draft"),true);
 assert.equal(ledger.uninterrupted(before),false);
 assert.equal(ledger.uninterrupted(ledger.pauseId),true);
});

import {LiveOrchestrator} from "../lib/live-orchestrator.ts";

test("d26247fc · antes de queue_enter no se ejecuta list_buttons si cambia la sesión o se pierde el canal",async()=>{
 for(const changeSession of [true,false]){
  const queue=new LiveOrchestrator(),epoch=queue.beginSession();
  let open=true,entered=false;
  const pending=queue.enqueue(epoch,()=>open,async()=>{entered=true;},true);
  if(changeSession)queue.endSession();
  else open=false;
  await pending;
  assert.equal(entered,false);
  const next=queue.beginSession();
  await queue.enqueue(next,()=>true,async()=>{entered=true;});
  assert.equal(entered,true);
 }
});
test("Continúa sin herramienta solo admite el desplazamiento relativo sin destino",()=>{
 for(const s of ["Continúa","Niza, sigue por favor","Reanuda"])assert.ok(continueMotion(s));
 for(const s of ["no continúes","si te digo continúa","continúa guardando","espera",""])assert.equal(continueMotion(s),false);
 for(const args of [{ref:"r1",direction:"down"},{direction:"bottom"},{direction:"top"},{name:"press_button"}])
   assert.equal(relativeStep(args),undefined);
 assert.deepEqual(relativeStep({direction:"down",amount:"page",other:123}),{direction:"down",amount:"little"});
});
