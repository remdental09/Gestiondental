import test from "node:test";
import assert from "node:assert/strict";
import {tools, classify} from "../lib/niza-operations.ts";
import {executionPolicy,TurnEffects} from "../lib/niza-execution.ts";
import {communicationFinished,appointmentCommunicationBlocked,routeAppointmentContext} from "../lib/niza-appointment-message.ts";
import {MobileClinicalScope} from "../lib/mobile-clinical.ts";
import {newAppointmentEmailSession} from "../lib/live-appointment-email.ts";

test("cada operación recibe la tarea actual sin heredar el envío anterior ni perder su reserva",()=>{
 const names=Object.keys(tools);
 assert.ok(names.length>=162);
 for(const name of names){
  const args={patientId:101},policy=executionPolicy(name,args);
  const effects=new TurnEffects(),order={turn:2,name,args,patient:101,explicitPatient:101,stale:false};
  const receipt=effects.reserveOrder(order);
  for(const previous of ["email","pending","whatsapp"]){
   const mail=newAppointmentEmailSession();
   mail.sent.add("emitido");mail.pending={key:"cita"};mail.reviews.set("cita",{});
   const {next,detached}=routeAppointmentContext(previous,"Ahora evoluciona a Ficha Ficticia",false,mail);
   assert.equal(detached,true,name);assert.equal(next,null,name);
   assert.equal(mail.pending,undefined);assert.equal(mail.reviews.size,0);assert.ok(mail.sent.has("emitido"));
   assert.equal(appointmentCommunicationBlocked(name,next,false,"",policy.kind==="navigation"),
     ["send_appointment_email","prepare_appointment_whatsapp"].includes(name),name);
  }
  if(["draft","effect"].includes(policy.kind)&&name!=="save_budget_draft"){
   assert.equal(typeof receipt?.finish,"function",name);
   assert.equal(effects.reserveOrder(order)?.reason,"same_turn_retry",name);
  }
  assert.equal(effects.reserveOrder({...order,patient:202})?.reason,"patient_mismatch",name);
 }
});

test("aclaraciones de una cita conservan el contexto, un parcial nunca otorga canal",()=>{
 const mail=newAppointmentEmailSession();
 const ask=(prev,text,final=true)=>routeAppointmentContext(prev,text,final,mail).next;
 assert.equal(ask(null,"Envíalo por correo",false),null);
 assert.equal(ask(null,"Envíalo por correo"),"email");
 mail.pending={key:"cita"};
 for(const phrase of ["Del viernes a las 10", "Por favor", "Sí", "¿Cuál es su correo?", "Muestra la agenda"])
  assert.equal(ask("email",phrase),"email",phrase);
 assert.ok(mail.pending);
 assert.equal(ask("email","Por WhatsApp"),"whatsapp");
 assert.equal(mail.pending,undefined);
 for(const phrase of ["Abre su ficha","Muéstrame el odontograma","Prepara el presupuesto","Registra un pago","Dicta la evolución","Ingresa un paciente","Consulta los aranceles","No lo envíes"])
  assert.equal(ask("email",phrase),null,phrase);
});
test("una coincidencia administrativa no habilita una ficha, ni se hereda una identidad anterior",()=>{
 const scope=new MobileClinicalScope();
 const single={foundInApp:true,matches:[{id:101,name:"Ficha Ficticia"}],matchCount:1,needsClarification:false};
 assert.equal(classify("find_patient",single,[]),"identified");
 const checked={...single,mobileIdentified:"name"};
 for(const bad of [single,{...checked,needsClarification:true},{...checked,matchCount:2},{...checked,foundInApp:false},{...checked,error:"fallo"}]){
  assert.equal(scope.found(checked,1),101);
  assert.equal(scope.found(bad,1),undefined);
  assert.equal(scope.resolve("open_patient_record",{patientId:101},1).recordSignal,"record_identity");
 }
 scope.found(checked,1);
 for(const tool of ["open_patient_record","get_patient_record","structure_clinical_evolution"]){
  assert.ok(scope.resolve(tool,{patientId:202},1).problem);
  assert.ok(scope.resolve(tool,{patientId:101,fullName:"Otro Paciente"},1).problem);
 }
 assert.equal(scope.resolve("open_patient_record",{patientId:101},2).recordSignal,"record_changed");
});

test("cerrar el canal solo al recibir un envío acreditado",()=>{
 for(const tool of ["send_appointment_email","send_budget_email"]){
  assert.equal(communicationFinished(tool,'{"sent":true}'),true);
  for(const output of ['{"sent":false}','{"sent":true,"uncertain":true}','{"needsVoiceConfirmation":true}',""])
    assert.equal(communicationFinished(tool,output),false);
 }
 assert.equal(communicationFinished("prepare_budget_email",'{"sent":true}'),false);
});

test("un fragmento ambiguo conserva el reenvío hasta aclarar el objetivo",()=>{
 const mail=newAppointmentEmailSession(),offer={id:"una",key:"cita",askedAt:10};
 mail.pending=offer;
 mail.reviews.set("cita",{});
 let mode="email";
 for(const [text,final] of [["Muestra",false],["Muestra la",false],["Muestra la ag",false],["Muestra la agenda",true],["Sí",true]]){
  const r=routeAppointmentContext(mode,text,final,mail);
  assert.equal(r.detached,false,text);
  mode=r.next;
  assert.equal(mode,"email");
  assert.equal(mail.pending,offer);
  assert.equal(mail.reviews.size,1);
 }
 for(const prefix of ["Revisa","Consulta la","Abre el","Prepara","Ingresa","Muestra la fi","Muéstrame el telé"])
  assert.equal(routeAppointmentContext(mode,prefix,false,mail).detached,false,prefix);
 assert.equal(routeAppointmentContext(mode,"Muestra la ficha",false,mail).detached,true);
 assert.equal(mail.pending,undefined);
 assert.equal(mail.reviews.size,0);
});
