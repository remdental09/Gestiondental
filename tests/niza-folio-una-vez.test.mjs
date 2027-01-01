import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NIZA_RULES, voiceLayerRules, rulesForOrder } from "../lib/niza-rules.ts";
import { nizaInstructions } from "../lib/niza-instructions.ts";
import { runDirectDocument, resetDirectDocument } from "../lib/live-document-direct.ts";
import { verifyDocumentWrite } from "../lib/live-document-verify.ts";

test("la regla de folio único llega a GPT Live y a todos los motores", () => {
  const rule = NIZA_RULES.find(item => item.id === "documento-folio-una-vez");
  assert.equal(rule.estado, "vigente");
  assert.equal(rule.capaVoz, rule.regla);
  assert.ok(voiceLayerRules().includes(rule.regla));
  assert.match(rule.regla, /una sola vez/);
  assert.match(rule.regla, /profesional ya dijo el folio, no lo repitas/);
  assert.match(rule.regla, /únicamente si te lo piden, cambió o hace falta distinguir/);
  for (const mode of ["manos", "pantalla"]) {
    for (const engine of ["directo", "clinico", "gestion", "todos"]) {
      assert.ok(nizaInstructions(engine, { mode }, "").includes(rule.regla), engine + " " + mode);
    }
  }
  assert.ok(rulesForOrder("Guarda el certificado y envíalo", 30).includes(rule));
  const session = readFileSync(new URL("../app/api/live/session/route.ts", import.meta.url), "utf8");
  assert.match(session, /voiceLayerRules\(\)/);
});

const patient = { id: 41, name: "Paciente ficticio", email: "prueba@example.invalid" };
const fields = {
  receta: { medications: [{ dictado: "Medicamento ficticio 1 comprimido cada 8 horas por 3 días vía oral" }] },
  receta_magistral: { prescripcion: "Fórmula ficticia", skip: ["instrucciones"] },
  orden: { examenes: "Examen ficticio", skip: ["diagnostico", "observaciones"] },
  certificado: { motivo: "Control ficticio", skip: ["observaciones", "vigencia"] },
  consentimiento: { procedimiento: "Procedimiento ficticio", skip: ["descripcion", "riesgos", "alternativas", "declaracion"] },
};

function server() {
  const docs = new Map();
  const calls = [];
  const request = async (url, init = {}) => {
    const parsed = new URL(url, "https://example.invalid");
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body) : {};
    calls.push(method + " " + parsed.pathname);
    if (parsed.pathname === "/api/documentos" && method === "POST") {
      const doc = { id: 900, patientId: body.patientId, kind: body.kind, title: "Documento ficticio",
        status: "borrador", content: JSON.stringify(body.content), createdAt: "2026-12-20" };
      docs.set(doc.id, doc);
      return Response.json({ document: doc });
    }
    if (parsed.pathname === "/api/documentos" && method === "GET") {
      const id = parsed.searchParams.get("id");
      return Response.json({ documents: [...docs.values()].filter(d => d.patientId === Number(parsed.searchParams.get("patientId")) && (!id || d.id === Number(id))) });
    }
    if (parsed.pathname === "/api/documentos/enviar" && method === "GET") {
      return Response.json({ preview: { patientName: patient.name, to: patient.email } });
    }
    if (parsed.pathname === "/api/documentos/emitir" && method === "POST") {
      const doc = docs.get(body.id);
      Object.assign(doc, { status: "emitido", verifyToken: "prueba", registration: { qrUrl: "https://example.invalid/qr" } });
      return Response.json({ document: doc });
    }
    if (parsed.pathname === "/api/documentos/enviar" && method === "POST") return Response.json({ to: patient.email });
    if (parsed.pathname === "/api/documentos/firma" && method === "POST") {
      return Response.json({ signature: { status: "pendiente", linkActive: true }, mailed: { to: patient.email } });
    }
    throw Error("Ruta inesperada " + method + " " + parsed.pathname);
  };
  return { request, calls };
}

for (const [kind, input] of Object.entries(fields)) {
  test(kind + " conserva el folio para operar y evita repetirlo en los mensajes posteriores", async () => {
    resetDirectDocument();
    const { request, calls } = server();
    const conversation = {};
    const deps = { request, conversation };
    const first = await runDirectDocument({ kind, patientId: patient.id, ...input }, patient, deps);
    assert.equal(first.ready, true, JSON.stringify(first));
    const saved = await runDirectDocument({ kind, save: true, expectedRevision: first.revision }, patient, deps);
    assert.equal(saved.saved, true);
    assert.equal(saved.folio, "00900");
    const verified = JSON.parse(await verifyDocumentWrite({ kind, save: true }, JSON.stringify(saved), patient.id, async () =>
      (await request("/api/documentos?patientId=41&id=900")).json(), saved.contentSent));
    assert.equal(verified.verified, true);
    assert.doesNotMatch(saved.message, /00900|\b900\b/);
    const args = { kind, documentId: saved.documentId, email: true };
    let sent = await runDirectDocument(args, patient, deps);
    if (sent.needsVoiceConfirmation) {
      assert.doesNotMatch(sent.question, /00900|\b900\b/);
      assert.doesNotMatch(sent.message, /00900|\b900\b/);
      assert.equal(sent.documentId, saved.documentId);
      sent = await runDirectDocument({ ...args, confirmationId: sent.confirmationId }, patient, deps);
    }
    assert.equal(sent.emailed, true, JSON.stringify(sent));
    assert.equal(sent.folio, "00900");
    assert.doesNotMatch(sent.message, /00900|\b900\b/);
    assert.equal(calls.filter(c => c === "POST /api/documentos").length, 1);
    resetDirectDocument();
  });
}

test("corregir, borrar, reemplazar y anular identifican el documento sin repetir el número", async () => {
  const { planDocumentChange } = await import("../lib/live-record-management.ts");
  for (const operation of ["update", "replace", "delete", "annul"]) {
    const doc = { id: 52, patientId: patient.id, kind: "certificado", title: "Certificado ficticio",
      status: ["update", "delete"].includes(operation) ? "borrador" : "emitido",
      content: JSON.stringify({ motivo: "Control ficticio" }) };
    const plan = planDocumentChange({ patientId: patient.id, documentId: doc.id, operation, content: { motivo: "Corrección ficticia" } }, { documents: [doc] });
    assert.equal(typeof plan.question, "string", JSON.stringify(plan));
    assert.match(plan.question, /Certificado ficticio/);
    assert.doesNotMatch(plan.question, /00052|\b52\b/);
    assert.equal(plan.body.id ?? plan.body.draftId ?? plan.body.replacesId, doc.id);
  }
});
