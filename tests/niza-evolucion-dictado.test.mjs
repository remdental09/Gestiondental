import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EVOLUTION_ENGINE_INSTRUCTION, EVOLUTION_VOICE_INSTRUCTION, EVOLUTION_SECTIONS, EVOLUTION_SAVE_OFFER_MESSAGE, evolutionGuide, evolutionSaveQuestion, amendClinicalReviewFunction, evolutionGuideFunction } from "../lib/live-evolution-guide.ts";
import { askVoiceConfirmation, takeVoiceConfirmation } from "../lib/live-voice-confirm.ts";
import { NOTE_SECTIONS } from "../lib/dictation/proposal.ts";
import { nizaInstructions } from "../lib/niza-instructions.ts";
import { inEngine } from "../lib/niza-engines.ts";
import { toolKind } from "../lib/live-adaptive-reasoning.ts";
import { LiveDictationBridge } from "../lib/live-dictation-bridge.ts";
import { EVOLUTION_MIC_EVENT, announceEvolutionMic, evolutionMicActive, nizaMicOpen } from "../lib/live-evolution-mic.ts";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const options = { vademecum: true, engines: true };
const count = (text, piece) => text.split(piece).length - 1;

test("la guía de Niza trae las mismas secciones que escribe el motor de dictado, en su orden", () => {
  assert.deepEqual(EVOLUTION_SECTIONS.map(section => section.label), NOTE_SECTIONS.map(([, label]) => label));
  for (const section of NOTE_SECTIONS) assert.ok(EVOLUTION_ENGINE_INSTRUCTION.includes(section[1]), section[1]);
  const guide = evolutionGuide();
  assert.ok(guide.flow.length >= 6 && guide.speakdentAdds.length && guide.nizaAdds.length && guide.ask);
});

test("el instructivo de evoluciones va una sola vez y solo en el motor clínico", () => {
  for (const engine of ["clinico", "todos"]) assert.equal(count(nizaInstructions(engine, options, ""), EVOLUTION_ENGINE_INSTRUCTION), 1, engine);
  for (const engine of ["directo", "gestion"]) assert.equal(count(nizaInstructions(engine, options, ""), "Evolución clínica, cómo funciona en SpeakDent"), 0, engine);
});

test("explica cuándo usar el motor, qué agrega Niza, qué pone SpeakDent y qué preguntar", () => {
  const text = EVOLUTION_ENGINE_INSTRUCTION;
  assert.match(text, /Dictado a Niza/);
  assert.match(text, /Botón «Dictar» de la ficha/);
  assert.match(text, /micrófono se pausa|queda en pausa/);
  assert.match(text, /relato literal completo, uniendo en orden todo lo que dictó en varios turnos/);
  assert.match(text, /clinicalDate solo si la atención no fue hoy/);
  assert.match(text, /no agregues material, anestesia, indicaciones, próximo control ni diagnóstico que no dijo/);
  assert.match(text, /profesional autor/);
  assert.match(text, /no la rellenes ni la preguntes una por una/);
  assert.match(text, /no le des trámite a las dudas ni sugerencias del motor/);
});

test("el orden es dictar → estructurar → leer el plan → corregir en la misma revisión → guardar con su sí", () => {
  const text = EVOLUTION_ENGINE_INSTRUCTION.slice(EVOLUTION_ENGINE_INSTRUCTION.indexOf("Orden fijo"));
  const at = name => { const i = text.indexOf(name); assert.ok(i >= 0, name); return i; };
  assert.ok(at("structure_clinical_evolution") < at("get_clinical_review_plan"));
  assert.ok(at("get_clinical_review_plan") < at("amend_clinical_review"));
  assert.ok(at("amend_clinical_review") < at("save_clinical_review"));
  assert.ok(at("save_clinical_review") < at("confirmationId"));
  assert.match(text, /saved=true y verified=true/);
  assert.match(text, /si agrega o corrige algo, amend_clinical_review con el relato íntegro/);
  assert.match(text, /nunca solo lo agregado/);
  assert.match(EVOLUTION_VOICE_INSTRUCTION, /relato completo con lo nuevo/);
});

