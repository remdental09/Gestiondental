import test from "node:test";
import assert from "node:assert/strict";
import {ClinicalMonitor,ReportQueue} from "../lib/niza-operation-client.ts";
import {validOperation} from "../lib/niza-operations.ts";
import {learningReport} from "../lib/niza-learning.ts";

test("transcripción por fragmentos, corrección final y duplicado",()=>{
  const f=voice();
  f.m.intent.preview(1,"hands","Baja");
  f.scroll("up");
  f.say("Sube");f.say("Sube");
  f.m.intent.preview(2,"hands","Baja");
  f.scroll("down");
  assert.deepEqual(f.finish(),["intent_met","intent_met"]);
});
test("el informe cuenta conexiones aparte y protege las expresiones desconocidas",()=>{
  const f=voice();
  f.m.intent.voiceSession("hands");
  f.say("PRIVADO");f.say("Sube y baja",2);f.scroll("up");
  assert.deepEqual(f.finish(),["intent_unclear","intent_met","omitted"]);
  assert.equal(f.events.filter(e=>e.result==="voice_connected").length,1);
  const report=learningReport(f.events.map(e=>({...e,build:f.events[0].at-5000})));
  assert.equal(report.comparisons.find(c=>c.tool==="intent_review").after.neutral,1);
  assert.deepEqual(report.voiceOrders.map(r=>[r.goal,r.result,r.count]),[["voice_unclear","intent_unclear",1],["want_up","intent_met",1],["want_down","omitted",1]]);
});
test("distingue el destino y evita acreditar una sección desconocida",()=>{
  for(const [section,result] of [["Inicio","intent_met"],["Caja","different_action"],["PRIVADO","unverified"]]){
    const f=voice();f.say("Abre inicio");
    const op=f.m.begin("open_section","hands",performance.now(),()=>[],undefined,{section});
    op.step("navigation","ok");op.finish({shown:true,done:true});
    assert.deepEqual(f.finish(),[result]);
  }
});
test("espera, interrupción y movimiento fallido no se presentan como omisión o éxito",()=>{
  const a=voice();a.say("Sube");a.m.intent.reply("¿Confirmas?");
  assert.deepEqual(a.finish(),["waiting"]);
  const b=voice();b.say("Baja");b.m.stop("connection");
  assert.deepEqual(b.finish(),["interrupted"]);
  const c=voice();c.say("Baja");c.scroll("down",false);
  assert.ok(!["intent_met","omitted"].includes(c.finish()[0]));
});
test("el teléfono conserva eventos sin acuse exacto y reintenta solo el diagnóstico",async()=>{
  const f=voice();f.say("Sube");f.finish();
  let stored=JSON.stringify(f.events),first=true;
  const queue=new ReportQueue(async batch=>{
    const ack=batch.map(({id,result})=>({id,result}));
    if(first){first=false;ack[1].result="running";}
    return ack;
  },{getItem:()=>stored,setItem:(_,v)=>stored=v});
  try{
    await queue.flush();
    assert.deepEqual(JSON.parse(stored).map(e=>e.result),["omitted"]);
    await queue.flush();
    assert.equal(stored,"[]");
  }finally{queue.stop();}
});
test("una afirmación de éxito sin llamada conserva la alerta y la orden omitida",()=>{
  const f=voice();f.say("Guarda el presupuesto");
  f.m.intent.reply("Listo, guardé el presupuesto.",true);
  assert.deepEqual(f.finish(),["unsupported_claim"]);
  const review=f.events.at(-1);
  assert.deepEqual(review.points.map(p=>[p.stage,p.code]),[["want_save_budget","failed"],["said_done","uncertain"],["order_once","failed"],["voice_final","ok"]]);
});
function voice(){
  const events=[],m=new ClinicalMonitor(e=>events.push(e));
  m.intent.voiceSession?.("hands");
  const say=(text,id=1)=>m.intent.heard(id,"hands",text);
  const scroll=(direction,moved=true)=>m.begin("scroll_screen","hands",performance.now(),()=>[],undefined,{direction}).finish({done:true,moved});
  const finish=()=>{
    m.stop("closed");
    assert.ok(events.every(e=>validOperation(e)));
    assert.doesNotMatch(JSON.stringify(events),/PRIVADO/);
    return events.filter(e=>e.tool==="intent_review"&&e.result!=="voice_connected").map(e=>e.result);
  };
  return {events,m,say,scroll,finish};
}
test("dos órdenes iguales requieren dos efectos y se conserva el orden",()=>{
  const f=voice();f.say("Baja la pantalla y baja la pantalla");f.scroll("down");
  assert.deepEqual(f.finish(),["intent_met","omitted"]);
});
test("un movimiento en sentido contrario es una acción distinta",()=>{
  const f=voice();f.say("Baja la pantalla");f.scroll("up");
  assert.deepEqual(f.finish(),["different_action"]);
});
test("no usa una lectura auxiliar como cumplimiento ni como acción contraria",()=>{
  const f=voice();f.say("Lista los botones y sube");
  f.m.begin("look_at_screen","hands",performance.now(),()=>[]).finish({done:true});
  f.scroll("up");
  assert.deepEqual(f.finish(),["omitted","intent_met"]);
});

test("Una confirmación reiterada literalmente en un turno recibe un solo comprobante",()=>{
 const f=voice();f.say("Guárdalo, guárdalo");
 f.m.begin("save_clinical_review","hands",performance.now(),()=>[]).finish({ok:true,saved:true,verified:true});
 f.m.intent.reply("Listo, lo guardé",true);
 assert.deepEqual(f.finish(),["intent_met"]);
 const g=voice();g.say("Guarda el presupuesto y guarda la evolución");
 assert.equal(g.finish().length,2);
});
