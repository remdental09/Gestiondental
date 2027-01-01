// 20-dic-2026, Luis: «que ocupe el motor de dictado, es más seguro, está hecho para evolucionar».
// Niza suma a una atención ya guardada por el mismo motor («Sumar a esta sesión»), no con una evolución aparte ni editando a mano.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evolutionSaveQuestion, EVOLUTION_ENGINE_INSTRUCTION, EVOLUTION_VOICE_INSTRUCTION, evolutionGuide } from "../lib/live-evolution-guide.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("la pregunta de guardar dice a qué atención se suma", () => {
  assert.equal(evolutionSaveQuestion({ patientName: "Ana Pérez", addsToSession: "19-12-2026 · 23:17 h" }), "¿Lo sumo a la atención del 19-12-2026 · 23:17 h de Ana Pérez?");
  assert.equal(evolutionSaveQuestion({ patientName: "Ana Pérez" }), "¿Guardo la evolución de Ana Pérez?");
});

test("las reglas mandan sumar con el motor y dejan revise_existing_evolution solo para erratas", () => {
  assert.match(EVOLUTION_ENGINE_INSTRUCTION, /structure_clinical_evolution con su evolutionId/);
  assert.match(EVOLUTION_ENGINE_INSTRUCTION, /No uses revise_existing_evolution para agregar contenido clínico/);
  assert.match(EVOLUTION_VOICE_INSTRUCTION, /sumar algo a una atención ya guardada/);
  assert.match(evolutionGuide().paths.sumarAGuardada, /evolutionId/);
});

test("la función del motor acepta evolutionId y el panel lo pasa a la ficha", () => {
  const clinical = read("lib/live-clinical.ts");
  assert.match(clinical, /evolutionId: \{ type: "integer", minimum: 1/);
  assert.match(clinical, /Para AGREGAR contenido clínico a esa atención no la uses/);
  const panel = read("components/gpt-live-panel.tsx");
  assert.match(panel, /\.\.\.\(evolutionId\?\{evolutionId\}:\{\}\)/);
  assert.match(read("lib/live-dictation-bridge.ts"), /evolutionId\?: number/);
});

test("la ficha abre «Sumar a esta sesión» con lo guardado como contexto y lo suma al mismo registro", () => {
  const dictation = read("components/clinical-dictation.tsx");
  assert.match(dictation, /notesRef\.current\.find\(item => item\.id === request\.evolutionId && item\.status !== "anulada"\)/);
  assert.match(dictation, /structure\(request\.transcript, true, current, request\.onAccepted, sessionNote\?\.body\)/);
  assert.match(dictation, /sessionBody \? \{ sessionContext: sessionBody\.slice\(0, 6000\) \}/);
  // La nota sola (con avisos o motor caído) también se suma a la misma evolución, sin crear otra.
  assert.match(dictation, /persist\(\{action:"updateEvolution",patientId,evolutionId:amend\.id,title,body,expectedBody:amend\.body\}\)/);
  assert.match(dictation, /mergeIntoSession\(amend\.body, reviewedBody\)/);
  // Ya no se bloquea el plan de voz por ser «Sumar a esta sesión».
  assert.doesNotMatch(dictation, /amend\) blockedReasons\.push/);
  assert.doesNotMatch(dictation, /\|\| amend \|\| noteOnlyAttempt/);
});
