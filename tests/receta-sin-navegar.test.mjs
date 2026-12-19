import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runDirectDocument, directDocumentTarget, resetDirectDocument, directDocumentPatientId } from "../lib/live-document-direct.ts";

// Datos ficticios. Servidor simulado: guarda, emite y envía; registra cada llamada.
const patient = { id: 41, name: "Paciente Ficticio", email: "ficticio@example.invalid" };
function server({ approved = true } = {}) {
  const calls = [];
  const docs = new Map();
  let nextId = 900;
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
  const request = async (url, init = {}) => {
    const method = init.method ?? "GET";
    calls.push(`${method} ${url}`);
    const u = new URL(url, "http://x");
    if (u.pathname === "/api/documentos" && method === "POST") {
      const body = JSON.parse(init.body);
      const doc = { id: nextId++, patientId: body.patientId, kind: body.kind, title: "Receta médica", content: JSON.stringify(body.content), status: "borrador", createdAt: "2026-12-17" };
      docs.set(doc.id, doc);
      return json({ document: doc });
    }
    if (u.pathname === "/api/documentos" && method === "GET") {
      const id = u.searchParams.get("id");
      const list = [...docs.values()].filter(d => d.patientId === Number(u.searchParams.get("patientId")) && (!id || d.id === Number(id)));
      return json({ documents: list });
    }
    if (u.pathname === "/api/prestador") return json({ registration: approved ? { status: "aprobado" } : null });
    if (u.pathname === "/api/documentos/emitir") {
      const doc = docs.get(JSON.parse(init.body).id);
      if (!approved && ["receta","receta_magistral","consentimiento"].includes(doc.kind)) return json({error:"Para emitir se requiere habilitación."},403);
      Object.assign(doc, { status: "emitido", verifyToken: "tok", registration: { qrUrl: "https://example.invalid/qr" } });
      return json({ document: doc });
    }
    if (u.pathname === "/api/documentos/enviar" && method === "GET") return json({ preview: { patientName: patient.name, to: patient.email, from: "clinica@example.invalid" } });
    if (u.pathname === "/api/documentos/enviar" && method === "POST") return json({ to: patient.email });
    return json({ error: "no" }, 404);
  };
  return { request, calls, docs };
}

test("receta completa sin pantalla: dictar, guardar, emitir con QR y enviar por orden directa", async () => {
  resetDirectDocument();
  const s = server();
  const first = await runDirectDocument({ kind: "receta", patientId: patient.id, medications: [{ dictado: "amoxicilina 500 mg 1 cápsula cada 8 horas por 7 días vía oral" }] }, patient, { request: s.request });
  assert.equal(first.direct, true);
  assert.equal(first.opened, true);
  assert.match(first.message, /para Paciente Ficticio, sin cambiar la pantalla/);
  assert.equal(first.ready, true, JSON.stringify(first));
  assert.equal(directDocumentPatientId(), patient.id);
  const saved = await runDirectDocument({ kind: "receta", save: true, expectedRevision: first.revision }, patient, { request: s.request });
  assert.equal(saved.saved, true);
  assert.ok(saved.documentId);
  assert.equal(directDocumentPatientId(), patient.id, "tras guardar queda el paciente para emitir y enviar");
  assert.ok(!s.calls.some(c=>c==="POST /api/documentos/enviar"));
  const sent = await runDirectDocument({ kind: "receta", documentId: saved.documentId, email: true }, patient, { request: s.request });
  assert.equal(s.calls.filter(c=>c==="POST /api/documentos/enviar").length,1);
  assert.equal(sent.emailed, true);
  assert.equal(sent.emitted, true);
  assert.equal(sent.message, "Receta enviada.");
  assert.equal(s.docs.get(saved.documentId).status, "emitido");
});

