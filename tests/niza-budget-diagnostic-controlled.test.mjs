import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {budgetItemsProblem} from "../lib/budget-plans.ts";
import {ClinicalMonitor} from "../lib/niza-operation-client.ts";
import {validOperation} from "../lib/niza-operations.ts";
import {budgetDiagnosticText} from "../lib/niza-budget-diagnostic.ts";
import {parseBatch} from "../lib/niza-operation-input.ts";
import {recordOperations,operationReport} from "../app/niza-operations-db.ts";
import {initial} from "../lib/niza-operation-report.ts";

test("rechazo ficticio recorre medición, recepción y centro sin datos clínicos",async()=>{
  const events=[];
  const measure=new ClinicalMonitor(event=>events.push(event)).begin("make_budget","text",performance.now(),()=>[],undefined,{save:true});
  assert.ok(measure);
  const problem=budgetItemsProblem([{label:"",amount:0}],true);
  assert.equal(problem.message,"Prestación 1: falta el nombre de la prestación.");
  measure.finish({ok:false,saved:false,message:problem.message,patientName:"NOMBRE PRIVADO",title:"TEXTO PRIVADO"});
  const event=events.at(-1);
  assert.equal(event.result,"failed");
  assert.equal(validOperation(event),true);
  assert.doesNotMatch(JSON.stringify(event),/NOMBRE PRIVADO|TEXTO PRIVADO/);
  const request=new Request("https://example.test/api/live/operations",{method:"POST",headers:{origin:"https://example.test","content-type":"application/json"},body:JSON.stringify([event])});
  const batch=await parseBatch(request);
  assert.equal(batch.length,1);
  const sqlite=new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(new URL("../drizzle/0083_niza_operations.sql",import.meta.url),"utf8"));
  const db={prepare(query){const stmt=sqlite.prepare(query);return {bind(...values){return {all:()=>({results:stmt.all(...values)})}}}},batch:items=>items.map(item=>item.all())};
  await recordOperations(db,batch);
  const report=await operationReport(db,initial,Date.now());
  const observed=report.recent.find(row=>row.id===event.id);
  assert.ok(observed);
  assert.equal(observed.tool,"make_budget");
  assert.equal(budgetDiagnosticText(observed.points.find(point=>point.budgetDiagnostic).budgetDiagnostic),problem.message);
  sqlite.close();
});

test("no guarda errores arbitrarios ni acepta detalles clínicos en el evento",()=>{
  const events=[];
  const monitor=new ClinicalMonitor(event=>events.push(event));
  monitor.begin("save_budget_draft","text",performance.now(),()=>[],undefined,{}).finish({ok:false,saved:false,message:"Error para NOMBRE PRIVADO"});
  const event=events.at(-1);
  assert.equal(event.result,"failed");
  assert.doesNotMatch(JSON.stringify(event),/NOMBRE PRIVADO/);
  assert.equal(validOperation(event),true);
  event.points.push({stage:"content",code:"blocked",ms:0,budgetDiagnostic:{kind:"missing_name",item:1,patient:"NOMBRE PRIVADO"}});
  assert.equal(validOperation(event),false);
});

test("el guardado directo conserva un motivo fijo, y una confirmación no se marca como rechazo",()=>{
  const events=[];
  const monitor=new ClinicalMonitor(event=>events.push(event));
  monitor.begin("save_budget_draft","text",performance.now(),()=>[],undefined,{}).finish({ok:false,saved:false,message:"Falta el nombre del presupuesto."});
  const rejected=events.at(-1);
  assert.equal(rejected.result,"failed");
  assert.equal(budgetDiagnosticText(rejected.points.find(point=>point.budgetDiagnostic).budgetDiagnostic),"Falta el nombre del presupuesto.");
  monitor.begin("save_budget_draft","text",performance.now(),()=>[],undefined,{}).finish({ok:true,saved:false,needsConfirmation:true});
  assert.equal(events.at(-1).result,"waiting");
  assert.equal(events.at(-1).points.some(point=>point.budgetDiagnostic),false);
});

test("montos, identificadores, descuentos y límites conservan la causa sin la etiqueta",()=>{
  const label="ETIQUETA PRIVADA";
  for(const rows of [[null],[{label,amount:-1}],[{label,amount:1.5}],[{label,amount:1_000_000_001}],
    [{label,amount:5,quantity:2,unitPrice:3}],[{label,amount:1,billingUnit:"inexistente"}],
    [{label,amount:10,discountPercent:101}],[{label,amount:1,discountAmount:2}],
    [{label,amount:1,itemId:"?"}],[{label,amount:1e9},{label,amount:1}],Array(101).fill({label,amount:1})]){
    const problem=budgetItemsProblem(rows,true);
    assert.ok(problem);
    const events=[];
    const measure=new ClinicalMonitor(e=>events.push(e)).begin("save_budget_draft","hands",performance.now(),()=>[]);
    for(let i=0;i<50;i++)measure.step("input","ok");
    measure.finish({ok:false,saved:false,message:problem.message+" El borrador se conserva sin cambios."});
    const event=events.at(-1);
    assert.equal(validOperation(event),true);
    assert.doesNotMatch(JSON.stringify(event),/ETIQUETA/);
    const detail=event.points.find(p=>p.budgetDiagnostic).budgetDiagnostic;
    assert.equal(budgetDiagnosticText(detail),problem.message.replace(" «"+label+"»",""));
  }
});

test("una espera, cancelación, éxito o incertidumbre nunca se rotula como rechazo",()=>{
  const events=[];
  const monitor=new ClinicalMonitor(e=>events.push(e));
  for(const tool of ["make_budget","save_budget_draft"]){
    for(const [data,result] of [
      [{ok:false,needsPriceDecision:true},"waiting"],[{ok:false,needsChoice:true},"waiting"],
      [{ok:false,pending:true},"waiting"],[{ok:false,uncertain:true},"unverified"],
      [{ok:false,cancelled:true},"cancelled"],[{saved:true,verified:true},"verified"],
      [{ok:false,saved:true,verified:false},"unverified"]]){
      monitor.begin(tool,"hands",performance.now(),()=>[]).finish({saved:false,revision:"1",...data});
      assert.equal(events.at(-1).result,result);
      assert.equal(events.at(-1).points.some(p=>p.budgetDiagnostic),false);
    }
  }
});

test("los rechazos sin texto conocido conservan el código técnico o el estado sin copiar texto libre",()=>{
  const events=[];
  const monitor=new ClinicalMonitor(e=>events.push(e));
  for(const [value,kind] of [[{reason:"source_changed"},"source_changed"],[{httpStatus:403},"http"],[{reason:"__proto__"},"unclassified"]]){
    monitor.begin("save_budget_draft","text",performance.now(),()=>[]).finish({ok:false,message:"NOMBRE PRIVADO",...value});
    const row=events.at(-1);
    assert.equal(validOperation(row),true);
    assert.equal(row.points.find(p=>p.budgetDiagnostic).budgetDiagnostic.kind,kind);
    assert.doesNotMatch(JSON.stringify(row),/NOMBRE PRIVADO/);
  }
});
