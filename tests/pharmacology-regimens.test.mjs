import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {REGIMEN_FIELDS,REGIMEN_SCHEMA_VERSION,parseRegimen,parseRegimenRegistration,validRegimen,matchReviewedReference} from "../lib/pharmacology-regimens.ts";
const regimen=Object.fromEntries(REGIMEN_FIELDS.map(k=>[k,k==="evidence"?"https://example.com/reference":k+" ficticio"]));
const candidate={id:"sdcep:test",hash:"a".repeat(64),drug:{principio:"Fármaco ficticio"}};
const review={id:8,decision:"reviewed",candidate_hash:candidate.hash,candidate_id:candidate.id};
const row={candidate_id:candidate.id,candidate_hash:candidate.hash,review_id:8,schema_version:REGIMEN_SCHEMA_VERSION,regimen_json:JSON.stringify(regimen)};
test("solo se registra pauta completa con confirmación, fuente HTTPS y versión exacta",()=>{
 assert.deepEqual(parseRegimen(regimen),regimen);
 for(const r of [{...regimen,dose:""},{...regimen,evidence:"http://example.com"},{...regimen,extra:"otro"}])assert.equal(parseRegimen(r),null);
 const request={candidateId:candidate.id,candidateHash:candidate.hash,reviewId:8,regimen,confirmed:true};
 assert.ok(parseRegimenRegistration(request));assert.equal(parseRegimenRegistration({...request,confirmed:false}),null);
});
test("revisión sustituida o corrección invalida pauta",()=>{
 assert.deepEqual(validRegimen(candidate,review,row),regimen);
 assert.equal(validRegimen(candidate,{...review,id:9},row),null);
 assert.equal(validRegimen(candidate,{...review,decision:"correction_requested"},row),null);
 assert.equal(validRegimen({...candidate,hash:"b".repeat(64)},review,row),null);
 assert.equal(validRegimen(candidate,review,{...row,schema_version:"old"}),null);
});
test("coincidencia exige indicación y presentación exactas",()=>{
 const q={drug:"farmaco ficticio",indication:regimen.indication,presentation:regimen.presentation};
 assert.equal(matchReviewedReference(q,candidate,regimen),true);
 assert.equal(matchReviewedReference({...q,indication:"otra"},candidate,regimen),false);
 assert.equal(matchReviewedReference({...q,presentation:""},candidate,regimen),false);
});
test("barrera de voz: referencia revisada no devuelve posología ni autoriza propuesta",()=>{
 const route=readFileSync(new URL("../app/api/documentos/referencia-farmacologica/route.ts",import.meta.url),"utf8");
 const db=readFileSync(new URL("../app/pharmacology-regimen-db.ts",import.meta.url),"utf8");
 const ui=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
 const lookup=readFileSync(new URL("../app/pharmacology-reference.ts",import.meta.url),"utf8");
 assert.match(route,/findReviewedReferences/);assert.match(lookup,/matchReviewedReference/);assert.match(lookup,/validRegimen/);assert.match(route,/proposalAllowed:false/);
 assert.doesNotMatch(route,/proposalAllowed:true|dose:r\.dose|regimen:r/);
 assert.match(db,/review_id INTEGER NOT NULL UNIQUE/);assert.match(db,/e.reviewer_email=\?/);
 assert.match(ui,/item.name === "consult_reviewed_regimen"/);
});
