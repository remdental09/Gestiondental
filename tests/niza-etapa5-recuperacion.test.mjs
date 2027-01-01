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

// Etapa 5, segunda parte (15-dic-2026): causa dicha en palabras, cita nueva comprobada y agenda de varios días.
const slotRow=(over={})=>({appointmentId:5,patientId:3,day:"2026-12-18",time:"10:00",minutes:30,status:"agendada",...over});
const newArgs={patientId:3,day:"2026-12-18",time:"10:00",minutes:30,reason:"control"};
test("la causa se dice en palabras: sin conexión, servicio caído, permisos",async()=>{
 const lost=await recoverAction("create_appointment",{},async()=>{throw Error("red")},()=>true,wait);
 assert.equal(lost.body.cause,"sin_conexion");assert.match(lost.body.message,/se cortó la conexión/);
 const down=await recoverAction("list_patient_evolutions",{},async()=>({status:503,body:{}}),()=>true,wait);
 assert.equal(down.body.cause,"servicio_no_disponible");assert.match(down.body.message,/No des cifras ni digas que no hay resultados/);
 const denied=await recoverAction("find_patient",{},async()=>({status:403,body:{error:"sin acceso"}}),()=>true,wait);
 assert.equal(denied.status,403);assert.equal(denied.body.cause,"sin_permiso");assert.equal(denied.body.error,"sin acceso");
});
test("cita nueva con respuesta perdida: si ahora figura una más que antes, no se crea otra",async()=>{
 const names=[];let created=false;
 const r=await recoverAction("create_appointment",newArgs,async name=>{
  names.push(name);
  if(name==="create_appointment"){created=true;throw Error("red");}
  return {status:200,body:{appointments:created?[slotRow()]:[]}};
 },()=>true,wait);
 assert.deepEqual(names,["list_app_appointments","create_appointment","list_app_appointments"]);
 assert.equal(r.body.verified,true);assert.equal(r.body.recovered,true);
});
test("cita nueva: una cita que ya existía antes no se toma por la nueva",async()=>{
 const r=await recoverAction("create_appointment",newArgs,async name=>{
  if(name==="create_appointment")throw Error("red");
  return {status:200,body:{appointments:[slotRow()]}};
 },()=>true,wait);
 assert.equal(r.body.uncertain,true);assert.equal(r.body.verified,undefined);
});
test("cita nueva: si no se pudo leer antes, no se afirma nada",async()=>{
 const r=await recoverAction("create_appointment",newArgs,async name=>{
  if(name==="create_appointment")throw Error("red");
  return {status:503,body:{}};
 },()=>true,wait);
 assert.equal(r.body.uncertain,true);
});
test("agenda de varios días: lee cada día por la vía interna y declara alcance parcial",async()=>{
 const asked=[];
 const r=await recoverAction("list_agenda",{from:"2026-12-15",to:"2026-12-17"},async(name,args)=>{
  if(name==="list_agenda")return {status:503,body:{}};
  asked.push(args.day);return {status:200,body:{appointments:[slotRow({day:args.day,appointmentId:asked.length})]}};
 },()=>true,wait);
 assert.deepEqual(asked,["2026-12-15","2026-12-16","2026-12-17"]);
 assert.equal(r.body.partial,true);assert.equal(r.body.appointments.length,3);assert.equal(r.body.recovery,"speakdent_only");
});
test("agenda: más de 7 días o un día que falla no se presenta como completa",async()=>{
 const long=await recoverAction("list_agenda",{from:"2026-12-01",to:"2026-12-31"},async()=>({status:503,body:{}}),()=>true,wait);
 assert.equal(long.body.recovery,"unavailable");
 const broken=await recoverAction("list_agenda",{from:"2026-12-15",to:"2026-12-16"},async(name,args)=>
  name==="list_agenda"?{status:503,body:{}}:args.day==="2026-12-16"?{status:500,body:{}}:{status:200,body:{appointments:[]}},()=>true,wait);
 assert.equal(broken.body.recovery,"unavailable");assert.equal(broken.body.partial,undefined);
});
