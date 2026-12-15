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

const skip={action:"skip",patientId};
const paid={saved:true,verified:true,patientId};
test("cola de una orden: no adelanta la cita ni duplica el pago",async()=>{
 const plan=new PatientTasks(),queue=new LiveOrchestrator(),session=queue.beginSession();
 plan.control(start,patientId);
 const writes=[];
 const execute=(name,result)=>queue.enqueue(session,active,async()=>{
  const input={patientId};
  if(plan.before(name,input,patientId))return;
  await Promise.resolve();
  writes.push(name);
  plan.observe(name,input,result,patientId);
 });
 const [pay,book]=start.tasks;
 await Promise.all([execute(book,paid),execute(pay,paid),execute(pay,paid),execute(book,paid),execute(book,paid)]);
 assert.deepEqual(writes,[pay,book]);
 assert.ok(plan.control({action:"status",patientId},patientId).allVerified);
});
test("la incertidumbre permite consultar pero no repetir ni adelantar",()=>{
 const plan=new PatientTasks(),[pay,book]=start.tasks;
 plan.control(start,patientId);
 plan.observe(pay,{patientId},{uncertain:true},patientId);
 for(const name of [pay,book])assert.ok(plan.before(name,{patientId},patientId).blocked);
 assert.equal(plan.before("list_patient_payments",{patientId},patientId),undefined);
 const ask=plan.control(skip,patientId);
 assert.equal(ask.needsVoiceConfirmation,true);
 assert.equal(plan.control({action:"status",patientId},patientId).next,pay);
 const omitted=plan.control({...skip,confirmationId:ask.confirmationId},patientId);
 assert.deepEqual(omitted.omitted,[pay]);
 assert.equal(omitted.next,book);
 assert.equal(plan.control({...skip,confirmationId:ask.confirmationId},patientId).needsVoiceConfirmation,true);
 assert.ok(plan.before(pay,{patientId},patientId).blocked);
 const end=plan.observe(book,{patientId},paid,patientId);
 assert.ok(end.finished);assert.equal(end.allVerified,false);
});
test("una respuesta tardía no omite el siguiente paso",()=>{
 const t=new PatientTasks();
 t.control(start,7,100);
 const token=t.control(skip,7,101).confirmationId;
 assert.ok(t.control({...skip,confirmationId:token},7,120101).needsVoiceConfirmation);
 const current=t.control(skip,7,120102);
 t.observe(start.tasks[0],{patientId},paid,7,120103);
 const late=t.control({...skip,confirmationId:current.confirmationId},7,120104);
 assert.equal(late.next,"create_appointment");
 assert.ok(late.needsVoiceConfirmation);
});
test("el plan protege la identidad sin afectar órdenes individuales",()=>{
 const t=new PatientTasks();
 assert.equal(t.before("create_appointment",{},undefined),undefined);
 t.control(start,7);
 assert.ok(t.before("register_budget_payment",{patientId:8},7).blocked);
 assert.ok(t.before("create_appointment",{newPatient:true},7).blocked);
 assert.ok(t.before("register_budget_payment",{patientId},8).blocked);
 assert.equal(t.control({action:"status",patientId:8},8).found,false);
});
test("solicitar confirmación no es verificar, un resultado contradictorio exige revisión",()=>{
 const t=new PatientTasks();
 t.control(start,7);
 t.observe(start.tasks[0],{patientId},{needsVoiceConfirmation:true},7);
 assert.ok(t.awaitingConfirmation(start.tasks[0]));
 assert.ok(t.before(start.tasks[1],{patientId},7).blocked);
 const progress=t.observe(start.tasks[0],{patientId},{needsVoiceConfirmation:true,uncertain:true},7);
 assert.equal(progress.steps.register_budget_payment,"revisar");
});
test("la preparación de documentos sigue disponible sin emitir otro paso",()=>{
 const t=new PatientTasks();
 t.control({...start,tasks:["save_clinical_review","fill_clinical_document"]},7);
 assert.equal(t.before("fill_clinical_document",{patientId,list:true},7),undefined);
 for(const flag of ["emit","save","email","print"])assert.ok(t.before("fill_clinical_document",{patientId,[flag]:true},7).blocked);
});

test("ir a Agenda suspende la orden y no permite saltar un abono incierto",()=>{
 const t=new PatientTasks();
 t.control(start,patientId);
 t.observe("register_budget_payment",{patientId},{uncertain:true},patientId);
 const old=t.control(skip,patientId);
 t.observe("open_section",{section:"Agenda"},{shown:true},undefined);
 for(let i=0;i<2;i++)assert.ok(t.before("create_appointment",{patientId},undefined).blocked);
 t.observe("list_agenda",{},{found:true},undefined);
 t.observe("open_patient_record",{patientId},{shown:true},patientId);
 const status=t.control({patientId,action:"status"},patientId);
 assert.equal(status.steps.register_budget_payment,"revisar");
 assert.ok(t.before("create_appointment",{patientId},patientId).blocked);
 assert.ok(t.control({...skip,confirmationId:old.confirmationId},patientId).needsVoiceConfirmation);
});
