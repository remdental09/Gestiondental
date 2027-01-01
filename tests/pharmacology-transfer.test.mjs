import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {exactMedication,blankPrescription,parseTransferRequest,transferFingerprint} from "../lib/pharmacology-transfer.ts";
const regimen={indication:"Escenario ficticio",presentation:"Comprimidos de prueba",route:"oral",dose:"1 comprimido",interval:"cada 8 horas",duration:"3 días",quantity:"9 comprimidos",maximum:"Revisión ficticia",exclusions:"Revisión ficticia",evidence:"https://example.com/test"};
test("traslado exacto de campos ficticios sin inferir alternativas o convertir unidades",()=>{
 const med=exactMedication("Fármaco ficticio",regimen);
 assert.ok(med);assert.equal(med.nombre,"Fármaco ficticio · Comprimidos de prueba");assert.equal(med.posologia,"1");assert.equal(med.cada,"8");assert.equal(med.duracion,"3");assert.equal(med.cantidad,"9 comprimidos");
 for(const patch of [{dose:"1 a 2 comprimidos"},{interval:"según dolor"},{duration:"3–5 días"},{quantity:"10 comprimidos"},{dose:"5 ml"},{presentation:"x".repeat(161)},{route:"oral\nextra"}])assert.equal(exactMedication("Fármaco ficticio",{...regimen,...patch}),null);
});
test("no se reemplaza receta con datos previos ni filas incompletas",()=>{
 assert.equal(blankPrescription({medicamentos:""}),true);
 for(const content of [{medicamentos:"[{}]"},{medicamentos:"mal formado"},{prescripcion:"texto previo"},{instrucciones:"texto previo"}])assert.equal(blankPrescription(content),false);
 const req={patientId:1,drug:"Prueba",indication:"Ficticia",presentation:"Ficticia",content:{medicamentos:""},mode:"preview"};
 assert.ok(parseTransferRequest(req));assert.equal(parseTransferRequest({...req,mode:"confirm",confirmed:false}),null);
 assert.ok(parseTransferRequest({...req,mode:"confirm",confirmed:true,fingerprint:"a".repeat(64)}));
});
test("huella cambia si cambia paciente, revisión o contenido",async()=>{
 const p={patientId:1,reviewId:2,content:"a"};
 const a=await transferFingerprint(p);
 assert.equal(a,await transferFingerprint(p));
 for(const change of [{patientId:2},{reviewId:3},{content:"b"}])assert.notEqual(a,await transferFingerprint({...p,...change}));
});
test("servidor vuelve a leer antecedentes, impide alertas y nunca emite ni guarda; Niza puede pulsar sus controles",()=>{
 const route=readFileSync(new URL("../app/api/documentos/traslado-farmacologico/route.ts",import.meta.url),"utf8");
 const ui=readFileSync(new URL("../components/pharmacology-transfer-card.tsx",import.meta.url),"utf8");
 const panel=readFileSync(new URL("../components/documentation-panel.tsx",import.meta.url),"utf8");
 assert.match(route,/eq\(patients.ownerId,user.userId\)/);assert.match(route,/clinicalReviewer\(await loadRegistration/);
 assert.match(route,/assessment.status!=="manual_review_required"/);assert.match(route,/input.fingerprint!==fingerprint/);
 assert.doesNotMatch(route,/\.insert\(|\.update\(|\.delete\(|\/api\/documentos\/emitir/);
 assert.doesNotMatch(ui,/data-live-human-only/);assert.doesNotMatch(ui,/nativeEvent.isTrusted/);
 assert.match(panel,/previous===expected&&blankPrescription\(previous\)/);
});
