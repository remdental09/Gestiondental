import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {parseIssuanceConfirmation,issuanceReview,checkIssuanceConfirmation,issuanceReviewFingerprint} from "../lib/pharmacology-issuance.ts";
const confirmation={fingerprint:"a".repeat(64),confirmed:true,majorAcknowledged:false,rationale:""};
test("no acepta emisión sin confirmación y huella exacta",()=>{
 assert.equal(parseIssuanceConfirmation({}),null);
 assert.equal(parseIssuanceConfirmation({...confirmation,confirmed:false}),null);
 assert.equal(parseIssuanceConfirmation({...confirmation,fingerprint:"x"}),null);
 assert.deepEqual(parseIssuanceConfirmation(confirmation),confirmation);
});
test("receta magistral o texto libre requiere revisión clínica documentada",()=>{
 const r=issuanceReview({prescripcion:"Fórmula ficticia"},{});
 assert.equal(r.canCertifySafety,false);
 assert.ok(r.issues.some(i=>i.kind==="coverage"));
 assert.ok(checkIssuanceConfirmation(confirmation,r,confirmation.fingerprint));
 assert.equal(checkIssuanceConfirmation({...confirmation,rationale:"Revisión manual documentada en prueba."},r,confirmation.fingerprint),null);
});
test("alerta mayor exige reconocimiento separado y fundamento",()=>{
 const r=issuanceReview({medicamentos:JSON.stringify([{nombre:"Amoxicilina",dosis:"Pauta ficticia",via:"oral",cantidad:""}])},{ageYears:40,legacyAllergies:"Alergia a penicilina"});
 assert.ok(r.issues.some(i=>i.kind==="major"));
 assert.ok(checkIssuanceConfirmation({...confirmation,rationale:"Prueba de revisión"},r,confirmation.fingerprint));
 assert.ok(checkIssuanceConfirmation({...confirmation,majorAcknowledged:true},r,confirmation.fingerprint));
 assert.equal(checkIssuanceConfirmation({...confirmation,majorAcknowledged:true,rationale:"Fundamento ficticio de prueba"},r,confirmation.fingerprint),null);
 assert.ok(checkIssuanceConfirmation({...confirmation,majorAcknowledged:true,rationale:"Fundamento ficticio de prueba"},r,"b".repeat(64)));
});
test("cambios en folio, paciente, contenido o antecedentes invalidan la huella",async()=>{
 const v={id:1,patientId:2,content:"a",history:"b"};
 const hash=await issuanceReviewFingerprint(v);
 for(const patch of [{id:2},{patientId:3},{content:"b"},{history:"c"}])assert.notEqual(await issuanceReviewFingerprint({...v,...patch}),hash);
});
test("emisión y constancia comparten escritura condicionada; PDF solo para documento emitido",()=>{
 const route=readFileSync(new URL("../app/api/documentos/emitir/route.ts",import.meta.url),"utf8");
 const helper=readFileSync(new URL("../app/pharmacology-issuance-review.ts",import.meta.url),"utf8");
 const ui=readFileSync(new URL("../components/prescription-issuance-card.tsx",import.meta.url),"utf8");
 const panel=readFileSync(new URL("../components/documentation-panel.tsx",import.meta.url),"utf8");
 const pdf=readFileSync(new URL("../app/document-pdf.ts",import.meta.url),"utf8");
 assert.match(route,/parseIssuanceConfirmation\(body\?\.pharmacologyConfirmation\)/);
 assert.match(route,/doc.createdBy !== actor/);assert.match(route,/checkIssuanceConfirmation/);
 assert.match(route,/set\(\{ status: "emitido", issuedAt, verifyToken, contentHash, pharmacologyReview \}\)/);
 assert.match(route,/eq\(patientDocuments.content, doc.content\)/);
 assert.match(route,/pharmacology.patientGuard, pharmacology.anamnesisGuard/);
 assert.match(helper,/loadAnamnesis\(doc.ownerId,doc.patientId,true\)/);
 assert.match(ui,/data-live-human-only/);assert.match(ui,/nativeEvent.isTrusted/);
 assert.match(panel,/La receta requiere revisión farmacológica y emisión personal/);
 assert.match(panel,/RECETA NO VIGENTE · NO DISPENSAR/);
 assert.match(pdf,/doc.status !== "emitido"/);
});