test("pregunta lo que falta y la respuesta completa el mismo borrador", async () => {
  resetDirectDocument();
  const s = server();
  const first = await runDirectDocument({ kind: "receta", patientId: patient.id, medications: [{ dictado: "ibuprofeno 400 mg 1 comprimido cada 8 horas por 3 días" }] }, patient, { request: s.request });
  assert.ok(first.nextQuestion, "pregunta la vía");
  const second = await runDirectDocument({ kind: "receta", medications: [{ numero: 1, dictado: "por boca" }] }, patient, { request: s.request });
  assert.equal(second.opened, false);
  assert.equal(second.ready, true, JSON.stringify(second));
});

test("guardar con revisión vieja no guarda", async () => {
  resetDirectDocument();
  const s = server();
  const first = await runDirectDocument({ kind: "certificado", patientId: patient.id, motivo: "Atención odontológica" }, patient, { request: s.request });
  const out = await runDirectDocument({ kind: "certificado", save: true, expectedRevision: first.revision + 5 }, patient, { request: s.request });
  assert.equal(out.saved, false);
  assert.ok(!s.calls.some(c => c === "POST /api/documentos"));
});

test("sin habilitación no emite la receta", async () => {
  resetDirectDocument();
  const s = server({ approved: false });
  const first = await runDirectDocument({ kind: "receta", patientId: patient.id, medications: [{ dictado: "paracetamol 500 mg 1 comprimido cada 8 horas por 3 días vía oral" }] }, patient, { request: s.request });
  const saved = await runDirectDocument({ kind: "receta", save: true, expectedRevision: first.revision }, patient, { request: s.request });
  const out = await runDirectDocument({ kind: "receta", documentId: saved.documentId, emit: true }, patient, { request: s.request });
  assert.equal(out.emitted, false);
  assert.match(out.message, /habilitación/);
});

test("imprimir sin pantalla emite pero avisa que imprimir necesita la ficha", async () => {
  resetDirectDocument();
  const s = server();
  const first = await runDirectDocument({ kind: "certificado", patientId: patient.id, motivo: "Control", skip: ["observaciones", "vigencia"] }, patient, { request: s.request });
  const saved = await runDirectDocument({ kind: "certificado", save: true, expectedRevision: first.revision }, patient, { request: s.request });
  const out = await runDirectDocument({ kind: "certificado", documentId: saved.documentId, emit: true, print: true }, patient, { request: s.request });
  assert.equal(out.emitted, true);
  assert.equal(out.printed, false);
  assert.equal(out.needsScreen, true);
});

test("cuándo va sin pantalla y cuándo no", async () => {
  resetDirectDocument();
  // Desde la agenda (sin ficha abierta): directo.
  assert.deepEqual(directDocumentTarget({ kind: "receta", patientId: 7 }, undefined, undefined), { mode: "direct", patientId: 7 });
  // Con su ficha abierta pero sin la Documentación: directo, la pantalla no se mueve.
  assert.deepEqual(directDocumentTarget({ kind: "receta" }, 7, undefined), { mode: "direct", patientId: 7 });
  // Con la Documentación de ese paciente ya abierta: se escribe en el formulario visible.
  assert.deepEqual(directDocumentTarget({ kind: "receta", patientId: 7 }, 7, 7), { mode: "screen" });
  // Con otra ficha abierta, el ID explícito permite trabajar sin cambiar la pantalla.
  assert.deepEqual(directDocumentTarget({ kind: "receta", patientId: 7 }, 8, undefined), { mode: "direct", patientId: 7 });
  // Imprimir con la ficha abierta usa la pantalla.
  assert.deepEqual(directDocumentTarget({ kind: "receta", print: true, documentId: 3 }, 7, undefined), { mode: "screen", patientId: 7 });
  // Sin paciente: flujo de siempre (pide identificarlo).
  assert.deepEqual(directDocumentTarget({ kind: "receta" }, undefined, undefined), { mode: "screen" });
  // Borrador a medias de un paciente y en pantalla quedó otra ficha: no se continúa en la otra.
  const s = server();
  await runDirectDocument({ kind: "receta", patientId: 7, medications: [{ dictado: "amoxicilina 500 mg" }] }, { ...patient, id: 7 }, { request: s.request });
  assert.equal(directDocumentTarget({ kind: "receta", medications: [{ dictado: "vía oral" }] }, 8, undefined).mode, "blocked");
  assert.deepEqual(directDocumentTarget({ kind: "receta" }, undefined, undefined), { mode: "direct", patientId: 7 });
  resetDirectDocument();
});

