import test from "node:test";
import assert from "node:assert/strict";
import { verifyDocumentWrite } from "../lib/live-document-verify.ts";
import { operationPhase } from "../lib/live-orchestrator.ts";

// Datos ficticios: ninguna ficha real.
const doc = (patch = {}) => ({ id: 41, patientId: 9, kind: "receta", status: "borrador", content: "{\"medicamentos\":[]}", ...patch });
const reader = (docs) => async (patientId, documentId) => { assert.equal(patientId, 9); assert.ok(documentId > 0); return { documents: docs }; };
const run = (args, result, read, patientId = 9, expected = null) => verifyDocumentWrite(args, JSON.stringify(result), patientId, read, expected).then(JSON.parse);

test("guardado: el folio releído coincide y queda verificado", async () => {
  const out = await run({ kind: "receta", save: true }, { saved: true, documentId: 41 }, reader([doc()]));
  assert.equal(out.verified, true);
  assert.equal(out.verifiedBy, "relectura");
  assert.equal(operationPhase(out), "verified_success");
});

test("guardado: otra ficha, otro tipo o folio ausente no se dice verificado", async () => {
  for (const docs of [[doc({ patientId: 3 })], [doc({ kind: "certificado" })], [], [doc({ content: "  " })], [doc({ status: "anulado" })]]) {
    const out = await run({ kind: "receta" }, { saved: true, documentId: 41 }, reader(docs));
    assert.equal(out.verificationFailed, true);
    assert.notEqual(operationPhase(out), "verified_success");
  }
});

test("emisión: exige estado emitido con sello QR", async () => {
  const emitted = await run({ emit: true }, { done: true, emitted: true, documentId: 41 }, reader([doc({ status: "emitido", verifyToken: "abc" })]));
  assert.equal(emitted.verified, true);
  assert.equal(operationPhase(emitted), "verified_success");
  const noSeal = await run({ emit: true }, { done: true, emitted: true, documentId: 41 }, reader([doc({ status: "emitido" })]));
  assert.equal(noSeal.verificationFailed, true);
  const stillDraft = await run({ emit: true }, { done: true, emitted: true, documentId: 41 }, reader([doc()]));
  assert.equal(stillDraft.verificationFailed, true);
});

test("sin red, sin folio o sin ficha: queda sin verificar, no fallado", async () => {
  const offline = await run({}, { saved: true, documentId: 41 }, async () => { throw new Error("red"); });
  assert.equal(offline.verificationUnavailable, true);
  const noId = await run({}, { saved: true }, reader([]));
  assert.equal(noId.verificationUnavailable, true);
  const noPatient = await run({}, { saved: true, documentId: 41 }, reader([doc()]), null);
  assert.equal(noPatient.verificationUnavailable, true);
  assert.equal((await run({}, { saved: true, documentId: 41 }, async () => ({ error: "x" }))).verificationUnavailable, true);
});

test("sin escritura nueva, preguntas o confirmaciones pendientes: no se relee", async () => {
  let reads = 0;
  const read = async () => { reads++; return { documents: [] }; };
  for (const result of [{ nextQuestion: "¿Vía?" }, { needsVoiceConfirmation: true, documentId: 41 }, { saved: false, documentId: 41 }, { error: "x", saved: true }]) {
    const raw = JSON.stringify(result);
    assert.equal(await verifyDocumentWrite({}, raw, 9, read), raw);
  }
  assert.equal(reads, 0);
});

test("el envío por correo no se declara verificado por la relectura", async () => {
  const out = await run({ email: true }, { done: true, emitted: true, emailed: false, documentId: 41 }, reader([doc({ status: "emitido", verifyToken: "abc" })]));
  assert.equal(out.emailed, false);
});

test("guardado: si el servidor recortó lo confirmado, no se dice verificado", async () => {
  const long = "x".repeat(850);
  const stored = doc({ kind: "certificado", content: JSON.stringify({ motivo: long.slice(0, 800), observaciones: "", vigencia: "3 días" }) });
  const out = await run({ kind: "certificado" }, { saved: true, documentId: 41 }, reader([stored]), 9, { motivo: long, observaciones: "", vigencia: "3 días" });
  assert.equal(out.verificationFailed, true);
  const same = doc({ kind: "certificado", content: JSON.stringify({ motivo: "Reposo", observaciones: "", vigencia: "3 días" }) });
  const ok = await run({ kind: "certificado" }, { saved: true, documentId: 41 }, reader([same]), 9, { motivo: "  Reposo ", observaciones: "", vigencia: "3 días" });
  assert.equal(ok.verified, true);
});
