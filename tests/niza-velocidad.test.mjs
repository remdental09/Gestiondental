import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AdaptiveReasoning, CLINICAL_REPORT_TOOLS, hasWriteIntent, nextReasoning } from "../lib/live-adaptive-reasoning.ts";
import { NIZA_ENGINE_INSTRUCTION, patientSearchAlongside, selectEngineFunction } from "../lib/niza-engines.ts";

const ok = value => JSON.stringify(value);
const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const single = ok({ foundInApp: true, matchCount: 1, matches: [{ id: 7 }] });

test("una orden de escribir se reconoce; una pregunta de lectura no", () => {
  for (const said of ["Agenda a Juan Pérez mañana a las 10 por control, 30 minutos", "Agéndalo para el lunes", "Cancela la cita de Ana", "Cambia la cita de Pérez al jueves", "Muévela a las 11", "Pásala al viernes", "Hazle una receta a Juan", "Certificado para Ana", "Marca la 3.6 con caries", "Recuérdame llamar a Pérez", "Ana llegó", "Anótale una nota", "Registra el pago de Ana"])
    assert.equal(hasWriteIntent(said), true, said);
  for (const said of ["¿Qué citas tengo mañana?", "¿Cómo está la agenda de hoy?", "Muéstrame la ficha de Juan Pérez", "Abre las radiografías de Ana", "¿Quién confirmó?", "¿Qué le hice la última vez a Pérez?", "¿Cuánto ha pagado Ana?", "¿Qué evoluciones tiene?", "", null])
    assert.equal(hasWriteIntent(said), false, String(said));
});

test("tras buscar al paciente para agendar o recetar no se baja a bajo: la escritura sale a la primera", () => {
  assert.equal(nextReasoning("find_patient", single, "medium", true), "medium");
  assert.equal(nextReasoning("list_app_appointments", ok({ appointments: [{}] }), "medium", true), "medium");
  assert.equal(nextReasoning("open_patient_record", ok({ shown: true }), "medium", true), "medium");
  // Sin orden de escribir sigue igual que antes: leer = rápido.
  assert.equal(nextReasoning("find_patient", single, "medium"), "low");
  assert.equal(nextReasoning("find_patient", single, "medium", false), "low");
  // La intención nunca sube por encima del nivel base ni tapa una ambigüedad.
  assert.equal(nextReasoning("find_patient", ok({ matchCount: 2, matches: [{}, {}] }), "medium", true), "high");
  assert.equal(nextReasoning("find_patient", single, "low", true), "low");
});

test("el freno de escrituras no cambia: decidir en bajo sigue sin ejecutarse", () => {
  const r = new AdaptiveReasoning(() => true, "medium", true);
  assert.equal(r.mustRetry("create_appointment", "low"), true);
  assert.equal(r.mustRetry("cancel_app_appointment", "low"), true);
  assert.equal(r.mustRetry("fill_clinical_document", "low"), true);
  assert.equal(r.mustRetry("create_appointment", "medium"), false);
});

test("recetas, certificados y odontograma: Niza lee la pregunta con el nivel base; farmacología e imágenes siguen en alto", () => {
  for (const name of ["fill_clinical_document", "structure_document_dictation", "mark_teeth", "set_tooth_status", "set_tooth_surface"]) {
    assert.ok(CLINICAL_REPORT_TOOLS.has(name), name);
    assert.equal(nextReasoning(name, ok({ saved: true, nextQuestion: "¿Indicaciones?" }), "medium"), "medium", name);
    assert.equal(nextReasoning(name, ok({ needsClarification: true }), "medium"), "high", name + " ambiguo");
  }
  for (const name of ["consult_vademecum", "assess_reviewed_regimen", "review_patient_image"]) assert.equal(nextReasoning(name, ok({ ok: true }), "medium"), "high", name);
});

test("select_engine con paciente: la búsqueda va junto con la carga del motor", async () => {
  assert.ok(selectEngineFunction.parameters.properties.patient, "select_engine acepta patient");
  assert.match(NIZA_ENGINE_INSTRUCTION, /patientSearch/);
  assert.equal(patientSearchAlongside(undefined, async () => ({})), null, "sin paciente no se busca");
  assert.equal(patientSearchAlongside(" ", async () => ({})), null);
  const calls = [];
  const found = await patientSearchAlongside("  Juan   Pérez ", async (name, args) => { calls.push([name, args]); return { matchCount: 1, matches: [{ id: 7 }] }; });
  assert.deepEqual(calls, [["find_patient", { query: "Juan Pérez" }]]);
  assert.equal(found.matchCount, 1);
  // Lectura larga en fragmentos: se arma entera.
  const whole = JSON.stringify({ matchCount: 2, matches: [{ id: 1 }, { id: 2 }] });
  const parts = [{ fragment: whole.slice(0, 10), nextResponseOffset: 10, responseVersion: "v" }, { fragment: whole.slice(10), nextResponseOffset: null }];
  const assembled = await patientSearchAlongside("Pérez", async () => parts.shift());
  assert.equal(assembled.matchCount, 2);
  // Falla o lectura cambiada: dice que se use find_patient, sin inventar resultados.
  assert.match((await patientSearchAlongside("Pérez", async () => { throw new Error("red"); })).message, /find_patient/);
  assert.match((await patientSearchAlongside("Pérez", async () => null)).message, /find_patient/);
  assert.match((await patientSearchAlongside("Pérez", async () => ({ readChanged: true }))).message, /find_patient/);
});

test("select_engine con paciente: el nivel siguiente sigue las mismas reglas que find_patient", () => {
  assert.equal(nextReasoning("select_engine", ok({ loaded: true, engine: "gestion" }), "medium"), "medium", "sin búsqueda, como antes");
  assert.equal(nextReasoning("select_engine", ok({ loaded: true, patientSearch: { matchCount: 1, matches: [{}] } }), "medium", true), "medium");
  assert.equal(nextReasoning("select_engine", ok({ loaded: true, patientSearch: { matchCount: 1, matches: [{}] } }), "medium"), "low");
  assert.equal(nextReasoning("select_engine", ok({ loaded: true, patientSearch: { matchCount: 2, matches: [{}, {}] } }), "medium", true), "high");
});

test("el panel: carga y búsqueda en paralelo, intención según la última frase, pantalla de las lecturas después del resultado", () => {
  const panel = read("../components/gpt-live-panel.tsx");
  assert.match(panel, /const search = isEngine\(requested\) \? patientSearchAlongside\(callArgs\.patient/);
  assert.ok(panel.indexOf("const search = isEngine") < panel.indexOf("await engines.select(requested)"), "la búsqueda parte antes de esperar al motor");
  assert.match(panel, /utteranceRef\.current = ""/);
  assert.match(panel, /session\.input_transcript\.done"\) \{ budgetTranscriptFinalRef\.current=true; const said/);
  assert.match(panel, /if \(toolKind\(item\.name\) === "read"\) \{/);
  assert.match(panel, /presentLater = \(\) => present\(true\)/, "la vista diferida no borra lo ya mostrado (coincidencias del catálogo)");
  assert.match(panel, /if \(!deferred\) \{\s*activityToken = \+\+activitySequence\.current;/);
  assert.match(panel, /presentLater = \(\) => present\(true\)/, "la vista diferida no borra lo ya mostrado (coincidencias del catálogo)");
  const sendAt = panel.indexOf('continuation.request();\n              }\n              releaseOutput();\n              // La vista de una lectura');
  assert.ok(sendAt > 0 && panel.indexOf("await presentLater()") > sendAt, "la vista de la lectura se abre tras mandar el resultado");
});