test("el panel de voz usa el camino directo antes de abrir la ficha", () => {
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /imageAlreadySelected \|\| directDoc !== undefined \|\| item.name==="manage_clinical_document" \? null : await routeLiveContext/);
  assert.match(panel, /directDoc !== undefined \? \{ label: "Completar documento clínico" \}/);
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /onDocumentPatient=\{liveDocumentPatient\}/);
});

test("un borrador sin guardar no pasa a otra conversación de voz", async () => {
  resetDirectDocument();
  const s = server(), first = {}, second = {};
  await runDirectDocument({ kind: "receta", patientId: patient.id, medications: [{ dictado: "amoxicilina 500 mg" }] }, patient, { request: s.request, conversation: first });
  assert.equal(directDocumentPatientId(first), patient.id);
  assert.equal(directDocumentPatientId(second), undefined);
  const fresh = await runDirectDocument({ kind: "receta", patientId: patient.id, medications: [{ dictado: "ibuprofeno 400 mg 1 comprimido cada 8 horas por 3 días vía oral" }] }, patient, { request: s.request, conversation: second });
  assert.equal(fresh.opened, true, "empieza una receta nueva");
  assert.doesNotMatch(JSON.stringify(fresh.summary), /amoxicilina/i);
  resetDirectDocument();
});

test("tras guardar sin pantalla, enviar sin repetir patientId sigue directo", async () => {
  resetDirectDocument();
  const s = server(), conversation = {};
  const first = await runDirectDocument({ kind: "receta", patientId: patient.id, medications: [{ dictado: "amoxicilina 500 mg 1 cápsula cada 8 horas por 7 días vía oral" }] }, patient, { request: s.request, conversation });
  const saved = await runDirectDocument({ kind: "receta", save: true, expectedRevision: first.revision }, patient, { request: s.request, conversation });
  assert.equal(saved.saved, true);
  assert.deepEqual(directDocumentTarget({ kind: "receta", documentId: saved.documentId, email: true }, undefined, undefined, conversation), { mode: "direct", patientId: patient.id });
  assert.deepEqual(directDocumentTarget({ kind: "receta", documentId: saved.documentId, email: true }, undefined, undefined, {}), { mode: "screen" });
  resetDirectDocument();
});

test("la impresión de un documento recién guardado supera el motor sin pantalla; PDF no necesita navegar",async()=>{
 resetDirectDocument();const s=server(),conversation={};
 const first=await runDirectDocument({kind:"certificado",patientId:patient.id,motivo:"Control ficticio",skip:["observaciones","vigencia"]},patient,{request:s.request,conversation});
 const saved=await runDirectDocument({kind:"certificado",save:true,expectedRevision:first.revision},patient,{request:s.request,conversation});
 assert.deepEqual(directDocumentTarget({kind:"certificado",documentId:saved.documentId,print:true},undefined,undefined,conversation),{mode:"screen",patientId:patient.id});
 assert.deepEqual(directDocumentTarget({kind:"certificado",documentId:saved.documentId,print:true},patient.id,undefined,conversation),{mode:"screen",patientId:patient.id});
 assert.deepEqual(directDocumentTarget({kind:"certificado",documentId:saved.documentId,downloadPdf:true},undefined,undefined,conversation),{mode:"direct",patientId:patient.id});
 let downloaded=0;
 const result=await runDirectDocument({kind:"certificado",documentId:saved.documentId,downloadPdf:true},patient,{request:s.request,conversation,downloadPdf:async(id,kind)=>{assert.equal(id,saved.documentId);assert.equal(kind,"certificado");downloaded++;}});
 assert.equal(result.downloadRequested,true);assert.equal(downloaded,1);assert.equal(s.docs.get(saved.documentId).status,"emitido");
 assert.ok(!s.calls.some(c=>c.includes("/enviar")));
 resetDirectDocument();
});
