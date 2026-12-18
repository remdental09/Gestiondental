import test from "node:test";
import assert from "node:assert/strict";
import {ClinicalVisit} from "../lib/live-clinical-visit.ts";
import {parseUsage,ranked,outcome,remember,measure,resetSequence} from "../lib/visit-usage.ts";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
function visit(...steps){
 const v=new ClinicalVisit();
 assert.equal(v.control({action:"start",patientId:7,steps},7).active,true);
 return v;
}
const paid={verified:true,saved:true,patientId:7,paymentId:8,budgetId:9};
test("un pago verificado no se repite tras un cruce de agenda",()=>{
 const v=visit("pago","cita");
 assert.ok(v.before("create_appointment",{patientId:7},7).blocked);
 assert.equal(v.observe("register_budget_payment",paid,7).next,"cita");
 v.observe("create_appointment",{needsOverlapConfirmation:true},7);
 assert.ok(v.before("register_budget_payment",{},7).blocked);
 assert.ok(v.before("create_appointment",{newPatient:true},7).blocked);
 assert.equal(v.before("create_appointment",{patientId:7},7),undefined);
 assert.equal(v.observe("create_appointment",{created:true,verified:true,appointment:{id:3,patient_id:7}},7).allVerified,true);
});
test("cita con otra ficha o sin comprobante exige revisión",()=>{
 for(const appointment of [null,{id:2,patient_id:5}]){
 const v=visit("cita","pago");
 assert.equal(v.observe("create_appointment",{appointment,created:true,verified:true},7).steps.cita,"revisar");
 }
});
test("el presupuesto exige folio y no habilita cobros tras un resultado dudoso",()=>{
 const v=visit("presupuesto","pago");
 assert.equal(v.observe("save_budget_draft",{saved:true,verified:true,patientId:7},7).steps.presupuesto,"revisar");
 assert.ok(v.before("register_budget_payment",{},7).blocked);
});
test("retoma en la misma ficha y borra el contexto al salir",()=>{
 const v=visit("presupuesto","pago");
 v.observe("save_budget_draft",{saved:true,verified:true,budgetId:8,patientId:7},7);
 v.focus(7);
 assert.equal(v.control({action:"status",patientId:7},7).next,"pago");
 v.focus(undefined);
 assert.equal(v.control({action:"status",patientId:7},7).active,false);
});
test("un solo dictado verificado cubre cambios aceptados sin duplicarlos",()=>{
 const v=visit("evolucion","odontograma","presupuesto","pago","cita");
 const receipt={verified:true,stage:"verified",saved:true,evolutionId:9,checkedSteps:["odontograma","pago"]};
 assert.equal(v.observe("save_clinical_review",receipt,7,Date.now(),7).next,"presupuesto");
 for(const tool of ["mark_teeth","register_budget_payment"])assert.ok(v.before(tool,{},7).blocked);
});
test("nota literal y resultado parcial nunca confirman las caras",()=>{
 for(const extra of [{noteOnly:true},{partial:true},{stage:"uncertain",verified:false}]){
 const v=visit("evolucion","odontograma");
 const receipt={verified:true,stage:"verified",saved:true,evolutionId:9,patientId:7,checkedSteps:["odontograma"],...extra};
 assert.equal(v.observe("save_clinical_review",receipt,7).steps.odontograma,"pendiente");
 }
});
test("métricas cerradas sin identidad, importes, frases ni tiempos exactos",()=>{
 const event={source:"voz",task:"pagos",result:"pregunta",seconds:3,previous:"inicio"};
 assert.deepEqual(parseUsage(event),event);
 for(const bad of [{text:"x"},{patientId:7},{seconds:3.2},{task:"constructor"},{previous:"x"},{source:"x"}])assert.equal(parseUsage({...event,...bad}),null);
 assert.equal(outcome({verified:true,partial:true}),"parcial");
 const original=globalThis.fetch,events=[];
 globalThis.fetch=async(_,opts)=>events.push(JSON.parse(opts.body));
 try{
 resetSequence();measure("voz","register_budget_payment","pregunta",3489);
 measure("voz","unknown","error");
 assert.deepEqual(events,[event]);
 }finally{globalThis.fetch=original}
});
test("accesos personales solo entre módulos autorizados",()=>{
 const storage=new Map();
 const old=Object.getOwnPropertyDescriptor(globalThis,"localStorage");
 Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}});
 try{
 for(let i=0;i<45;i++)remember("a","pagos");
 assert.equal(remember("a").length,40);assert.deepEqual(remember("b"),[]);
 const tabs=[{value:"imagenes"},{value:"pagos"}];
 assert.equal(ranked(tabs,remember("a"))[0].value,"pagos");
 assert.deepEqual(ranked(tabs.slice(0,1),remember("a")),tabs.slice(0,1));
 }finally{if(old)Object.defineProperty(globalThis,"localStorage",old);else delete globalThis.localStorage}
});
test("migración y contador diario sin datos personales",()=>{
 const db=new DatabaseSync(":memory:");
 db.exec(readFileSync("drizzle/0072_visit_usage.sql","utf8"));
 const file=readFileSync("app/api/visit-usage/route.ts","utf8");
 const insert=db.prepare(file.match(/prepare\("(INSERT INTO visit_usage_daily[^"]+)"/)[1]);
 for(let i=0;i<2;i++)insert.run("2026-12-17","voz","pagos","verificado",3,"inicio");
 assert.equal(db.prepare("select total from visit_usage_daily").get().total,2);
 db.close();
});
test("mide toques y turnos por tramo, sin emitir contenido",async()=>{
 const {FlowMeter,VoiceMeter}=await import("../lib/visit-usage.ts");
 const original=globalThis.fetch,events=[];
 globalThis.fetch=async(_,opts)=>events.push(JSON.parse(opts.body));
 try{
 resetSequence();
 const form=new FlowMeter();form.open("createPatient");form.touch();form.touch();form.accept("createPatient");form.close();
 form.open("addAppointment");form.touch();form.close();
 const voice=new VoiceMeter();voice.heard(100);voice.heard(400);voice.finish("create_appointment","pregunta",1,500);
 voice.finish("create_appointment","verificado",4,3200);
 assert.deepEqual(events.map(e=>[e.source,e.task,e.result]),[["formulario","ingreso","dos"],["formulario","cita","salida"],["turnos","cita","dos"],["habla","cita","verificado"]]);
 assert.equal(events[3].seconds,3);
 }finally{globalThis.fetch=original}
});
