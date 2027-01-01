import test from "node:test";
import assert from "node:assert/strict";
import {canUseLiveAgendaWrite, liveAgendaAuditKind} from "../lib/live-agenda-role.ts";
test("dentista invitado puede gestionar agenda y no adquiere otras escrituras",()=>{
 for(const name of ["create_appointment","move_app_appointment","cancel_app_appointment","cancel_agenda_event","move_agenda_event","set_appointment_status","create_agenda_block","remove_agenda_block"]){
  assert.equal(canUseLiveAgendaWrite("dentista",name),true);
  assert.equal(canUseLiveAgendaWrite("asistente",name),false);
 }
 for(const name of ["append_clinical_evolution","set_tooth_status","save_periodontal_exam","update_patient_contact"])
  assert.equal(canUseLiveAgendaWrite("dentista",name),false);
});
test("auditoría distingue escritura de preguntas y errores",()=>{
 assert.equal(liveAgendaAuditKind("create_appointment",{created:true}),"niza.agenda.create_appointment");
 assert.equal(liveAgendaAuditKind("create_appointment",{needsBoxSelection:true}),null);
 assert.equal(liveAgendaAuditKind("create_appointment",{error:"error"}),null);
 assert.equal(liveAgendaAuditKind("update_patient_contact",{ok:true}),null);
});
