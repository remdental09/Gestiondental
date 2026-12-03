import test from "node:test";
import assert from "node:assert/strict";
import { structureTranscript, validateAiExtraction, mergeProposals } from "../lib/dictation/proposal.ts";

// Dictado ficticio: incrustación recementada y, aparte, recesión vestibular en la misma pieza.
const DICTADO = "Paciente llega con desalojo de incrustación de pieza 19. Tener presente que la incrustación es ocluso mesial. No hay dolor, a pesar de que la pieza 19 tiene una recesión vestibular. Por lo demás se hizo la cementación con cemento de resina y con adhesivo en la incrustación y adhesivo en la superficie dentinaria.";
const faces = (items) => items.filter((i) => i.kind === "surface").map((i) => `${i.tooth}:${i.surface}:${i.finding.condition}`).sort();

test("las caras son las de la incrustación: ni vestibular por la recesión ni obturación por el cemento", () => {
  assert.deepEqual(faces(structureTranscript(DICTADO).odontogram), ["46:M:other_restoration", "46:O:other_restoration"]);
});

test("solo desalojo, o cementación pendiente, no marca nada", () => {
  assert.deepEqual(faces(structureTranscript("Desalojo de incrustación ocluso mesial de la pieza 19. Recesión vestibular.").odontogram), []);
  assert.deepEqual(faces(structureTranscript("Pieza 19: incrustación ocluso mesial, queda pendiente la cementación.").odontogram), []);
});

test("la misma cementación redactada dos veces queda una sola vez", () => {
  const texto = "Se realiza cementación de la incrustación en la pieza 19 con cemento de resina, aplicando adhesivo en la incrustación y en la superficie dentinaria.";
  const repetido = "Se realiza cementación de la incrustación oclusomesial de la pieza 19 con cemento de resina y adhesivo en la incrustación y en la superficie dentinaria.";
  const ai = validateAiExtraction({
    nota: { examen: "La incrustación corresponde a las caras oclusal y mesial.", procedimientos: texto },
    procedimientos: [{ texto: repetido, evidencia: "se hizo la cementación con cemento de resina y con adhesivo en la incrustación y adhesivo en la superficie dentinaria" }],
  }, DICTADO);
  const body = mergeProposals(ai, structureTranscript(DICTADO), DICTADO).evolution.body;
  assert.equal(body.match(/Se realiza cementación/g).length, 1, body);
});

const reglas = (t) => faces(structureTranscript(t).odontogram);
const OM = ["46:M:other_restoration", "46:O:other_restoration"];

test("sin cementación hecha hoy no se marca la incrustación", () => {
  for (const t of [
    "Plan: cementación de incrustación ocluso mesial en la pieza 19.",
    "Pieza 19 incrustación ocluso mesial, sin cementación.",
    "Pieza 19 incrustación ocluso mesial lista para cementación.",
    "La incrustación ocluso mesial de la pieza 19 se había cementado hace dos años.",
    "Paciente refiere que la incrustación de la pieza 19 fue cementada hace dos años en oclusal.",
    "Se desalojó la incrustación ocluso mesial cementada de la pieza 19.",
    "Se cementará la incrustación ocluso mesial en la pieza 19.",
  ]) assert.deepEqual(reglas(t), [], t);
});

test("cementación de hoy, con otras cosas en la frase o material sin la palabra cemento", () => {
  for (const t of [
    "Se cementa incrustación ocluso mesial en la pieza 19, queda pendiente control.",
    "Se retira provisorio y se cementa incrustación ocluso mesial en la pieza 19.",
    "Cementamos la incrustación ocluso mesial de la pieza 19.",
    "Se cementa incrustación ocluso mesial en la pieza 19 con ionómero de vidrio.",
    "Se cementa incrustación ocluso mesial en la pieza 19 con resina dual.",
    "Se cementa incrustación ocluso mesial en la pieza 19 con recesión vestibular.",
  ]) assert.deepEqual(reglas(t), OM, t);
});

test("las caras de otra incrustación o de otra pieza no se mezclan", () => {
  assert.deepEqual(reglas("Pieza 19. La incrustación es ocluso mesial. Pieza 30. La incrustación es distal. Se cementa la incrustación de la pieza 19."), OM);
  assert.deepEqual(reglas("Se cementa la incrustación de la pieza 19. La otra incrustación, la distal, queda sin cambios."), []);
  assert.ok(!reglas("Se cementan incrustación ocluso mesial en la pieza 19 e incrustación ocluso distal en la pieza 30.").includes("46:D:other_restoration"));
});

test("obturaciones reales con retracción, recesión tratada o cemento de ionómero siguen marcándose", () => {
  for (const t of [
    "Previa retracción gingival se realiza resina vestibular en la pieza 19.",
    "Se obtura la recesión vestibular de la pieza 19 con ionómero de vidrio.",
    "Se realiza resina en la recesión vestibular de la pieza 19.",
  ]) assert.deepEqual(reglas(t), ["46:V:restored"], t);
  assert.deepEqual(reglas("Pieza 19 oclusal se obtura con cemento de ionómero de vidrio."), ["46:O:restored"]);
});

test("la IA no marca una incrustación que quedó sin cementar", () => {
  const t = "La incrustación es ocluso mesial. Desalojo de la incrustación de la pieza 19, queda sin cementar.";
  const ai = validateAiExtraction({ nota: {}, hallazgos: [{ pieza: "19", tipo: "superficie", condicion: "otra_restauracion", caras: ["O", "M"], evidencia: "Desalojo de la incrustación de la pieza 19, queda sin cementar" }] }, t);
  assert.deepEqual(faces(ai.odontogram), []);
});

test("un procedimiento distinto nunca se descarta por parecido", () => {
  const base = "Se realiza restauración oclusal en la pieza 16 con aislación absoluta, grabado ácido, adhesivo universal y ";
  for (const [uno, otro] of [
    [`${base}resina color A3.`, `${base}resina color B3.`],
    [`${base}resina fluida.`, `${base}amalgama.`],
    ["Se realiza exodoncia de la pieza 16 con curetaje alveolar y sutura.", "Se realiza exodoncia de la pieza 16 con curetaje alveolar y sin sutura."],
    ["Se realiza resina mesial en la pieza 16 con adhesivo.", "Se realiza resina distal en la pieza 16 con adhesivo."],
    ["Se realiza cementación de la incrustación en la pieza 19 con cemento de resina.", "Se realiza cementación de la corona en la pieza 19 con cemento de resina."],
  ]) {
    const dictado = `Pieza 16 caries distal. ${uno} ${otro}`;
    const ai = validateAiExtraction({ nota: { examen: "Caries distal.", procedimientos: uno }, procedimientos: [{ texto: otro, evidencia: otro.slice(0, -1) }] }, dictado);
    const body = mergeProposals(ai, structureTranscript(dictado), dictado).evolution.body;
    assert.ok(body.includes(otro), `${otro}\n${body}`);
  }
});
