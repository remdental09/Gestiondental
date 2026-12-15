import test from "node:test";
import assert from "node:assert/strict";
import {ClinicalVisit,selectTreatment} from "../lib/live-clinical-visit.ts";
const start=(v,steps=["evolucion","odontograma","especialidad","tratamiento","disponibilidad"])=>v.control({patientId:7,action:"start",steps},7,100);
test("solo avanza tras verificación y respeta el orden",()=>{
 const v=new ClinicalVisit();start(v);
 assert.ok(v.before("mark_teeth",{patientId:7},7,101).blocked);
 v.observe("save_clinical_review",{needsVoiceConfirmation:true},7,102);
 assert.equal(v.control({patientId:7,action:"status"},7,103).steps.evolucion,"confirmar");
 v.observe("save_clinical_review",{saved:true,verified:true},7,104);
 assert.equal(v.control({patientId:7,action:"status"},7,105).next,"odontograma");
 v.observe("mark_teeth",{saved:true,verified:true},7,106);
 v.observe("consult_specialty_record",{found:true,patientId:7},7,107);
 v.observe("complete_budget_treatment",{saved:true,verified:true},7,108);
 v.observe("get_appointment_availability",{day:"2027-01-10",available:false,calendarRefresh:"completed"},7,109);
 assert.equal(v.control({patientId:7,action:"status"},7,110).allVerified,true);
 assert.ok(v.before("mark_teeth",{patientId:7},7,111).blocked);
});
test("escritura incierta no se repite ni se declara verificada",()=>{
 const v=new ClinicalVisit();start(v,["evolucion","tratamiento"]);
 v.observe("save_clinical_review",{saved:true,verificationFailed:true},7,101);
 assert.ok(v.before("save_clinical_review",{patientId:7},7,102).blocked);
 const s=v.control({patientId:7,action:"skip"},7,103);
 assert.equal(s.steps.evolucion,"omitido");assert.equal(s.next,"tratamiento");assert.equal(s.allVerified,false);
});
test("cambio de ficha y caducidad descartan el seguimiento",()=>{
 const v=new ClinicalVisit();start(v);
 assert.equal(v.control({patientId:8,action:"status"},8,101).active,false);
 start(v);assert.equal(v.control({patientId:7,action:"status"},7,600101).active,false);
});
test("no acepta folios ajenos, alternativas, terminados o anulados",()=>{
 const b={id:3,patientId:7,status:"Activo",items:[{label:"Corona"}]};
 assert.equal(selectTreatment([b],7,3,0).label,"Corona");
 for(const bad of [{...b,patientId:8},{...b,isAlternative:true},{...b,status:"Anulado"},{...b,items:[{label:"Corona",doneOn:"2026-12-10"}]}])
  assert.equal(selectTreatment([bad],7,3,0),null);
});
test("la búsqueda de controles distingue cobertura completa y parcial",()=>{
 const v=new ClinicalVisit();start(v,["especialidad","disponibilidad"]);
 v.observe("consult_specialty_record",{found:true,patientId:7},7,101);
 v.observe("search_agenda_availability",{from:"2027-01-10",to:"2027-01-11",slots:[],sources:{googleCheck:"imported_only"}},7,102);
 assert.equal(v.control({patientId:7,action:"status"},7,103).steps.disponibilidad,"revisar");
});
