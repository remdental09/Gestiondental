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
