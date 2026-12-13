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
test("emisión en servidor exige revisión y registro atómico; UI humana y respaldo privado",()=>{
 const route=readFileSync(new URL("../app/api/documentos/emitir/route.ts",import.meta.url),"utf8");
 const db=readFileSync(new URL("../app/pharmacology-issuance-db.ts",import.meta.url),"utf8");
 const ui=readFileSync(new URL("../components/prescription-issuance-review.tsx",import.meta.url),"utf8");
 const backup=readFileSync(new URL("../lib/drive-backup-tables.ts",import.meta.url),"utf8");
 assert.match(route,/prescription && \(!decision \|\| doc.createdBy !== actor\)/);
 assert.match(route,/rxFingerprint\(s,date,actor\) !== decision.fingerprint/);
 assert.match(route,/needsRxReason\(result,decision\) && !decision.reason/);
 assert.match(route,/issueReviewedRx\(s,actor,decision/);
 assert.match(db,/db.batch\(\[update,receipt\]\)/);assert.match(db,/AND content=\?/);assert.match(db,/a.data IS \?/);assert.match(db,/document_id INTEGER NOT NULL UNIQUE/);
 assert.match(ui,/data-live-human-only/);assert.match(ui,/nativeEvent.isTrusted/);
 assert.match(backup,/table: "prescription_review_receipts"/);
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
test("voz: conserva cribado, confirmación ligada a huella, folio y destinatario y no exige panel",()=>{
 const panel=readFileSync(new URL("../components/documentation-panel.tsx",import.meta.url),"utf8");
 const session=readFileSync(new URL("../app/api/live/session/route.ts",import.meta.url),"utf8")+readFileSync(new URL("../lib/niza-instructions.ts",import.meta.url),"utf8");
 const delivery=readFileSync(new URL("../lib/live-document-delivery.ts",import.meta.url),"utf8");
 assert.match(panel,/prepareLiveDocumentDelivery\(args,saved,patient\)/);
 assert.match(delivery,/confirmArgs=\{\.\.\.args,deliveryMode,patientId:patient.id,recipient:confirmedTo,documentId:saved.id,status:saved.status,content:saved.content,fingerprint\}/);
 assert.match(delivery,/takeVoiceConfirmation\("fill_clinical_document",confirmArgs\)/);
 assert.match(delivery,/channel:"voice"/);
 assert.match(delivery,/clinicalAlerts=data.review.issues.filter\(i=>i.kind==="major"\)/);
 assert.match(session,/No exijas revisión en pantalla/);
 assert.doesNotMatch(session,/receta común o magistral nueva requiere revisión farmacológica personal en pantalla/);
});
