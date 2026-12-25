import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { asksToDiscard, evolutionStep, pendingReviewBlock, settledSpeech } from "../lib/live-evolution-flow.ts";
import { LiveRutGuard } from "../lib/live-rut-guard.ts";
import { LiveDictationBridge } from "../lib/live-dictation-bridge.ts";
import { amendClinicalReviewFunction } from "../lib/live-evolution-guide.ts";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const now = 100_000;

test("el silencio acorta la espera sin declarar final la frase", () => {
  const base = { text: "evoluciona a Ana Prueba", fresh: false, lastInput: now - 700, now, quietMs: 600 };
  assert.equal(settledSpeech(base), true);
  assert.equal(settledSpeech({ ...base, lastInput: now - 300 }), false, "todavía habla");
  assert.equal(settledSpeech({ ...base, fresh: true }), false, "voz nueva sin resolver");
  assert.equal(settledSpeech({ ...base, text: " " }), false);
  assert.equal(settledSpeech({ ...base, lastInput: 0 }), false);
  for (const name of ["open_patient_record", "structure_clinical_evolution", "save_clinical_review"]) assert.ok(evolutionStep(name));
  for (const name of ["send_appointment_email", "show_budget_draft", "save_budget_draft"]) assert.equal(evolutionStep(name), false);
});

test("las cifras del relato no se confunden con un RUT, pero un RUT sigue esperando completo", () => {
  const guard = new LiveRutGuard();
  for (const [tool, key] of [["find_patient", "query"], ["select_engine", "patient"]]) {
    const args = { [key]: "Ana Prueba" };
    for (const heard of ["evoluciona a Ana Prueba, pieza 36", "Ana Prueba, resina en la pieza 3.6 y control en 7 días", "a Ana Prueba le hice dos tubos en la pieza treinta y seis"])
      assert.equal(guard.namedWithNumbers(tool, args, 1, heard), true, heard);
    for (const heard of ["Ana Prueba RUT 12", "12.345", "Ana Prueba, 15, 625, 601", "Ana Prueba ocho millones", "Ana Prueba 12.345.678-5"])
      assert.equal(guard.namedWithNumbers(tool, args, 1, heard), false, heard);
    assert.equal(guard.namedWithNumbers(tool, { [key]: "12345678" }, 1, "pieza 36"), false);
    assert.equal(guard.namedWithNumbers(tool, args, 1, "Ana Prueba"), false, "sin cifras rige la espera corta de siempre");
  }
});

test("en iPhone también espera a que cargue el revisor de la ficha y entrega el relato una vez", async () => {
  const bridge = new LiveDictationBridge();
  let pauses = 0, calls = 0;
  const request = { patientId: 2, transcript: "Control ficticio", waitForReviewer: true, mobileBackground: true, isCurrent: () => true };
  const result = await bridge.prepare(request, async () => {
    if (++pauses === 10) bridge.register({ patientId: 2, isOpen: () => false, prepare: async () => { calls++; return { prepared: true, shown: false, saved: false, message: "" }; } });
  });
  assert.equal(result.prepared, true);
  assert.equal(calls, 1);
  assert.equal((await new LiveDictationBridge().prepare({ ...request, waitForReviewer: undefined }, async () => assert.fail("en el computador no espera"))).prepared, false);
});

function hidden(pending = { patientId: 2, reviewId: "r1", patientName: "Ana Prueba" }) {
  const bridge = new LiveDictationBridge();
  const state = { open: true, resumed: [], prepared: 0, accepts: true };
  bridge.register({ patientId: 2, isOpen: () => state.open, pending: () => state.open ? pending : null, resume: background => state.resumed.push(background),
    discard: () => { if (state.accepts) state.open = false; return state.accepts; },
    prepare: async () => { state.prepared++; return { prepared: true, shown: false, saved: false, message: "" }; } });
  return { bridge, state };
}
const relato = { patientId: 2, transcript: "Otro control ficticio", mobileBackground: true, isCurrent: () => true };

test("una propuesta oculta sin guardar ofrece guardarla o descartarla y después deja evolucionar", async () => {
  const { bridge, state } = hidden();
  const stopped = await bridge.prepare(relato);
  assert.equal(stopped.prepared, false);
  assert.equal(stopped.pendingReview.reviewId, "r1");
  assert.match(stopped.nextQuestion, /Ana Prueba\. ¿La guardo o la descarto\?/);
  assert.deepEqual(state.resumed, [true], "se retoma oculta para poder guardarla");
  assert.equal(state.prepared, 0);
  assert.equal((await bridge.discardReview(2, "otra")).discarded, false);
  assert.equal((await bridge.discardReview(9, "r1")).discarded, false);
  assert.equal(state.open, true);
  assert.equal((await bridge.discardReview(2, "r1")).discarded, true);
  assert.equal((await bridge.prepare(relato)).prepared, true);
  assert.equal(state.prepared, 1);
});

test("no descarta una revisión ocupada ni ofrece descartar una que no es de Niza", async () => {
  const { bridge, state } = hidden();
  state.accepts = false;
  assert.equal((await bridge.discardReview(2, "r1")).discarded, false);
  const manual = new LiveDictationBridge();
  manual.register({ patientId: 2, isOpen: () => true, prepare: async () => assert.fail("no reemplaza el dictado del profesional") });
  const stopped = await manual.prepare(relato);
  assert.equal(stopped.pendingReview, undefined);
  assert.equal((await manual.discardReview(2, "r1")).discarded, false);
});

test("solo una orden expresa descarta sin preguntar", () => {
  for (const text of ["descártala", "Descarta esa evolución", "no la guardes", "bórrala"]) assert.equal(asksToDiscard(text), true, text);
  for (const text of ["", "no", "sí", "no la descartes", "no quiero descartarla", "guárdala", "agrega anestesia"]) assert.equal(asksToDiscard(text), false, text);
  assert.ok(amendClinicalReviewFunction.parameters.properties.discard);
  assert.match(pendingReviewBlock({ patientId: 2, reviewId: "r1", patientName: "Ana Prueba" }).message, /discard=true/);
});

test("el panel y el revisor usan estas reglas", () => {
  const panel = read("../components/gpt-live-panel.tsx"), review = read("../components/clinical-dictation.tsx");
  assert.match(panel, /namedWithNumbers\([^\n]+speechSettled\(SEARCH_QUIET_MS\)\)break/);
  assert.match(panel, /evolutionStep\(item\.name\) && speechSettled\(STEP_QUIET_MS\)/);
  assert.match(panel, /mobileSession\?\{waitForReviewer:true\}/);
  assert.match(panel, /asksToDiscard\(utteranceRef\.current\)/);
  // Al retomar una suma a una atención guardada se conserva su destino (no crea otra evolución).
  assert.match(review, /if \(!voiceOriginRef\.current \|\| savedSinceOpen\.current \|\| !transcript\.trim\(\)\) setAmend\(null\)/);
  assert.match(review, /setAmend\(voiceTargetRef\.current\);\n    setVoiceBackground\(background\);\n    setOpen\(true\)/);
  assert.match(review, /!current\(\) && voiceReceiptRef\.current\?\.stage === "processing"/);
  assert.match(review, /savedSinceOpen\.current \|\| noteOnlyAttempt\.current\) return null;\n    return \{patientId,reviewId/);
});
