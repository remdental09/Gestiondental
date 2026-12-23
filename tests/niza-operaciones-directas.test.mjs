import test from "node:test";
import assert from "node:assert/strict";
import { NizaClinicOperations, canExecuteDirectly, clinicCapabilities, clinicOperationsTool } from "../lib/live-clinic-operations.ts";
import { appointmentCommunicationTurn } from "../lib/niza-appointment-message.ts";

test("agenda del equipo y correo al paciente son operaciones distintas",()=>{
  assert.ok(clinicCapabilities("Agenda").operations.includes("digest_send"));
  assert.equal(appointmentCommunicationTurn("email","Reenvía la agenda de la semana al personal técnico por correo"),null);
  assert.equal(appointmentCommunicationTurn(null,"Envía la cita al paciente por correo"),"email");
});

test("execute permite solo campos reversibles y relee el valor aplicado",async()=>{
  assert.ok(clinicOperationsTool.parameters.properties.action.enum.includes("execute"));
  assert.ok(canExecuteDirectly("contact_mark",{list:"sinCita",patientId:3,contacted:true}));
  assert.ok(canExecuteDirectly("tariff_preference",{tariffKey:"catalog:1",favorite:false}));
  assert.equal(canExecuteDirectly("tariff_preference",{tariffKey:"catalog:1",favorite:true,unit:"pieza"}),false);
  let numbering="chile",writes=0;
  const ops=new NizaClinicOperations(async(path,opt)=>{
    assert.equal(path,"/api/dental-numbering");
    if(opt.method==="PUT"){writes++;numbering=JSON.parse(opt.body).numbering;}
    return Response.json({numbering});
  });
  const run=(operation,fields)=>ops.run({action:"execute",operation,fields},()=>true);
  for (const op of ["digest_send","team_revoke","patient_delete","cash_open","control_delete","tariff_price","inbox_assign"]) {
    assert.ok((await run(op,{id:1,patientId:1,amount:1,price:10})).error);
  }
  assert.ok((await run("numbering_update",{numbering:"fdi",extra:true})).error);
  assert.equal(writes,0);
  const ok=await run("numbering_update",{numbering:"fdi"});
  assert.equal(ok.verified,true);
  assert.equal(ok.question,undefined);
  assert.equal(writes,1);
});

test("otra tarea no consume la confirmación del correo y dos sí simultáneos no duplican",async()=>{
  let sends=0;
  const niza=new NizaClinicOperations(async(path,opt)=>{
    if(path==="/api/dental-numbering")return Response.json({numbering:"chile"});
    if(opt.method==="POST"){sends++;return Response.json({ok:true});}
    return Response.json({digest:{mailConnected:true,toEmail:"turno@example.org"}});
  });
  const plan=await niza.run({action:"prepare",operation:"digest_send",fields:{}},()=>true);
  await niza.run({action:"prepare",operation:"numbering_update",fields:{numbering:"fdi"}},()=>true);
  const base={action:"apply",reviewId:plan.reviewId};
  assert.deepEqual(niza.confirmationArgs({...base,operation:"digest_send",fields:{}}),base);
  assert.notDeepEqual(niza.confirmationArgs({...base,operation:"patient_delete"}),base);
  assert.notDeepEqual(niza.confirmationArgs({...base,fields:{toEmail:"otra@example.org"}}),base);
  const apply=yes=>niza.run({action:"apply",reviewId:plan.reviewId},()=>true,yes);
  assert.equal((await apply(false)).question,plan.question);
  assert.equal(sends,0);
  const results=await Promise.all([apply(true),apply(true)]);
  assert.equal(results.filter(r=>r.sent).length,1);
  assert.equal(sends,1);
});