test("se quitaron las instrucciones que se contradecían", () => {
  const route = read("../app/api/live/session/route.ts");
  const all = nizaInstructions("todos", options, "") + route + read("../lib/live-clinical.ts") + read("../components/clinical-dictation.tsx");
  assert.doesNotMatch(all, /Lee la hoja con look_at_screen/);
  assert.doesNotMatch(all, /Revisa con look_at_screen y guarda/);
  assert.doesNotMatch(all, /Al terminar una entrevista clínica nueva/);
  assert.doesNotMatch(route, /ejecuta el botón Corregir texto/);
  assert.match(route, /EVOLUTION_VOICE_INSTRUCTION/);
  assert.match(EVOLUTION_VOICE_INSTRUCTION, /escúchalo sin interrumpir/);
  assert.match(EVOLUTION_VOICE_INSTRUCTION, /botón «Dictar» de la ficha, ese dictado no es para ti/);
  assert.match(EVOLUTION_VOICE_INSTRUCTION, /sin códigos CIE ni del arancel/);
});

test("Niza tiene la guía y la corrección de la revisión en el motor clínico", () => {
  for (const name of [amendClinicalReviewFunction.name, evolutionGuideFunction.name]) {
    assert.ok(inEngine(name, "clinico"), name);
    assert.ok(!inEngine(name, "gestion"), name);
  }
  assert.equal(toolKind("get_evolution_guide"), "read");
  assert.equal(toolKind("amend_clinical_review"), "clinical");
  const clinical = read("../lib/live-clinical.ts");
  assert.match(clinical, /amendClinicalReviewFunction, evolutionGuideFunction\]/);
  const panel = read("../components/gpt-live-panel.tsx");
  assert.match(panel, /item.name === "get_evolution_guide"/);
  assert.match(panel, /liveDictationBridge.amendReview/);
  const dictation = read("../components/clinical-dictation.tsx");
  assert.match(dictation, /next:"get_clinical_review_plan"/);
  assert.match(dictation, /amend:request=>voiceAmendRef.current\(request\)/);
  assert.equal((dictation.match(/transcript:transcript.trim\(\)/g) ?? []).length, 3, "el plan entrega el relato para poder corregirlo");
});

test("la corrección va a la misma revisión de la ficha y nunca abre otra", () => {
  const bridge = new LiveDictationBridge();
  assert.equal(bridge.amendReview({ patientId: 7, reviewId: "r1", transcript: "texto" }).updated, false, "sin revisor");
  const calls = [];
  bridge.register({ patientId: 7, isOpen: () => true, prepare: async () => ({}), amend: request => { calls.push(request); return { updated: true, reviewId: request.reviewId }; } });
  assert.equal(bridge.amendReview({ patientId: 8, reviewId: "r1", transcript: "texto" }).updated, false, "otra ficha");
  assert.equal(bridge.amendReview({ patientId: 7, reviewId: "r1", transcript: "   " }).updated, false, "vacío");
  assert.equal(bridge.amendReview({ patientId: 7, reviewId: "r1", transcript: "x".repeat(30001) }).updated, false, "demasiado largo");
  assert.deepEqual(bridge.amendReview({ patientId: 7, reviewId: "r1", transcript: "  pieza 3.6 resina mesio oclusal " }), { updated: true, reviewId: "r1" });
  assert.deepEqual(calls, [{ patientId: 7, reviewId: "r1", transcript: "pieza 3.6 resina mesio oclusal" }]);
});

