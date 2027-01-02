import {test} from "node:test";
import assert from "node:assert/strict";
import {runPatientSequence} from "../lib/live-patient-sequence.ts";
import {desktopPlan,openTaskModule} from "../lib/niza-desktop-task.ts";
const args={patientId:7,steps:["ultima_evolucion","pagos_recientes","imagenes_recientes"]};
const data={patient:{id:7},patientId:7,evolutions:[{id:11}],evolution:{id:11,patientId:7,body:"test"},payments:[],images:[],found:true};
test("lecturas anticipadas en paralelo, orden estable y detalle dependiente",async()=>{
 const calls=[];
 const read=async name=>{calls.push(name);return data};
 const serial=await runPatientSequence(args,()=>true,read);
 calls.length=0;
 const parallel=await runPatientSequence(args,()=>true,read,true);
 assert.deepEqual(parallel,serial);
 assert.deepEqual(calls,["list_patient_evolutions","list_patient_payments","list_patient_images","get_evolution"]);
 assert.deepEqual(parallel.completed,args.steps.slice(0,3));
});
test("una ficha discordante o sesión vencida descarta todo",async()=>{
 for(const changed of [true,false]){
 let current=true;
 const out=await runPatientSequence(args,()=>current,async name=>{
  if(name==="list_patient_images"){if(changed)current=false;return {...data,patientId:99}}
  return data;
 },true);
 assert.equal(out.blocked,true);assert.equal(out.results,undefined);
 }
});
test("un error conserva solo lo comprobado y nunca reintenta",async()=>{
 let count=0;
 const out=await runPatientSequence(args,()=>true,async name=>{
 if(name==="list_patient_images"){count++;throw Error("offline")}
 return data;
 },true);
 assert.equal(count,1);assert.equal(out.partial,true);assert.deepEqual(out.pending,["imagenes_recientes"]);
});
test("rechaza una escritura antes de iniciar cualquier consulta",async()=>{
 let calls=0;const out=await runPatientSequence({...args,steps:["pagos_recientes","save_budget_draft"]},()=>true,async()=>++calls,true);
 assert.equal(out.done,false);assert.equal(calls,0);
});
test("orden encadenada interrumpida no repite navegación",async()=>{
 assert.equal(desktopPlan("abre evoluciones y abre presupuestos",7).length,2);
 let current=true,nav=0;
 const out=await openTaskModule({kind:"patient",patientId:7,tab:"presupuestos"},{screen:()=>({patientId:7,tab:"Resumen"}),navigate:()=>{nav++;return {shown:true}},blocked:()=>false},()=>current,async()=>{current=false});
 assert.equal(nav,1);assert.equal(out.done,false);
});
