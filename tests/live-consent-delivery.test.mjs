import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { consentDeliveryMode, requestConsentSignature } from "../lib/live-consent-delivery.ts";
import { prepareLiveDocumentDelivery } from "../lib/live-document-delivery.ts";
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const to = "patient@example.invalid";
const doc = { id: 52, patientId: 1, kind: "consentimiento", title: "Consentimiento ficticio", status: "borrador", content: "{}", createdAt: "2026-12-12" };
const patient = { id: 1, name: "Paciente ficticio" };
const args = { kind: "consentimiento", documentId: 52, emit: true, email: true };
const preview = async () => Response.json({ preview: { patientName: patient.name, to } });
test("solo consentimiento sin firma usa enlace; firmado y otros documentos usan PDF", () => {
  assert.equal(consentDeliveryMode(doc), "signature");
  assert.equal(consentDeliveryMode({...doc, signature:{status:"pendiente"}}), "signature");
  assert.equal(consentDeliveryMode({...doc, signature:{status:"firmado"}}), "pdf");
  for (const kind of ["receta", "receta_magistral", "orden", "certificado"]) assert.equal(consentDeliveryMode({...doc,kind}),"pdf");
});
test("confirmación verbal de firma ligada al documento y destinatario sin repetir folio", async () => {
  const first = await prepareLiveDocumentDelivery(args, doc, patient, preview);
  assert.equal(first.ok, false); assert.match(first.result.question, /Consentimiento ficticio.*firma remota.*patient@example.invalid/);
  assert.doesNotMatch(first.result.question, /00052/); assert.equal(first.result.documentId, 52);
  const approved = await prepareLiveDocumentDelivery({...args,confirmationId:first.result.confirmationId}, doc, patient, preview);
  assert.equal(approved.ok,true); assert.equal(approved.confirmedTo,to);
});
test("usa exactamente la ruta original y confirma estado pendiente sin exponer enlace", async () => {
  const result = await requestConsentSignature(52,to,async(url,init)=>{
    assert.equal(url,"/api/documentos/firma"); assert.equal(init.method,"POST");
    assert.deepEqual(JSON.parse(init.body),{id:52,action:"correo",expectedTo:to});
    return Response.json({signature:{status:"pendiente",linkActive:true},mailed:{to},link:{url:"secret-ficticio"}},{status:201});
  });
  assert.equal(result.sent,true); assert.match(result.message,/Pendiente de firma/); assert.equal("link" in result,false);
});
test("sin destinatario, respuesta fallida o estado sin confirmar no anuncia éxito", async()=>{
  assert.equal((await requestConsentSignature(52,undefined,()=>{throw Error("No llamar");})).sent,false);
  assert.equal((await requestConsentSignature(52,to,async()=>Response.json({error:"Correo cambió"},{status:409}))).sent,false);
  assert.equal((await requestConsentSignature(52,to,async()=>Response.json({signature:{status:"pendiente",linkActive:true},mailed:{to:"other@example.invalid"}}))).sent,false);
});
test("panel de voz delega firma antes del envío PDF y conserva copia al remitente",()=>{
  const panel=read("components/documentation-panel.tsx");
  assert.match(panel,/if \(consentDeliveryMode\(doc\) === "signature"\)[\s\S]*?requestConsentSignature\(doc.id, confirmedTo, fetch\)[\s\S]*?const sent = await emailDocumentPdf/);
  const route=read("app/api/documentos/firma/route.ts");
  assert.ok(route.indexOf("target.to !== body.expectedTo") < route.indexOf("tokenHash: await sha256Hex(token)"));
  assert.match(read("app/document-pdf.ts"),/function sendSignedCopy[\s\S]*bcc: sender.google_email/);
});
