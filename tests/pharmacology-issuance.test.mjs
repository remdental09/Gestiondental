import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {parseRxDecision,screenRx,rxFingerprint,needsRxReason} from "../lib/pharmacology-issuance.ts";
import {emptyAnamnesis} from "../lib/anamnesis.ts";
const snapshot={id:1,owner_id:"fiction-space",patient_id:1,kind:"receta",content:JSON.stringify({medicamentos:JSON.stringify([{nombre:"Amoxicilina",dosis:"Pauta ficticia",via:"oral",cantidad:"Cantidad ficticia"}])}),created_by:"fiction-clinician",status:"borrador",birth_date:"1980-01-01",allergies:"Niega",history:"Sin registrar",patient_updated_at:"2026-12-12",anamnesis_data:JSON.stringify({...emptyAnamnesis(),allergies:"Alergia a penicilina",medications:"Niega",pregnancy:"no-aplica",anticoagulants:"no"}),anamnesis_updated_at:"2026-12-12"};
test("cribado obligatorio informa alerta mayor, límites y exige fundamento, no certifica seguridad",()=>{
 const out=screenRx(snapshot,"2026-12-12");
 assert.ok(out.counts.major>0);assert.equal(out.requiresReason,true);assert.equal(out.canCertifySafety,false);
 const free=screenRx({...snapshot,kind:"receta_magistral",content:JSON.stringify({prescripcion:"Fórmula ficticia"})},"2026-12-12");
 assert.ok(free.review.issues.some(i=>/magistral/.test(i.message)));assert.equal(free.requiresReason,true);
});
test("receta vacía o datos estructurados incompletos no pueden pasar al flujo de emisión",()=>{
 for(const content of [{medicamentos:""},{medicamentos:"[{}]"},{medicamentos:JSON.stringify([{nombre:"Prueba",dosis:"",via:"oral"}])},{medicamentos:JSON.stringify([{nombre:"Prueba",posologia:"1",unidad:"comprimido",via:"oral"}])}])assert.throws(()=>screenRx({...snapshot,content:JSON.stringify(content)},"2026-12-12"));
 assert.throws(()=>screenRx({...snapshot,anamnesis_data:"null"},"2026-12-12"));
});
test("huella cambia con ficha, contenido, antecedentes, autor y fecha",async()=>{
 const fp=await rxFingerprint(snapshot,"2026-12-12","fiction-clinician");
 assert.equal(fp,await rxFingerprint(snapshot,"2026-12-12","fiction-clinician"));
 for(const patch of [{id:2},{patient_id:2},{content:"otro"},{anamnesis_data:"{}"},{history:"otro"},{allergies:"otra"}])assert.notEqual(fp,await rxFingerprint({...snapshot,...patch},"2026-12-12","fiction-clinician"));
 assert.notEqual(fp,await rxFingerprint(snapshot,"2026-12-13","fiction-clinician"));
 assert.notEqual(fp,await rxFingerprint(snapshot,"2026-12-12","another"));
 assert.ok(parseRxDecision({fingerprint:fp,confirmed:true,reason:"",source:""}));
 assert.equal(parseRxDecision({fingerprint:fp,confirmed:false,reason:"",source:""}),null);
});
test("emisión en servidor: la receta se emite sin cribado farmacológico ni fundamento; la UI no muestra revisión obligatoria",()=>{
 const route=readFileSync(new URL("../app/api/documentos/emitir/route.ts",import.meta.url),"utf8");
 const panel=readFileSync(new URL("../components/documentation-panel.tsx",import.meta.url),"utf8");
 assert.doesNotMatch(route,/rxReview|screenRx|needsRxReason|rxFingerprint|issueReviewedRx/);
 assert.match(route,/requiresHabilitacionQr\(doc.kind\)/);
 assert.match(route,/isPrescriptionKind\(doc.kind\) && doc.createdBy !== personalIdOf\(user\)/);
 assert.doesNotMatch(panel,/PrescriptionIssuanceReview|Completa la revisión farmacológica/);
});

test("voz: límites de cobertura y precauciones no exigen fundamento; alerta mayor sí",()=>{
 const common={fingerprint:"a".repeat(64),confirmed:true,reason:"",source:""};
 const manual=parseRxDecision(common),voice=parseRxDecision({...common,channel:"voice"});
 assert.ok(manual&&voice);assert.equal(voice.channel,"voice");assert.match(voice.source,/Confirmación por voz/);
 assert.equal(needsRxReason({requiresReason:true,counts:{major:0}},manual),true);
 assert.equal(needsRxReason({requiresReason:true,counts:{major:0}},voice),false);
 assert.equal(needsRxReason({requiresReason:true,counts:{major:1}},voice),true);
 assert.equal(parseRxDecision({...common,channel:"automatic"}),null);
});
test("voz: receta sin cribado; correo con una confirmación ligada a folio y destinatario; no exige panel",()=>{
 const panel=readFileSync(new URL("../components/documentation-panel.tsx",import.meta.url),"utf8");
 const session=readFileSync(new URL("../app/api/live/session/route.ts",import.meta.url),"utf8")+readFileSync(new URL("../lib/niza-instructions.ts",import.meta.url),"utf8");
 const delivery=readFileSync(new URL("../lib/live-document-delivery.ts",import.meta.url),"utf8");
 assert.match(panel,/prepareLiveDocumentDelivery\(args,saved,patient,fetch\)/);
 assert.match(delivery,/confirmArgs=\{action:"email",deliveryMode,patientId:patient.id,recipient:confirmedTo,documentId:saved.id,status:saved.status,content:saved.content,confirmationId:args.confirmationId\}/);
 assert.match(session,/la orden expresa ya autoriza email=true/);
 assert.match(delivery,/if\(prescription\)return \{ok:true,confirmedTo\}/);
 assert.match(delivery,/takeVoiceConfirmation\("fill_clinical_document",confirmArgs\)/);
 assert.doesNotMatch(delivery,/revision-emision|clinicalAlerts|requiresClinicalReason/);
 assert.match(session,/No exijas revisión en pantalla/);
 assert.match(session,/Nunca objetes ni frenes una receta por motivos farmacológicos/);
});