test("mientras graba el micrófono de la evolución, Niza no escucha", () => {
  assert.equal(nizaMicOpen(false, false), true);
  assert.equal(nizaMicOpen(true, false), false);
  assert.equal(nizaMicOpen(false, true), false);
  assert.equal(nizaMicOpen(true, true), false);
  const target = new EventTarget();
  const seen = [];
  target.addEventListener(EVOLUTION_MIC_EVENT, event => seen.push(evolutionMicActive(event)));
  announceEvolutionMic(true, target);
  announceEvolutionMic(false, target);
  assert.deepEqual(seen, [true, false]);
  const dictation = read("../components/clinical-dictation.tsx");
  assert.match(dictation, /announceEvolutionMic\(true\);\n    return \(\) => announceEvolutionMic\(false\);/);
  const panel = read("../components/gpt-live-panel.tsx");
  assert.match(panel, /window.addEventListener\(EVOLUTION_MIC_EVENT/);
  assert.match(panel, /createHalfDuplex\(\(\) => applyMicGate\(\)\)/);
  assert.doesNotMatch(panel, /createHalfDuplex\(enabled =>/);
});

test("sin trámite: con el plan listo, una sola pregunta de guardar con los avisos dentro (pedido de Luis, 14-dic)", () => {
  assert.equal(evolutionSaveQuestion({ patientName: "Ana Prueba", clinicalDate: "2026-12-14" }), "¿Guardo la evolución de Ana Prueba, fecha 2026-12-14?");
  const withWarnings = evolutionSaveQuestion({ patientName: "Ana Prueba", clinicalDate: "2026-12-14", noteOnly: true, warnings: ["Aclaración pendiente: ¿la caries de la 3.6 es profunda?", "Hay contradicciones clínicas por resolver.", "x".repeat(300), "cuarto aviso"] });
  assert.match(withWarnings, /^Ojo: Aclaración pendiente: ¿la caries de la 3\.6 es profunda\?; Hay contradicciones/);
  assert.match(withWarnings, / y 1 más\. ¿Guardo la evolución de Ana Prueba, fecha 2026-12-14, solo la nota/);
  assert.ok(withWarnings.endsWith("?"), "la pregunta va al final: el sí es a guardar");
  assert.ok(withWarnings.length <= 400, "cabe entera en la pregunta hablada");
  const long = "Aclaración pendiente: " + "la superficie de la pieza no quedó clara en el relato dictado ".repeat(4);
  const fullName = "María Fernanda de los Ángeles González Pérez";
  const crowded = evolutionSaveQuestion({ patientName: fullName, clinicalDate: "2026-12-14", noteOnly: true, warnings: [long, long, long, long] });
  assert.ok(crowded.length <= 400, `cabe en 400 (${crowded.length})`);
  assert.ok(crowded.endsWith(`¿Guardo la evolución de ${fullName}, fecha 2026-12-14, solo la nota, sin aplicar el odontograma ni los diagnósticos propuestos?`), "nunca se recorta lo que se guarda ni la pregunta");
  assert.match(crowded, /^Ojo: .+ y \d más\. ¿Guardo/);
  const spoken = askVoiceConfirmation("save_clinical_review", { patientId: 1, reviewId: "r", revision: "v" }, crowded).question;
  assert.equal(spoken, crowded, "askVoiceConfirmation no la corta");
  for (const text of [EVOLUTION_ENGINE_INSTRUCTION, EVOLUTION_VOICE_INSTRUCTION, EVOLUTION_SAVE_OFFER_MESSAGE]) {
    assert.match(text, /Así quedó tu evolución/);
    assert.doesNotMatch(text, /pregunta (solo )?las dudas/);
  }
  assert.match(EVOLUTION_SAVE_OFFER_MESSAGE, /sin volver a preguntar/);
  assert.match(evolutionGuide().flow.join(" "), /saveOffer\.confirmationId/);
});

test("el «sí» a la pregunta del plan guarda de una vez, solo esa revisión exacta", () => {
  const args = { patientId: 7, reviewId: "r1", revision: "v1" };
  const offer = askVoiceConfirmation("save_clinical_review", args, evolutionSaveQuestion({ patientName: "Ana" }));
  assert.equal(takeVoiceConfirmation("save_clinical_review", { ...args, revision: "v2", confirmationId: offer.confirmationId }), false, "si cambió la propuesta, vuelve a preguntar");
  const again = askVoiceConfirmation("save_clinical_review", args, "¿Guardo?");
  assert.equal(takeVoiceConfirmation("save_clinical_review", { ...args, confirmationId: again.confirmationId }), true);
  assert.equal(takeVoiceConfirmation("save_clinical_review", { ...args, confirmationId: again.confirmationId }), false, "sirve una sola vez");
  const panel = read("../components/gpt-live-panel.tsx");
  assert.match(panel, /saveOffer:askVoiceConfirmation\("save_clinical_review",\{patientId,reviewId,revision:plan\.revision\},evolutionSaveQuestion\(plan\)\)/);
  assert.match(panel, /plan\.ready&&plan\.revision \?/, "solo se ofrece guardar con la revisión lista");
  assert.match(panel, /askVoiceConfirmation\(item\.name,callArgs,evolutionSaveQuestion\(plan\)\)/);
});
