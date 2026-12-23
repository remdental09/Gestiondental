import test from "node:test";
import { appendToothHistory, toothHistorySnapshot } from "../app/odontogram-history.ts";
import assert from "node:assert/strict";
import { checkQuickEvolution, captureQuickSave, reportQuickSave, verifyQuickSave } from "../lib/quick-evolution-proof.ts";
import { liveTaskUpdate, readLiveTask, writeLiveTask, taskIsActive, resumeInstruction } from "../lib/live-task.ts";
import { isStopUiOrder } from "../lib/live-scroll-control.ts";
import { resumesWork, OrderAfterStop } from "../lib/live-order-resume.ts";
import { settledDraftView } from "../lib/live-transcript-turn.ts";
import { isBudgetDisplayRequest } from "../lib/niza-budget-presentation.ts";
import { pickButton } from "../lib/live-labels.ts";
import { silenceVerdict } from "../lib/live-idle.ts";
import { agendaCoverage, agendaSyncedAt } from "../lib/calendar-freshness.ts";
import { liveFailureMessage, recordLiveFailure, readLiveFailures, liveFailuresReport, NIZA_FAILURES_KEY } from "../lib/live-failures.ts";

const storage = () => {
  const map = new Map();
  return { getItem: k => map.get(k) ?? null, setItem: (k,v) => map.set(k,v), removeItem: k => map.delete(k) };
};
const expected = { patientId: 15, noteId: 8, requestId: "prueba", scope: "espacio", date: "2026-12-18", title: "Prueba", body: "Ejemplo sintético",
  steps: [{action:"setToothSurface",tooth:26,surface:"O",finding:{condition:"restored",restorationMaterial:"resina",depth:null}}] };
const note = { id: 8, patientId: 15, requestId: "prueba", clinicalDate: expected.date, title: expected.title, body: expected.body, status:"vigente" };
const event = { tooth:26, clinicalDate:expected.date, source:"evolution",sourceEvolutionId:8,sourceActionId:"evolve:0",eventType:"surface",surface:"O",
  after:{surfaces:{O:{condition:"restored",restorationMaterial:"resina"}}} };
const read = {note, events:[event]};

test("evolución rápida exige identificador, ficha, contenido, vigencia y fecha de la operación exacta", () => {
  assert.equal(checkQuickEvolution(expected,read).verified,true);
  for(const change of [{id:9},{patientId:16},{requestId:"paralela"},{title:"otro"},{body:"otro"},{status:"anulada"},{status:undefined},{clinicalDate:"2026-12-19"}])
    assert.equal(checkQuickEvolution(expected,{...read,note:{...note,...change}}).verified,false);
  assert.equal(checkQuickEvolution({...expected,steps:[]},{note,events:[]}).verified,true);
});
test("un cambio simultáneo en otra pieza, cara, material o evolución no verifica el odontograma", () => {
  for(const change of [{tooth:27},{surface:"D"},{source:"manual"},{sourceActionId:"evolve:1"},{sourceEvolutionId:9},
    {clinicalDate:"2026-12-17"},{after:{surfaces:{O:{condition:"restored",restorationMaterial:"otro"}}}}])
    assert.deepEqual(checkQuickEvolution(expected,{note,events:[{...event,...change}]}),{note:true,chart:false,verified:false});
  for(const events of [[], [event,event]]) assert.equal(checkQuickEvolution(expected,{note,events}).verified,false);
});
test("un estado idéntico conserva el comprobante del paso confirmado, sin inventar una modificación manual", () => {
  const chart={teeth:{26:"Corona"},surfaces:{},missingReason:{},history:[]},before=toothHistorySnapshot(chart,26);
  appendToothHistory(chart,26,"status",before,{source:"manual"});
  assert.equal(chart.history.length,0);
  appendToothHistory(chart,26,"status",before,{source:"evolution",sourceEvolutionId:8,sourceActionId:"evolve:0",clinicalDate:expected.date});
  assert.equal(chart.history.length,1);
  assert.deepEqual(chart.history[0].before,chart.history[0].after);
  const proof={...expected,steps:[{action:"setToothStatus",tooth:26,status:"Corona"}]};
  assert.ok(checkQuickEvolution(proof,{note,events:chart.history}).verified);
});

