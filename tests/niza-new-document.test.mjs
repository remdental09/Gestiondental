import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { explicitNewDocumentKind,newDocumentArgs,newDocumentConflict,LIVE_DOCUMENT_KINDS } from "../lib/live-document.ts";
import { runDirectDocument,directDocumentTarget,resetDirectDocument } from "../lib/live-document-direct.ts";
import { inEngine } from "../lib/niza-engines.ts";
const patient={id:17,name:"Paciente ficticio",email:""};
const noNetwork=async()=>{throw Error("No debe consultar, guardar ni enviar al abrir");};
test("las órdenes de documento nuevo reconocen el tipo exacto, no consultas ni pedidos ambiguos",()=>{
 for(const [phrase,kind] of [["Niza, necesito una nueva receta","receta"],["Hazme una receta","receta"],["Nueva receta magistral","receta_magistral"],["Nuevo certificado médico","certificado"],["Necesito una nueva orden de exámenes","orden"],["Abre otro consentimiento informado","consentimiento"]])assert.equal(explicitNewDocumentKind(phrase),kind,phrase);
 for(const phrase of ["Muéstrame recetas anteriores","No quiero una nueva receta","¿Necesito una receta?","Abre la receta anterior","Abre receta","Necesito receta para Ana","Envía el nuevo certificado","Nuevo documento"])assert.equal(explicitNewDocumentKind(phrase),undefined,phrase);
 for(const engine of ["directo","clinico","gestion"])assert.equal(inEngine("fill_clinical_document",engine),true);
});
test("recuperar consulta equivocada quita folio y todas las acciones de escritura",()=>{
 assert.deepEqual(newDocumentArgs({list:true,documentId:12,save:true,email:true,patientId:17},"certificado",17),{kind:"certificado",newDraft:true,patientId:17});
 assert.equal(newDocumentConflict({newDraft:true,documentId:3}),true);
 assert.equal(newDocumentConflict({newDraft:true,save:true}),true);
 assert.equal(newDocumentConflict({newDraft:true,list:true}),true);
});
test("los cinco tipos se abren sin consultar ni persistir, y esperan dictado",async()=>{
 for(const kind of LIVE_DOCUMENT_KINDS){
  resetDirectDocument();
  const result=await runDirectDocument({kind,newDraft:true},patient,{request:noNetwork});
  assert.equal(result.opened,true,kind);
  assert.equal(result.kind,kind);
  assert.equal(result.ready,false,kind);
  assert.equal(result.canSaveDraft,false,kind);
  assert.equal(result.saved,undefined,kind);
  assert.equal(typeof result.nextQuestion,"string");
 }
 resetDirectDocument();
});
test("discrepancias de paciente y borradores no guardados bloquean en lugar de reemplazar",async()=>{
 resetDirectDocument();
 assert.deepEqual(directDocumentTarget({kind:"receta",newDraft:true,patientId:18},17,undefined),{mode:"direct",patientId:18});
 assert.equal(directDocumentTarget({kind:"receta",newDraft:true},undefined,undefined).mode,"blocked");
 await runDirectDocument({kind:"certificado",motivo:"Atención ficticia"},patient,{request:noNetwork});
 const result=await runDirectDocument({kind:"certificado",newDraft:true},patient,{request:noNetwork});
 assert.equal(result.blocked,true);
 const previous=await runDirectDocument({kind:"certificado"},patient,{request:noNetwork});
 assert.match(previous.summary,/Atención ficticia/);
 assert.equal(directDocumentTarget({kind:"certificado",newDraft:true},17,undefined,undefined,true).mode,"blocked");
 resetDirectDocument();
});
test("en pantalla abre el formulario; manos libres conserva el borrador directo",()=>{
 resetDirectDocument();
 assert.deepEqual(directDocumentTarget({kind:"orden",newDraft:true},17,undefined,undefined,true),{mode:"screen",patientId:17});
 assert.deepEqual(directDocumentTarget({kind:"orden",newDraft:true},17,undefined),{mode:"direct",patientId:17});
 const page=readFileSync(new URL("../components/documentation-panel.tsx",import.meta.url),"utf8");
 assert.match(page,/args.newDraft===true && \(savingRef.current/);
 assert.match(page,/setComposing\(true\)/);
});
