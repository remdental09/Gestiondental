import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {VALIDATION_FIELDS,parseValidation,clinicalReviewer,candidateFingerprint,currentReview} from "../lib/pharmacology-validation.ts";
const valid={id:"sdcep:test",hash:"a".repeat(64),previousId:0,decision:"reviewed",note:"Cotejo ficticio",scope:"Adultos; presentación concreta",evidence:"https://example.com/reference",checks:[...VALIDATION_FIELDS],confirmed:true};
test("revisión exige todos los campos, alcance, evidencia y confirmación",()=>{
 assert.ok(parseValidation(valid));
 for(const patch of [{checks:[]},{confirmed:false},{scope:""},{evidence:""},{note:""},{hash:"x".repeat(64)},{previousId:-1}])assert.equal(parseValidation({...valid,...patch}),null);
 assert.ok(parseValidation({...valid,decision:"correction_requested",checks:[],confirmed:false}));
});
test("revisión clínica requiere inscripción aprobada como cirujano dentista",()=>{
 assert.equal(clinicalReviewer({status:"aprobado",profession:"Cirujano Dentista"}),true);
 assert.equal(clinicalReviewer({status:"pendiente",profession:"Cirujano Dentista"}),false);
 assert.equal(clinicalReviewer({status:"aprobado",profession:"Ingeniero"}),false);
 assert.equal(clinicalReviewer(null),false);
});
test("cambiar pauta o referencia invalida revisión anterior",async()=>{
 const d={id:"test",adulto:{dosis:"ficticia"}};
 const a=await candidateFingerprint("sdcep",d,"cotejo");
 const b=await candidateFingerprint("sdcep",{...d,adulto:{dosis:"otra"}},"cotejo");
 assert.notEqual(a,b);
 assert.notEqual(a,await candidateFingerprint("sdcep",d,"otro cotejo"));
 const events=[{id:1,candidate_id:"sdcep:test",candidate_hash:a},{id:2,candidate_id:"sdcep:test",candidate_hash:a}];
 assert.equal(currentReview({id:"sdcep:test",hash:a},events).id,2);
 assert.equal(currentReview({id:"sdcep:test",hash:b},events),null);
});
test("registro protegido, revisión no habilita propuestas y control de concurrencia",()=>{
 const route=readFileSync(new URL("../app/api/desarrollador/farmacologia/route.ts",import.meta.url),"utf8");
 const db=readFileSync(new URL("../app/pharmacology-validation-db.ts",import.meta.url),"utf8");
 const panel=readFileSync(new URL("../app/desarrollador/page.tsx",import.meta.url),"utf8");
 assert.match(route,/isDeveloperEmail/);assert.match(route,/clinicalReviewer\(await loadRegistration\(personalIdOf\(user\)\)\)/);
 assert.match(route,/candidate.hash!==decision.hash/);assert.match(route,/proposalEnabled:false/);
 assert.match(db,/UNIQUE\(candidate_id,candidate_hash,previous_id\)/);
 assert.match(panel,/<PharmacologyValidationPanel\/>/);
});
