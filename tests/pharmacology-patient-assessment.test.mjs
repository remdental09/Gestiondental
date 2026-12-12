import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {assessPatientReference,parsePatientAssessment} from "../lib/pharmacology-patient-assessment.ts";
import {emptyAnamnesis} from "../lib/anamnesis.ts";
const adult={ageYears:40,anamnesis:{...emptyAnamnesis(),allergies:"Niega",medications:"Niega",pregnancy:"no-aplica",anticoagulants:"no"}};
test("criterios exactos e identidad estricta; no acepta contexto inventado por modelo",()=>{
 const req={patientId:1,drug:"Amoxicilina",indication:"Indicación ficticia",presentation:"Presentación ficticia"};
 assert.ok(parsePatientAssessment(req));
 for(const v of [{...req,patientId:"1"},{...req,patientId:0},{...req,indication:" "},{...req,ageYears:30},{...req,confirmed:true}])assert.equal(parsePatientAssessment(v),null);
});
test("alerta de alergia prioritaria, sin autorizar posología",()=>{
 const out=assessPatientReference("Amoxicilina",{...adult,anamnesis:{...adult.anamnesis,allergies:"Alergia a penicilina"}});
 assert.equal(out.status,"major_alert");
 assert.ok(out.issues.some(i=>i.kind==="major"));
 assert.equal(out.proposalAllowed,false);assert.equal(out.canCertifySafety,false);
});
test("menores, embarazo y antecedentes renales quedan fuera de aplicación automática",()=>{
 for(const ctx of [{...adult,ageYears:12},{...adult,anamnesis:{...adult.anamnesis,pregnancy:"embarazada"}},{...adult,anamnesis:{...adult.anamnesis,conditions:["renal"]}}]){
  const out=assessPatientReference("Paracetamol",ctx);
  assert.ok(out.issues.some(i=>i.kind==="scope"));assert.equal(out.proposalAllowed,false);
 }
});
test("ausencia de datos y de alertas no acredita seguridad",()=>{
 const missing=assessPatientReference("Paracetamol",{});
 assert.equal(missing.status,"missing_information");assert.ok(missing.issues.some(i=>/Alergias sin registrar/.test(i.message)));
 const out=assessPatientReference("Paracetamol",adult);
 assert.equal(out.status,"manual_review_required");assert.equal(out.requiresProfessionalReview,true);
 assert.equal(out.proposalAllowed,false);assert.equal(out.canCertifySafety,false);
});
test("servidor verifica propiedad de ficha, inscripción y referencia única; voz descarta cambio de paciente",()=>{
 const route=readFileSync(new URL("../app/api/documentos/adecuacion-farmacologica/route.ts",import.meta.url),"utf8");
 const voice=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
 assert.match(route,/isStaffRole\(spaceRoleOf\(user\)\)/);assert.match(route,/clinicalReviewer\(await loadRegistration/);
 assert.match(route,/eq\(patients.ownerId,user.userId\)/);assert.match(route,/loadAnamnesis\(user.userId,input.patientId,true\)/);
 assert.match(route,/matches.length!==1/);assert.match(route,/proposalAllowed:false/);
 assert.doesNotMatch(route,/\.insert\(|\.update\(|\.delete\(|proposalAllowed:true/);
 assert.match(voice,/item.name === "assess_reviewed_regimen"/);
 assert.match(voice,/current\(\)&&res.ok\?assessment/);
});
