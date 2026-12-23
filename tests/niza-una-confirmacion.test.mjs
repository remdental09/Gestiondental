import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { alreadySavedReview, EvolutionSaveConsent, saysYesToSave } from "../lib/live-evolution-consent.ts";

const plan = { reviewId: "r1", revision: "v1", patientName: "Ana Prueba", clinicalDate: "2026-12-21", title: "Cementación", body: "Cementación de incrustación.", changes: { odontogram: [] }, noteOnly: false };
const ask = { revision: "v1", approved: false, text: "Sí, guárdala", turn: 5, allowText: true };
const offered = () => { const consent = new EvolutionSaveConsent(); consent.offer(plan, 4); return consent; };

test("un «sí» simple autoriza; un «sí» con cambios, una negativa o un dato nuevo no", () => {
  for (const text of ["Sí", "si guardala", "Sí, guárdala por favor", "dale", "Ok, guarda la evolución", "Confirmo"]) assert.equal(saysYesToSave(text), true, text);
  for (const text of ["", "no", "no la guardes", "sí, pero agrega anestesia", "sí, fue el 20", "espera", "guarda la receta", "la evolución", "cementación en pieza 3"]) assert.equal(saysYesToSave(text), false, text);
});
test("el «sí» vale aunque venciera el confirmationId o cambiara solo el número de revisión", () => {
  assert.equal(offered().allows({ ...ask, plan }), true);
  assert.equal(offered().allows({ ...ask, plan: { ...plan, revision: "v2" } }), true);
  assert.equal(offered().allows({ ...ask, approved: true, text: "", plan: { ...plan, revision: "v2" } }), true);
});
test("si cambió lo que se guardaría, se pregunta por la propuesta nueva", () => {
  for (const change of [{ body: "Otro texto" }, { clinicalDate: "2026-12-20" }, { changes: { odontogram: [{ tooth: 16 }] } }, { noteOnly: true }, { reviewId: "r2" }, { patientName: "Otra Prueba" }])
    for (const approved of [false, true]) assert.equal(offered().allows({ ...ask, approved, plan: { ...plan, ...change, revision: "v2" } }), false, JSON.stringify(change));
});
test("nunca guarda sin que se haya preguntado antes ni con un «sí» anterior a la pregunta", () => {
  assert.equal(new EvolutionSaveConsent().allows({ ...ask, plan }), false);
  assert.equal(offered().allows({ ...ask, turn: 4, plan }), false);
  assert.equal(offered().allows({ ...ask, allowText: false, plan }), false, "manos libres Android exige el confirmationId");
  assert.equal(offered().allows({ ...ask, text: "cementación en pieza 3", plan }), false);
});
test("una evolución ya guardada se informa y no se vuelve a ofrecer", () => {
  const done = alreadySavedReview({ found: true, stage: "verified", saved: true, verified: true, evolutionId: 9 });
  assert.equal(done.alreadySaved, true);
  assert.match(done.message, /no preguntes si la guarda/);
  assert.equal(alreadySavedReview({ found: true, stage: "proposal", saved: false }), null);
  assert.equal(alreadySavedReview({ found: false }), null);
});
test("el panel usa esta autorización y guarda la revisión vigente", () => {
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /saveConsent\.offer\(plan,budgetTurnRef\.current\)/);
  assert.match(panel, /!saveConsent\.allows\(\{plan,/);
  assert.match(panel, /alreadySavedReview\(liveDictationBridge\.readReview\(patientId,reviewId\)\)/);
  assert.match(panel, /saveReview\(\{patientId,reviewId,revision,/);
});
