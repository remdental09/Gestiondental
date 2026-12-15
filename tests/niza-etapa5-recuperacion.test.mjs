import test from "node:test";
import assert from "node:assert/strict";
import {recoverAction} from "../lib/niza-recovery.ts";
const wait=async()=>{};
test("reintenta una lectura transitoria una vez",async()=>{
 let n=0;const r=await recoverAction("find_patient",{},async()=>{if(!n++)throw Error("red");return {status:200,body:{found:true}}},()=>true,wait);
 assert.equal(n,2);assert.equal(r.body.found,true);
});
test("no repite escrituras aunque se pierda la respuesta",async()=>{
 let n=0;const r=await recoverAction("create_appointment",{},async()=>{n++;throw Error("red")},()=>true,wait);
 assert.equal(n,1);assert.equal(r.body.uncertain,true);
});
test("agenda alternativa declara alcance parcial",async()=>{
 const calls=[];const r=await recoverAction("list_agenda",{from:"2026-12-15",to:"2026-12-15",patientId:3},async(name,args)=>{
 calls.push([name,args]);return name==="list_app_appointments"?{status:200,body:{appointments:[]}}:{status:503,body:{}};
 },()=>true,wait);
 assert.equal(calls.length,3);assert.deepEqual(calls[2],["list_app_appointments",{day:"2026-12-15",patientId:3}]);assert.equal(r.body.partial,true);
});
test("no degrada filtros ni responde tras cambiar de sesión",async()=>{
 let n=0,active=true;const r=await recoverAction("list_agenda",{from:"2026-12-15",to:"2026-12-15",professional:"Luis"},async()=>{n++;return {status:503,body:{}}},()=>active,async()=>{active=false});
 assert.equal(n,1);assert.equal(r.status,409);
});
test("errores de permisos y validación no se reintentan",async()=>{
 let n=0;const r=await recoverAction("find_patient",{},async()=>{n++;return {status:403,body:{error:"sin acceso"}}},()=>true,wait);
 assert.equal(n,1);assert.equal(r.status,403);
});
test("no reemplaza agenda con una lista interna si hay filtros",async()=>{
 const names=[];const r=await recoverAction("list_agenda",{from:"2026-12-15",to:"2026-12-15",confirmation:"confirmadas"},async name=>{names.push(name);return {status:503,body:{}}},()=>true,wait);
 assert.deepEqual(names,["list_agenda","list_agenda"]);assert.equal(r.body.recovery,"unavailable");
});

test("comprueba un movimiento incierto por ID sin repetirlo",async()=>{
 const names=[];const r=await recoverAction("move_app_appointment",{appointmentId:8,patientId:3,day:"2026-12-16",time:"10:00"},async name=>{
 names.push(name);if(name==="move_app_appointment")throw Error("red");
 return {status:200,body:{appointments:[{appointmentId:8,patientId:3,day:"2026-12-16",time:"10:00",status:"agendada"}]}};
 },()=>true,wait);
 assert.deepEqual(names,["move_app_appointment","list_app_appointments"]);assert.equal(r.body.targetStateVerified,true);
});
test("una cita de otra ficha no confirma el movimiento",async()=>{
 const r=await recoverAction("move_app_appointment",{appointmentId:8,patientId:3,day:"2026-12-16",time:"10:00"},async name=>{
 if(name==="move_app_appointment")throw Error("red");
 return {status:200,body:{appointments:[{appointmentId:8,patientId:4,day:"2026-12-16",time:"10:00"}]}};
 },()=>true,wait);assert.equal(r.body.uncertain,true);
});
