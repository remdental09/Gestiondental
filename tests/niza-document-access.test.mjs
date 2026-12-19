import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CLINICAL_DOCUMENT_KINDS } from "../lib/clinical-documents.ts";
import { LIVE_DOCUMENT_KINDS } from "../lib/live-document.ts";
import { listClinicalDocumentsTool, runListClinicalDocuments } from "../lib/live-document-catalog.ts";
import { directDocumentTarget, runDirectDocument, resetDirectDocument } from "../lib/live-document-direct.ts";
import { inEngine } from "../lib/niza-engines.ts";

const patient = {id: 22, name: "Paciente ficticio", email: ""};
const noNetwork = async () => { throw Error("No debe escribir ni consultar"); };

test("el catálogo y la herramienta compartida cubren todos los tipos y motores", () => {
  assert.deepEqual(LIVE_DOCUMENT_KINDS, CLINICAL_DOCUMENT_KINDS);
  assert.deepEqual(listClinicalDocumentsTool.parameters.properties.kind.enum, CLINICAL_DOCUMENT_KINDS);
  for (const engine of ["directo","clinico","gestion"]) {
    for (const name of ["list_clinical_documents","manage_clinical_document","fill_clinical_document"])
      assert.equal(inEngine(name,engine),true);
  }
  const read = p => readFileSync(new URL("../"+p,import.meta.url),"utf8");
  assert.match(read("lib/live-clinical.ts"), /\[listClinicalDocumentsTool\]/);
  assert.match(read("app/api/niza/chat/route.ts"), /clinicalFunctions\(/);
  assert.match(read("app/api/documentos/route.ts"), /eq\(patientDocuments.ownerId, user.userId\)/);
});

test("consulta todos los tipos, filtra y continúa sin navegar ni escribir", async () => {
  const calls=[];
  const request=async (url,init) => {
    const parsed=new URL(url,"https://example.invalid");
    calls.push({parsed,init});
    return Response.json({documents:[{kind:"certificado",documentId:42}],nextOffset:50});
  };
  const all=await runListClinicalDocuments({patientId:22},request);
  assert.equal(all.nextOffset,50);
  assert.equal(calls[0].parsed.searchParams.has("kind"),false);
  assert.equal(calls[0].init.method,undefined);
  for (const kind of CLINICAL_DOCUMENT_KINDS) {
    await runListClinicalDocuments({patientId:22,kind,offset:50},request);
    const {parsed}=calls.at(-1);
    assert.equal(parsed.searchParams.get("kind"),kind);
    assert.equal(parsed.searchParams.get("desde"),"50");
    assert.equal(parsed.searchParams.get("patientId"),"22");
  }
  for (const args of [{patientId:0},{patientId:22,kind:"otro"},{patientId:22,offset:-1}])
    assert.equal((await runListClinicalDocuments(args,noNetwork)).ok,false);
  const denied=await runListClinicalDocuments({patientId:22},async()=>Response.json({error:"Paciente no encontrado."},{status:404}));
  assert.equal(denied.ok,false);
});

test("cada tipo abre desde otra ficha identificada y conserva borradores al cambiar de tipo",async()=>{
  resetDirectDocument();
  const conversation={},deps={request:noNetwork,conversation};
  const fields={
    receta:{medications:[{dictado:"Medicamento ficticio 1 comprimido cada 8 horas por 3 días vía oral"}]},
    receta_magistral:{prescripcion:"Fórmula ficticia",skip:["instrucciones"]},
    orden:{examenes:"Examen ficticio",skip:["diagnostico","observaciones"]},
    certificado:{motivo:"Motivo ficticio",skip:["observaciones","vigencia"]},
    consentimiento:{procedimiento:"Procedimiento ficticio",skip:["descripcion","riesgos","alternativas","declaracion"]},
  };
  for (const kind of CLINICAL_DOCUMENT_KINDS) {
    assert.deepEqual(directDocumentTarget({kind,newDraft:true,patientId:22},9,undefined,conversation),{mode:"direct",patientId:22});
    const result=await runDirectDocument({kind,newDraft:true,...fields[kind]},patient,deps);
    assert.equal(result.kind,kind);
    assert.equal(result.ready,true,JSON.stringify(result));
  }
  const restored=await runDirectDocument({kind:"certificado",patientId:22},patient,deps);
  assert.match(restored.summary,/Motivo ficticio/);
  assert.equal(restored.ready,true);
  const other=await runDirectDocument({kind:"certificado",patientId:22},patient,{request:noNetwork,conversation:{}});
  assert.doesNotMatch(other.summary,/Motivo ficticio/);
  resetDirectDocument();
});

test("la gestión de cualquier tipo usa el folio exacto y una sola confirmación",async()=>{
  const {runRecordManagement}=await import("../lib/live-record-management.ts");
  for (const kind of CLINICAL_DOCUMENT_KINDS) {
    let doc={id:77,patientId:22,kind,status:"borrador",content:"{}"};
    const calls=[];
    const request=async (url,init={})=>{
      calls.push({url,method:init.method??"GET"});
      if ((init.method??"GET")==="GET") return Response.json({documents:doc?[doc]:[]});
      if (url==="/api/documentos/borrar") {doc=null;return Response.json({ok:true});}
      throw Error("Ruta inesperada");
    };
    const deps={request,conversation:{},current:()=>true,today:"2026-12-19"};
    const args={patientId:22,documentId:77,operation:"delete"};
    const first=await runRecordManagement("manage_clinical_document",args,deps);
    assert.equal(first.needsVoiceConfirmation,true);
    const confirmed=await runRecordManagement("manage_clinical_document",{...args,confirmationId:first.confirmationId},deps);
    assert.equal(confirmed.verified,true,JSON.stringify(confirmed));
    assert.equal(calls.filter(c=>c.method==="POST").length,1);
    assert.ok(calls.filter(c=>c.method==="GET").every(c=>c.url.includes("id=77")));
  }
});
