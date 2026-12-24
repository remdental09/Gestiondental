import test from "node:test";
import assert from "node:assert/strict";
import {ClinicalMonitor} from "../lib/niza-operation-client.ts";
import {incident,incidentSummary} from "../lib/niza-incident.ts";
import {learningReport} from "../lib/niza-learning.ts";
import {validOperation} from "../lib/niza-operations.ts";
import {parseBatch} from "../lib/niza-operation-input.ts";

function simulate(calls,words="Guarda el presupuesto",mode="hands"){
  const events=[];
  const m=new ClinicalMonitor(e=>events.push({...e,build:Date.now()-60000}));
  m.intent.voiceSession(mode);
  if(words)m.intent.heard(1,mode,words);
  for(const [tool,value] of calls){
    const turn=words?undefined:m.voice.bind({},mode);
    m.begin(tool,mode,performance.now(),()=>[],undefined,{},turn).finish({...value,patientName:"PRIVADO"});
  }
  m.stop("closed");
  assert.ok(events.every(r=>validOperation(r)));
  assert.doesNotMatch(JSON.stringify(events),/PRIVADO/);
  return events;
}
const reads=Array.from({length:3},()=>["get_budget_operation_status",{ok:true}]);
const save=v=>["save_budget_draft",v];

test("tres consultas en lugar de guardar, tanto en voz como en chat",()=>{
  for(const mode of ["hands","screen","quiet","text"]){
    const rows=simulate(reads,"Guarda el presupuesto",mode);
    const info=incident(rows.at(-1));
    assert.equal(info.area,"Selección de acciones de Niza");
    assert.ok(info.expected.includes("save_budget_draft"));
    assert.deepEqual(info.repetitions,[["get_budget_operation_status",3]]);
    assert.equal(incident(simulate(reads.slice(1),"Guarda el presupuesto",mode).at(-1)).repetitions.length,0);
    assert.equal(incident(simulate([...reads,save({verified:true,saved:true})],"Guarda el presupuesto",mode).at(-1)),null);
  }
});
test("solo la acción vinculada aporta la causa, se valida al recibirla",async()=>{
  for(const [value,area] of [[{blocked:true,httpStatus:403},"Permisos"],[{ok:false,httpStatus:503},"Respuesta del servidor"],
    [{ok:false,httpStatus:409},"Versión del registro"],[{ok:false,reason:"timeout"},"Tiempo de espera"],
    [{ok:false,message:"Prestación 1: falta el nombre de la prestación."},"Presupuestos de SpeakDent"],
    [{saved:true,verified:false},"Comprobación del resultado"],[{blocked:true},"Origen sin determinar"]]){
    const events=simulate([["find_patient",{blocked:true,httpStatus:403}],save(value)]);
    const row=events.at(-1);
    assert.equal(incident(events.at(-2)).area,area);
    assert.equal(incident(row).area,area);
    const req=new Request("https://example.test/api/live/operations",{method:"POST",headers:{origin:"https://example.test","content-type":"application/json"},body:JSON.stringify(events)});
    assert.deepEqual(await parseBatch(req),events);
    assert.equal(validOperation({...row,points:[{stage:"origin_PRIVADO",code:"blocked",ms:0}]}),false);
  }
});
test("la falta de voz, la demora sin cierre y la espera normal se distinguen",()=>{
  const missing=simulate(reads,"").at(-1);
  assert.equal(missing.result,"intent_unclear");
  assert.match(incident(missing).gaps.join(),/transcripción/);
  const row=simulate([save({pending:true})]).at(-2);
  assert.equal(incident(row),null);
  const running={...row,result:"running"};
  assert.equal(incident(running,running.at+179999),null);
  assert.equal(incident(running,running.at+180000).area,"Cierre de la operación");
  assert.match(incident({...missing,points:[...missing.points,{stage:"voice_overflow",code:"uncertain",ms:0}]}).gaps.join(),/lista de acciones está incompleta/);
});
test("recurrencias separadas por recorrido, plataforma, versión y modo sin retener identificadores",()=>{
  const a=simulate(reads).at(-1);
  const b={...a,id:crypto.randomUUID(),flow:crypto.randomUUID()};
  for(const change of [{flow:a.flow},{platform:"ios"},{mode:"quiet"},{build:a.build-1}]){
    const info=incidentSummary([a,{...b,...change}],Date.now());
    assert.equal(info.recurring.length,0);
  }
  const summary=learningReport([a,b]).incidents;
  assert.equal(summary.loops,2);
  assert.equal(summary.recurring[0].flows,2);
  assert.ok(!JSON.stringify(summary).includes(a.flow));
});
test("varias órdenes o llamadas en turnos separados no se consideran un ciclo",()=>{
  const events=simulate(reads,"Guarda el presupuesto y envía el presupuesto por correo");
  const reviews=events.filter(e=>e.tool==="intent_review"&&e.result!=="voice_connected");
  assert.ok(reviews.length>1);
  assert.equal(incidentSummary(reviews,Date.now()).loops,0);
  assert.equal(incidentSummary(reads.map(call=>simulate([call]).at(-1)),Date.now()).loops,0);
});
test("no atribuye dos fallos distintos a un solo motivo ni marca un ciclo tras cumplir la orden",()=>{
  for(const mode of ["hands","text"]){
    const conflict=simulate([save({blocked:true,httpStatus:403}),save({ok:false,httpStatus:503})],"Guarda el presupuesto",mode).at(-1);
    assert.equal(incident(conflict).area,"Origen sin determinar");
    assert.match(incident(conflict).gaps.join(),/varios intentos/);
  }
  const done={ok:true,saved:true,verified:true};
  const extra=simulate([save(done),["document_save",done],...reads],"Guarda el presupuesto","text").at(-1);
  assert.equal(extra.result,"different_action");
  assert.equal(incident(extra).repetitions.length,0);
});
test("una lectura auxiliar de presupuesto no convierte el rechazo de una receta en fallo de presupuesto",()=>{
  for(const mode of ["hands","text"]){
    const row=simulate([reads[0],["document_save",{ok:false,problems:["PRIVADO"]}]],"Guarda la receta",mode).at(-1);
    assert.equal(incident(row).area,"Ejecución en SpeakDent");
    assert.equal(incident(row).evidence,"Validación del documento");
  }
});
