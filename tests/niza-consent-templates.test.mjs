import test from "node:test";
import assert from "node:assert/strict";
import { CONSENT_TEMPLATES, consentTemplateById, consentTemplateContent } from "../lib/consent-templates.ts";
import { listConsentTemplates, liveDocumentFunctions, applyLiveDocument, liveDocumentReady } from "../lib/live-document.ts";
import { runDirectDocument, resetDirectDocument, blankDocumentContent } from "../lib/live-document-direct.ts";
import { inEngine } from "../lib/niza-engines.ts";
import { readFileSync } from "node:fs";

const id = "cirugia-exodoncia";
const template = consentTemplateById(id);
const patient = { id: 17, name: "Paciente ficticio", email: "" };
const noNetwork = async () => { throw new Error("No debe acceder a la red al aplicar una plantilla"); };

test("catálogo manual y Niza comparten IDs, búsqueda y todos los motores", () => {
  assert.equal(listConsentTemplates().templates.length, CONSENT_TEMPLATES.length);
  assert.equal(listConsentTemplates("exodoncia").templates[0].id, id);
  assert.ok(listConsentTemplates("cirugía oral").templates.length > 1);
  assert.deepEqual(listConsentTemplates("inexistente").templates, []);
  for (const engine of ["directo", "clinico", "gestion"]) assert.equal(inEngine("list_consent_templates", engine), true);
  assert.ok(liveDocumentFunctions.some(t => t.name === "list_consent_templates"));
  assert.ok(liveDocumentFunctions.find(t => t.name === "fill_clinical_document").parameters.properties.templateId);
});

test("la plantilla completa el borrador compartido sin sobrescribir lo dictado", () => {
  const previous = { ...blankDocumentContent(), procedimiento: "Exodoncia pieza ficticia", descripcion: "Detalle personalizado" };
  const change = applyLiveDocument("consentimiento", previous, { templateId: id }, []);
  assert.equal(change.content.procedimiento, previous.procedimiento);
  assert.equal(change.content.descripcion, previous.descripcion);
  for (const field of ["riesgos", "alternativas", "declaracion"]) assert.equal(change.content[field], consentTemplateContent(template)[field]);
  assert.equal(liveDocumentReady("consentimiento", change.content, change.skipped), true);
  assert.deepEqual(change.problems, []);
});

test("chat y voz: catálogo y aplicación directa sin acceso a red, sin guardar ni enviar", async () => {
  resetDirectDocument();
  const conversation = {};
  const deps = { request: noNetwork, conversation };
  const initial = await runDirectDocument({ kind: "consentimiento", procedimiento: "Exodoncia" }, patient, deps);
  const applied = await runDirectDocument({ kind: "consentimiento", templateId: id }, patient, deps);
  assert.equal(applied.ready, true);
  assert.ok(applied.revision > initial.revision);
  assert.equal(applied.saved, undefined);
  const recheck = await runDirectDocument({ kind: "consentimiento" }, patient, deps);
  assert.equal(recheck.summary, applied.summary);
  for (const args of [{templateId:"inexistente"}, {templateId:id,save:true}, {templateId:id,email:true}, {templateId:id,documentId:3}]) {
    const result = await runDirectDocument({kind:"consentimiento", ...args}, patient, deps);
    assert.equal(result.done, false);
  }
  assert.equal((await runDirectDocument({ kind: "consentimiento" }, patient, deps)).summary, applied.summary);
  resetDirectDocument();
});

test("el catálogo está anunciado en los dos canales por clinicalFunctions y ejecutado en el puente común", () => {
  const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
  assert.match(read("lib/live-clinical.ts"), /liveDocumentFunctions/);
  assert.match(read("app/api/niza/chat/route.ts"), /clinicalFunctions\(/);
  assert.match(read("components/gpt-live-panel.tsx"), /item.name==="list_consent_templates"\) output=JSON.stringify\(listConsentTemplates\(callArgs.query\)\)/);
  assert.match(read("components/documentation-panel.tsx"), /applyLiveDocument\(docKind, base, args, voice.skipped\)/);
});

test("una plantilla no descarta otro documento en curso ni se aplica a una receta", async () => {
  resetDirectDocument();
  const deps = {request:noNetwork, conversation:{}};
  await runDirectDocument({kind:"certificado",motivo:"Prueba"}, patient, deps);
  const result = await runDirectDocument({kind:"consentimiento",templateId:id}, patient,deps);
  assert.equal(result.ready,true);
  const previous = await runDirectDocument({kind:"certificado"}, patient,deps);
  assert.match(previous.summary,/Prueba/);
  const wrongKind = await runDirectDocument({kind:"receta",templateId:id},patient,deps);
  assert.equal(wrongKind.done,false);
  resetDirectDocument();
});
