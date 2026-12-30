import test from "node:test";
import assert from "node:assert/strict";
import {ClinicalMonitor} from "../lib/niza-operation-client.ts";
import {validOperation,issues} from "../lib/niza-operations.ts";
import {IntentMonitor} from "../lib/niza-intent.ts";
import {readFilters,reportScope} from "../lib/niza-operation-report.ts";
import {parseBatch} from "../lib/niza-operation-input.ts";

const verified={ok:true,saved:true,verified:true};
function fixture(mode="hands"){
  const events=[];
  const m=new ClinicalMonitor(e=>events.push(e));
  const say=(id,text)=>m.intent.heard(id,mode,text);
  const run=(tool,v)=>m.begin(tool,mode,performance.now()+80,()=>[]).finish(v);
  const rows=()=>events.filter(e=>e.tool==="intent_review");
  function finish(text=""){
    m.intent.reply(text,true);
    m.stop("closed");
    assert.ok(events.every(e=>validOperation(e)));
    return rows().at(-1);
  }
  return {m,events,say,run,rows,finish};
}
test("éxito anunciado sin llamada, filtro, recepción y ausencia de texto identificable",async()=>{
  for(const mode of ["hands","screen","text","quiet"]){
    const {say,finish}=fixture(mode);
    say(1,"Guarda el presupuesto de PRIVADO 98765432");
    const row=finish("Listo, lo guardé. Folio 98765432");
    assert.equal(row.mode,mode);
    assert.equal(row.result,"unsupported_claim");
    assert.ok(issues.includes(row.result));
    assert.deepEqual(row.points.map(p=>p.stage),["want_save_budget","said_done","order_once"]);
    assert.doesNotMatch(JSON.stringify(row),/PRIVADO|98765432|guardé|Folio/);
    const req=new Request("https://example.test/api/live/operations",{method:"POST",headers:{origin:"https://example.test","content-type":"application/json"},body:JSON.stringify([row])});
    assert.deepEqual(await parseBatch(req),[row]);
    assert.equal(validOperation({...row,points:[{stage:"want_save_budget",code:"ok",ms:1,text:"PRIVADO"}]}),false);
  }
  const f=readFilters(new URLSearchParams("area=intentions&status=issues"));
  assert.ok(reportScope(f,Date.now()).values.includes("intent_review"));
});
test("preparar, guardar y enviar son objetivos separados y se mide la primera llamada",()=>{
  const {say,run,finish,events}=fixture();
  say(1,"Prepara un presupuesto para Ana, guárdalo y envíalo por correo");
  run("select_engine",{loaded:true});
  run("open_budget_draft",{prepared:true,ok:true});
  run("save_budget_draft",verified);
  const row=finish("Se completó la primera parte");
  assert.equal(row.result,"partial");
  assert.equal(row.flow,events[1].flow);
  assert.ok(row.points[0].stage==="first_call"&&row.points[0].ms>=79);
  assert.deepEqual(row.points.slice(1).map(p=>[p.stage,p.code]),[["want_budget","ok"],["want_save_budget","ok"],["want_send_budget","failed"]]);
});
test("no confunde preparar, intento sin verificación, fallo ni espera con guardar",()=>{
  for(const [tool,data,reply,expected] of [
    ["make_budget",{prepared:true,saved:false},"Preparé el borrador","unverified"],
    ["save_budget_draft",{saved:true,verified:false},"Ya lo guardé","unsupported_claim"],
    ["save_budget_draft",{saved:false,ok:false},"No se pudo guardar","blocked"],
    ["save_budget_draft",{needsConfirmation:true},"¿Confirmas el guardado?","waiting"],
    ["save_budget_draft",verified,"Listo","intent_met"],
    ["save_budget_draft",{cancelled:true},"Cancelado","cancelled"],
    ["get_budget_draft",{ok:true},"Revisé el borrador","partial"],
    ["list_agenda",{done:true},"Aquí está la agenda","different_action"],
    ["select_engine",{loaded:true},"Entendido","omitted"]
  ]){
    const f=fixture();f.say(1,"Guarda el presupuesto");f.run(tool,data);
    assert.equal(f.finish(reply).result,expected,tool+reply);
  }
});
test("consulta ambigua, pregunta posiblemente redundante, promesa y abandono",()=>{
  for(const [order,answer,result] of [
    ["Abre la ficha de prueba","¿Cuál de los dos pacientes?","waiting"],
    ["Abre la ficha de prueba","¿Quieres que abra la ficha?","repeat_question"],
    ["Guarda la evolución","¿Confirmas que la guarde?","waiting"],
    ["Guarda el presupuesto","Estoy trabajando en ello","unkept"],
    ["Registra el pago","","abandoned"],
    ["Agenda una cita","De acuerdo","omitted"],
    ["Guarda la receta","No pude guardarla","blocked"],
    ["No guardes el presupuesto","Listo",undefined],
    ["¿Cómo guardo una ficha?","Listo",undefined],
    ["Hola, gracias","Listo",undefined],
  ]){
    const f=fixture();f.say(1,order);
    assert.equal(f.finish(answer)?.result,result,order+answer);
  }
});
test("transcripción tardía, duplicado, confirmación y respuesta del turno anterior",()=>{
  const f=fixture();
  f.m.intent.begin(1,"hands");
  f.run("save_budget_draft",verified);
  f.say(1,"Guarda el presupuesto");f.say(1,"Guarda el presupuesto");
  f.m.intent.reply("Guardado");
  f.say(2,"Envía el presupuesto");
  f.run("send_budget_email",{needsVoiceConfirmation:true});
  f.m.intent.reply("¿Confirmas?");
  f.say(3,"Sí");
  f.finish("Enviado");
  assert.deepEqual(f.rows().map(r=>r.result),["intent_met","waiting","unsupported_claim"]);
  const g=fixture();
  g.say(1,"Guarda el presupuesto");
  const prev=g.m.begin("save_budget_draft","hands",performance.now(),()=>[]);
  g.say(2,"Guarda el presupuesto");
  prev.finish(verified);
  g.finish("Guardado");
  assert.deepEqual(g.rows().map(r=>r.result),["intent_met","unsupported_claim"]);
});
test("la cancelación y la desconexión no se clasifican como omisión",()=>{
  const f=fixture();
  f.say(1,"Envía la receta");
  f.m.intent.begin(2,"hands");f.say(2,"Detente");
  f.m.stop("closed");
  assert.deepEqual(f.rows().map(r=>r.result),["cancelled"]);
  const g=fixture();g.say(1,"Abre la ficha");g.m.stop("connection");
  assert.equal(g.rows()[0].result,"interrupted");
});
test("plazo de observación y cierre único sin ejecutar ninguna herramienta",t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const rows=[],m=new IntentMonitor(r=>rows.push(r));
  m.heard(1,"hands","Guarda el presupuesto");
  m.reply("Voy a guardarlo");
  t.mock.timers.tick(29999);
  assert.equal(rows.length,0);
  t.mock.timers.tick(1);
  m.stop("closed");
  assert.deepEqual(rows.map(r=>r.result),["unkept"]);
});

