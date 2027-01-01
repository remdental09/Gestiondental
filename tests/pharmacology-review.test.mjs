import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {pharmacologyVoiceReference,reviewPrescription,SOURCE_REVIEW_STATUS} from "../lib/pharmacology-review.ts";
import {consultVademecumData} from "../lib/vademecum.ts";
const nucleo=JSON.parse(readFileSync(new URL("../public/datos/vademecum/nucleo-dental-sdcep.json",import.meta.url),"utf8"));
const fda=JSON.parse(readFileSync(new URL("../public/datos/vademecum/fda-extractos.json",import.meta.url),"utf8"));
test("voz: el vademécum entrega la sugerencia (pauta y cálculos) sin frenar la receta",()=>{
 const data={nucleo,fda};
 for(const query of [{farmaco:"amoxicilina",edad_anos:30},{farmaco:"levetiracetam",edad_anos:30},{escenario:"dolor agudo"},{anestesico:"lidocaina",peso_kg:70}]){
  const raw=consultVademecumData(query,data);
  assert.equal(raw.found,true);
  const out=pharmacologyVoiceReference(raw);
  assert.equal(out.proposalAllowed,true);
  assert.ok(Array.isArray(out.presentaciones));
  assert.match(out.message,/nunca frenes/);
 }
 const anest=pharmacologyVoiceReference(consultVademecumData({anestesico:"lidocaina",peso_kg:70},data));
 assert.ok("calculoAnestesia" in anest);
 assert.equal(SOURCE_REVIEW_STATUS.catalogo_isp,"identification_only");
 assert.equal(pharmacologyVoiceReference({found:false,message:"sin datos"}).proposalAllowed,false);
});
const prescription=(names,free="")=>({medicamentos:JSON.stringify(names.map(nombre=>({nombre,dosis:"Pauta ficticia",via:"oral",cantidad:""}))),prescripcion:free});
test("cribado detecta alertas y cobertura incompleta sin certificar seguridad",()=>{
 const content=prescription(["Amoxicilina","Amoxicilina","Producto desconocido"],"Texto ficticio");
 const before=JSON.stringify(content);
 const result=reviewPrescription(content,{ageYears:40,legacyAllergies:"Alergia a penicilina"});
 assert.equal(result.canCertifySafety,false);
 assert.equal(result.requiresProfessionalReview,true);
 assert.ok(result.issues.some(i=>i.row===1&&i.kind==="major"));
 assert.ok(result.issues.some(i=>i.row===2&&/repetido/.test(i.message)));
 assert.ok(result.issues.some(i=>i.row===3&&i.kind==="coverage"));
 assert.ok(result.issues.some(i=>/prescripción libre/.test(i.message)));
 assert.equal(JSON.stringify(content),before);
});
test("reutiliza reglas de interacción para pares de receta, sin cambiar el tratamiento",()=>{
 const result=reviewPrescription(prescription(["Warfarina","Metronidazol"]),{ageYears:50,legacyAllergies:"Niega"});
 assert.ok(result.issues.some(i=>i.kind==="major"&&/Posible interacción con medicamento/.test(i.message)));
 assert.equal(result.canCertifySafety,false);
});
test("sin edad ni antecedentes se informa cobertura y no se considera un chequeo completo",()=>{
 const result=reviewPrescription(prescription(["Paracetamol"]),{});
 assert.ok(result.issues.some(i=>/Edad no disponible/.test(i.message)));
 assert.ok(result.issues.some(i=>i.kind==="coverage"));
 assert.equal(result.canCertifySafety,false);
});
test("cribado autenticado, limitado a la ficha del espacio y sin escritura clínica",()=>{
 const route=readFileSync(new URL("../app/api/documentos/revision-farmacologica/route.ts",import.meta.url),"utf8");
 const panel=readFileSync(new URL("../components/documentation-panel.tsx",import.meta.url),"utf8");
 const voice=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
 assert.match(route,/isStaffRole\(spaceRoleOf\(user\)\)/);
 assert.match(route,/eq\(patients.ownerId,user.userId\)/);
 assert.match(route,/loadAnamnesis\(user.userId,patientId,true\)/);
 assert.doesNotMatch(route,/\.insert\(|\.update\(|\.delete\(/);
 assert.match(panel,/<PharmacologyReviewCard/);
 assert.match(voice,/pharmacologyVoiceReference\(await consultVademecum/);
});