test("corona requiere los dos pasos y la base y material elegidos", () => {
  const proof = {...expected,steps:[{action:"setToothStatus",tooth:26,status:"Corona"},{action:"setCrownDetails",tooth:26,material:"cerámica",foundation:"tooth"}]};
  const first={...event,eventType:"status",after:{status:"Corona"}};
  const second={...event,eventType:"crown",sourceActionId:"evolve:1",after:{crown:{material:"cerámica",foundation:"tooth"}}};
  assert.equal(checkQuickEvolution(proof,{note,events:[second,first]}).verified,true);
  assert.equal(checkQuickEvolution(proof,{note,events:[first]}).verified,false);
  second.after.crown.foundation="implant";
  assert.equal(checkQuickEvolution(proof,{note,events:[first,second]}).verified,false);
});
test("un recibo no salta de una revisión a otra y se libera al terminar", () => {
  const a=captureQuickSave("a"),b=captureQuickSave("b");
  reportQuickSave("a",expected);
  reportQuickSave("a",{...expected,patientId:95});
  assert.equal(a.result(),expected);
  assert.equal(b.result(),undefined);
  b.close();reportQuickSave("b",expected);assert.equal(b.result(),undefined);a.close();
});
test("recuperación ante respuesta perdida repite únicamente la lectura, como máximo una vez", async () => {
  const calls=[];
  const result=await verifyQuickSave(expected,async (_,args)=>{
    calls.push(JSON.parse(args.body));
    return calls.length===1?new Response(null,{status:503}):Response.json(read);
  });
  assert.equal(result.verified,true);assert.equal(calls.length,2);
  for(const call of calls)assert.deepEqual(call,{action:"readQuickEvolution",patientId:15,requestId:"prueba",expectedBudgetScope:"espacio"});
  let count=0;
  assert.equal(await verifyQuickSave(expected,async()=>{count++;return new Response(null,{status:403})}),null);
  assert.equal(count,1);
});
test("una pausa sobrevive ruido, negaciones y conversación ajena hasta una orden nueva", () => {
  for(const phrase of ["Niza","No sigas","Espera un segundo","pásame el espejo","sí","no abras la ficha","buenos días","vamos a seguir mañana"])assert.equal(resumesWork(phrase),false,phrase);
  for(const phrase of ["no sigas","espera un segundo","Niza, no continúes"]) assert.ok(isStopUiOrder(phrase));
  for(const phrase of ["ahora abre el presupuesto","sigue con la 2.6","Niza, busca la ficha","retoma"])assert.ok(resumesWork(phrase),phrase);
  const order=new OrderAfterStop();order.stop();order.heard("Niza",100);assert.equal(order.ready(1300),false);
  order.heard("abre el ",2400);order.heard("presupuesto",2550);assert.equal(order.ready(2750),false);assert.equal(order.ready(3600),true);
});
test("mostrar un presupuesto en el turno actual requiere una petición completa y contexto para pronombres", () => {
  for(const phrase of ["Abre el borrador","¿Me muestras el presupuesto?","muéstramelo","Niza, muéstrame el presupuesto en pantalla"]){
    assert.ok(isBudgetDisplayRequest(phrase,true),phrase);assert.ok(settledDraftView(phrase,500,600,1900),phrase);
  }
  assert.equal(isBudgetDisplayRequest("muéstramelo",false),false);
  for(const phrase of ["no abras el borrador","guarda el presupuesto","muéstramelo y envíalo","si te digo abre el borrador","muéstrame la receta"])
    assert.equal(settledDraftView(phrase,500,600,1900),false,phrase);
  assert.equal(settledDraftView("abre el borrador",500,600,900),false);
});
test("un botón destructivo aislado queda excluido y dos filas clínicas distintas exigen elegir", () => {
  assert.deepEqual(pickButton("corona",[{index:1,label:"Eliminar corona"}]),{});
  assert.equal(pickButton("Eliminar corona",[{index:1,label:"Eliminar corona"}]).match.index,1);
  const hits=pickButton("Editar",[{index:1,label:"Editar",rank:0,context:"FDI 2.6"},{index:2,label:"Editar",rank:4,context:"FDI 2.7"}]);
  assert.equal(hits.ambiguous.length,2);
});
test("la memoria se limita a tarea, espacio y diez minutos, sin datos del paciente", () => {
  const s=storage(),task={kind:"presupuesto",at:500};
  writeLiveTask({...task,patientId:1234,body:"privado"},s,"a");
  assert.deepEqual(readLiveTask(s,"a"),task);assert.equal(readLiveTask(s,"b"),null);assert.equal(readLiveTask(s),null);
  assert.equal(taskIsActive(task,600500),false);assert.equal(taskIsActive(task,450),false);
  assert.deepEqual(liveTaskUpdate("show_budget_draft",'{"ok":true,"draftId":"d"}'),{kind:"presupuesto",action:"start"});
  const pending=liveTaskUpdate("complete_task",'{"uncertain":true,"saved":true,"verified":false}');
  assert.equal(pending.kind,"verificacion");assert.match(resumeInstruction({...pending,at:500},1000),/No repitas/);
  assert.equal(liveTaskUpdate("complete_task",'{"saved":true,"verified":true}').action,"clear");
});
test("15 segundos tras pausa o informe, sin cortar una pregunta o una operación activa", () => {
  const clock={startedAt:0,lastActivityAt:1000,lastWorkAt:900,now:16000,working:false,holdSeconds:0,afterTool:true};
  assert.equal(silenceVerdict({...clock,reported:true}).close,true);
  assert.equal(silenceVerdict({...clock,paused:true,taskOpen:true}).close,true);
  for(const change of [{working:true,paused:true},{awaitingAnswer:true},{owesReport:true},{taskOpen:true}])assert.equal(silenceVerdict({...clock,...change}).close,false);
});
test("agenda distingue una cuenta caída, falta de consulta y lectura más antigua entre varias cuentas", () => {
  const a={google_sub:"a",last_sync_at:"2026-12-22T11:00:00Z",ok:1},b={google_sub:"b",last_sync_at:"2026-12-21T10:00:00Z",ok:1};
  assert.equal(agendaCoverage([a,b]),"complete");assert.equal(agendaSyncedAt([],[a,b]),b.last_sync_at);
  assert.equal(agendaCoverage(null),"unknown");assert.equal(agendaCoverage([]),"none");
  for(const bad of [{...b,ok:0},{...b,last_sync_at:null},{...b,last_sync_at:"inválida"}]){
    assert.equal(agendaCoverage([a,bad]),"partial");assert.equal(agendaSyncedAt([],[a,bad]),null);
  }
});
test("registro agrupa repeticiones sin copiar motivos libres, incluso de versiones antiguas", () => {
  const s=storage(),entry={tool:"press_button",screen:"Inicio",message:"No veo un botón «dato reservado»"};
  const legacy={tool:"dato_reservado",at:"2026-01-01",screen:"dato reservado",reason:"dato reservado"};
  s.setItem(NIZA_FAILURES_KEY,JSON.stringify([legacy]));
  assert.ok(!JSON.stringify(readLiveFailures(s)).includes("reservado"));
  recordLiveFailure(entry,s);recordLiveFailure(entry,s);
  const list=recordLiveFailure({tool:"corte_silencio",screen:"Inicio",message:"idle; prof 17s, Niza 15s, trabajo 31s, fn 0, resp 0. fin stop_ui_actions -32, dato reservado",technical:true},s);
  assert.doesNotMatch(s.getItem(NIZA_FAILURES_KEY),/reservado/);
  const report=liveFailuresReport([...list,legacy]);
  assert.match(report,/Repetido 2 veces/);assert.match(report,/fin stop_ui_actions -32/);assert.doesNotMatch(report,/reservado/);
  assert.ok(liveFailureMessage('{"uncertain":true,"message":"No pude comprobar"}'));
});