test("cancelar un guardado no es abandonar y cancelar una cita sigue siendo una orden",()=>{
  for(const answer of ["No lo guardes","Cancela el guardado","No, gracias","No, mejor no","Detente"]){
    const f=fixture();
    f.say(1,"Guarda el presupuesto");f.m.intent.begin(2,"hands");f.say(2,answer);
    assert.equal(f.finish("Listo, operación cancelada").result,"cancelled",answer);
  }
  const f=fixture();f.say(1,"Guarda el presupuesto");f.run("save_budget_draft",{cancelled:true});
  assert.equal(f.finish("Listo, operación cancelada").result,"cancelled");
  const g=fixture();g.say(1,"Cancela la cita");
  assert.equal(g.finish("¿Cuál de las dos citas?").result,"waiting");
});

test("una pregunta posterior no oculta una afirmación anterior ni convierte una pregunta en éxito",()=>{
  for(const [reply,result] of [["Ya lo guardé. ¿Lo envío?","unsupported_claim"],["¿Quieres que lo guarde?","waiting"],
    ["No lo guardé. ¿Deseas reintentar?","waiting"],["Listo, ¿confirmas que lo guarde?","waiting"]]){
    const f=fixture();f.say(1,"Guarda el presupuesto");
    assert.equal(f.finish(reply).result,result,reply);
  }
});

test("la consulta interna del borrador no oculta un bloqueo del guardado",()=>{
  const f=fixture();
  f.say(1,"Guarda el presupuesto");
  const save=f.m.begin("save_budget_draft","hands",performance.now(),()=>[]);
  f.run("get_budget_draft",{ok:true,prepared:true});
  save.finish({ok:false,saved:false});
  assert.equal(f.finish().result,"blocked");
});
test("una pregunta posterior no oculta un intento de guardado bloqueado",()=>{
 const f=fixture();
 f.say(1,"Guarda la evolución");
 f.run("save_clinical_review",{saved:false,blocked:true,executed:false,reason:"transcript_pending"});
 assert.equal(f.finish("¿Confirmas que la guarde?").result,"blocked");
});
