import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prepareLivePatientRename, livePatientNames, livePatientFunctions } from "../lib/live-patient-intake.ts";
import { inEngine } from "../lib/niza-engines.ts";
const read = path => readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("corregir nombre de ficha mínima no exige contacto ni crea otra",()=>{
  const result=prepareLivePatientRename({patientId:8,expectedName:"Ana Rojas",name:"Ana Rosas"});
  assert.deepEqual(result.fields,{name:"Ana Rosas"});
  assert.deepEqual(result.rename,{patientId:8,expectedName:"Ana Rojas"});
  assert.deepEqual(result.problems,[]);
  assert.equal(result.differentPerson,undefined);
});
test("corrección completa se distingue de ingreso y rechaza nombre inválido",()=>{
  assert.deepEqual(prepareLivePatientRename({patientId:8,expectedName:"Ana Rojas",name:"Clara Soto"}).fields,{name:"Clara Soto"});
  for(const name of ["","Ana","Ana 123","A".repeat(181)]){
    const result=prepareLivePatientRename({patientId:8,expectedName:"Ana Rojas",name});
    assert.equal(result.problems.length,1);
    assert.deepEqual(result.fields,{});
  }
});
test("herramienta directa disponible en todos los motores",()=>{
  assert.ok(livePatientNames.has("rename_patient"));
  const tool=livePatientFunctions.find(x=>x.name==="rename_patient");
  assert.deepEqual(tool.parameters.required,["patientId","expectedName","name"]);
  for(const engine of ["directo","gestion","clinico"])assert.ok(inEngine("rename_patient",engine));
});
test("la corrección no pasa por el ingreso guiado y exige ficha exacta",()=>{
  const page=read("app/page.tsx");
  const rename=page.slice(page.indexOf("if(spoken.rename)"),page.indexOf("// Género, estado civil o educación que no calzan dos veces:"));
  assert.match(rename,/selectedIdRef\.current!==patientId/);
  assert.match(rename,/target\.name!==expectedName/);
  assert.match(rename,/action:"updatePatient",patientId,name,expectedName/);
  assert.match(rename,/data\.patient\?\.name!==name/);
  assert.doesNotMatch(rename,/savePatientDraft|newPatientGuide/);
  assert.match(read("components/gpt-live-panel.tsx"),/prepareLivePatientRename\(patientArgs\)/);
});
test("API limita la escritura al nombre, protege identidad anterior y relee",()=>{
  const api=read("app/api/clinical/route.ts");
  const rename=api.slice(api.indexOf('if (Object.prototype.hasOwnProperty.call(input, "expectedName"))'),api.indexOf('const hasPhone = Object.prototype.hasOwnProperty.call(input, "phone");',api.indexOf('if (Object.prototype.hasOwnProperty.call(input, "expectedName"))')));
  assert.match(rename,/set\(\{ name: nameInput, updatedAt: now\(\) \}\)/);
  assert.match(rename,/eq\(patients\.ownerId, ownerId\)/);
  assert.match(rename,/eq\(patients\.name, input\.expectedName\)/);
  assert.match(rename,/verified\.name !== nameInput/);
  assert.doesNotMatch(rename,/birthDate|phone|email|\.insert\(/);
});
