import test from "node:test";
import assert from "node:assert/strict";
import {runPatientSequence as run} from "../lib/live-patient-sequence.ts";
import {patientGuard,routeLiveContext} from "../lib/live-context-route.ts";
import {operationPhase,LiveOrchestrator} from "../lib/live-orchestrator.ts";
import {inEngine} from "../lib/niza-engines.ts";

const patientId=7,patient={id:7},args={patientId,steps:["ultima_evolucion","imagenes_recientes","pagos_recientes"]};
const data={
 list_patient_evolutions:{patient,evolutions:[{id:8,preview:"cortada"}]},
 get_evolution:{found:true,evolution:{patientId,id:8,body:"Nota ficticia",status:"vigente"}},
 list_patient_images:{found:true,patientId,images:[{id:10,kind:"RX",note:"privada"}]},
 list_patient_payments:{found:true,patient,payments:[{id:1,amount:150,paidOn:"2026-01-01"}]},
};
const active=()=>true;
test("desde agenda abre la ficha y reúne tres consultas en una sola orden",async()=>{
 for(const engine of ["directo","gestion","clinico"])assert.ok(inEngine("consult_patient_sequence",engine));
 let screen={section:"Agenda"},calls=[];
 const guard=patientGuard(patientId,undefined,()=>screen.patientId,active);
 assert.equal(await routeLiveContext("consult_patient_sequence",args,{screen:()=>screen,active,blocked:()=>false,navigate:t=>{screen={section:"Ficha clínica",patientId:t.patientId};return {shown:true}},wait:async()=>{}}),null);
 const out=await run(args,guard,async(n,a)=>{calls.push(n);assert.equal(a.patientId,7);if(n==="get_evolution")assert.equal(a.evolutionId,8);return data[n]});
 assert.deepEqual(calls,Object.keys(data));assert.deepEqual(out.completed,args.steps);
 assert.equal(out.results.ultima_evolucion.body,"Nota ficticia");
 assert.equal(out.results.pagos_recientes.items[0].amount,150);
 assert.ok(!JSON.stringify(out).includes("privada"));assert.equal(operationPhase(out),"observed");
});
test("sigue con pasos independientes, sin repetir consultas ni declarar éxito total",async()=>{
 const calls=[];
 const out=await run({...args,steps:["imagenes_recientes","imagenes_recientes","pagos_recientes"]},active,async n=>{calls.push(n);if(n==="list_patient_images")throw Error("sin red");return data[n]});
 assert.deepEqual(calls,["list_patient_images","list_patient_payments"]);assert.deepEqual(out.pending,["imagenes_recientes"]);
 assert.equal(operationPhase(out),"partial");assert.equal(out.done,false);
});
for(const n of Object.keys(data))test("descarta todo ante identidad discordante en "+n,async()=>{
 const out=await run(args,active,async k=>k===n?{...data[k],patientId:88}:data[k]);
 assert.ok(out.blocked);assert.equal(out.results,undefined);
});
test("no permite escrituras ni identificadores dudosos",async()=>{
 for(const bad of [{patientId:0},{patientId:"7"},{steps:[]},{steps:["create_appointment"]},{steps:["pagos_recientes","register_budget_payment"]}]){
  let calls=0;const out=await run({...args,...bad},active,async()=>calls++);assert.equal(calls,0);assert.equal(out.done,false);
 }
});
test("cambio de sesión durante lectura descarta resultados y corta la cola",async()=>{
 const o=new LiveOrchestrator(),epoch=o.beginSession();let count=0;
 const out=await run(args,()=>o.isCurrent(epoch),async n=>{if(++count===2)o.endSession();return data[n]});
 assert.ok(out.blocked);assert.equal(count,2);assert.equal(out.results,undefined);
});
test("página de transporte incompleta no es ausencia de registros",async()=>{
 const out=await run(args,active,async n=>n==="list_patient_images"?{fragment:"{"}:data[n]);
 assert.deepEqual(out.pending,["imagenes_recientes"]);
});
test("una evolución anulada no se presenta como vigente",async()=>{
 const out=await run(args,active,async n=>n==="get_evolution"?{evolution:{...data[n].evolution,status:"anulada"}}:data[n]);
 assert.deepEqual(out.pending,["ultima_evolucion"]);assert.equal(out.results.ultima_evolucion,undefined);
});
test("una lista vacía válida no se interpreta como fallo",async()=>{
 const out=await run({patientId,steps:["ultima_evolucion"]},active,async()=>({patient,evolutions:[]}));
 assert.ok(out.done);assert.ok(out.results.ultima_evolucion.empty);
});

import {PatientTasks} from "../lib/live-patient-sequence.ts";
const start={action:"start",patientId,tasks:["register_budget_payment","create_appointment"]};
test("un abono y una cita conservan confirmaciones y no avanzan por un éxito sin relectura",()=>{
 const t=new PatientTasks();
 assert.equal(t.control(start,patientId).next,"register_budget_payment");
 const check=(r)=>t.observe("register_budget_payment",{patientId},r,patientId);
 assert.equal(check({needsVoiceConfirmation:true}).steps.register_budget_payment,"confirmar");
 assert.equal(check({saved:true}).steps.register_budget_payment,"revisar");
 assert.equal(check({saved:true,verified:true,verificationFailed:true}).next,"register_budget_payment");
 assert.equal(check({saved:true,verified:true}).next,"create_appointment");
 assert.equal(t.observe("create_appointment",{patientId},{verified:true,saved:true},patientId).allVerified,true);
});
test("clear solo termina seguimiento, sin mezclar pacientes ni sesiones",()=>{
 const t=new PatientTasks();
 t.control(start,patientId,10);
 assert.ok(t.control(start,patientId,11).error);
 assert.equal(t.control({action:"status",patientId:9},9,12).found,false);
 t.control(start,patientId,13);
 assert.equal(t.control({action:"status",patientId},patientId,600013).found,false);
 assert.ok(t.control({...start,tasks:["create_appointment","create_appointment"]},7).error);
 t.control(start,7);
 assert.ok(t.control({action:"clear",patientId},7).cleared);
 assert.equal(t.control({action:"status",patientId},7).found,false);
});
test("no conserva textos clínicos, ni confirma una emisión con solo guardar borrador",()=>{
 const t=new PatientTasks();
 t.control({...start,tasks:["fill_clinical_document","save_clinical_review"]},7);
 const progress=t.observe("fill_clinical_document",{emit:true,patientId,content:"privado"},{saved:true,verified:true},7);
 assert.equal(progress.steps.fill_clinical_document,"revisar");
 assert.ok(!JSON.stringify(t).includes("privado"));
 assert.equal(t.observe("save_clinical_review",{patientId:5},{saved:true,verified:true},7),undefined);
});

test("otro abono no hereda la confirmación de una orden terminada",()=>{
 const t=new PatientTasks();
 t.control(start,7);
 const receipt={saved:true,verified:true,patientId:7};
 const payment=flags=>t.observe("register_budget_payment",{patientId:7},{...receipt,...flags},7);
 for(const flags of [{uncertain:true},{done:false},{ok:false},{verificationUnavailable:true},{patientId:8}]){
  assert.equal(payment(flags).steps.register_budget_payment,"revisar");
 }
 payment({});
 assert.ok(t.observe("create_appointment",{patientId:7},receipt,7).allVerified);
 assert.equal(payment({saved:false,uncertain:true}),undefined);
 assert.equal(payment({ok:false}),undefined);
});
