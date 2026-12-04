import test from "node:test";
import assert from "node:assert/strict";
import { proposeFromTranscript } from "../lib/dictation/proposal.ts";
import { proposeChangesFromEvolution } from "../lib/evolution-changes.ts";

// Todas las frases son inventadas.
const chart = (teeth = {}) => ({ teeth, surfaces: {}, crowns: {}, extras: {}, missingReason: {} });
const write = (body, teeth) => proposeChangesFromEvolution(body, "2026-12-04", chart(teeth));
const dictate = async (transcript) => (await proposeFromTranscript({ transcript, chart: [] }, null, () => {}, { today: "2026-12-04" })).proposal;
const asksFace = (list) => list.some((text) => /Falta la (?:cara|superficie)/.test(text));

test("al guardar una nota escrita, la restauración, la provisoria y el sellante sin cara preguntan la cara", () => {
  for (const body of [
    "Se realiza restauración de resina compuesta en la pieza 2.2.",
    "Se realiza obturación provisoria con IRM en la pieza 4.7.",
    "Se realiza aplicación de sellante en las piezas 1.7 y 2.7.",
  ]) {
    const result = write(body);
    assert.equal(result.cards.length, 0, body);
    assert.ok(asksFace(result.notices), `${body} -> ${JSON.stringify(result.notices)}`);
  }
});

test("no pregunta la cara si está dicha, si es un plan o si es el sellado de una endodoncia", () => {
  for (const body of [
    "Se realiza obturación provisoria con IRM en la cara oclusal de la pieza 4.7.",
    "Se aplica sellante de fosas y fisuras en la pieza 1.6.",
    "Se planifica la aplicación de sellantes en las piezas 1.7 y 2.7.",
    "Se deja sello provisorio en la pieza 3.6 tras la conductometría.",
  ]) assert.ok(!asksFace(write(body).notices), `${body} -> ${JSON.stringify(write(body).notices)}`);
});

test("el dictado pregunta la cara de una obturación provisoria", async () => {
  assert.ok(asksFace((await dictate("Se realiza obturación provisoria con IRM en la pieza 4.7.")).clarifications));
});

test("tratamiento endodóntico sin etapa dicha: se ofrece «en proceso», sin marcar", async () => {
  for (const body of [
    "Se realiza tratamiento endodóntico en la pieza 1.2.",
    "Se realiza retratamiento endodóntico de la pieza 1.6.",
    "Se realiza endodoncia en la pieza 3.6.",
  ]) {
    const [card] = write(body).cards;
    assert.equal(card?.lines[0].after, "Endodoncia en proceso", body);
    assert.equal(card.review, true, body);
  }
  const [item] = (await dictate("Se realiza tratamiento endodóntico en la pieza 1.2.")).odontogram;
  assert.ok(item?.advisory);
});

test("no ofrece endodoncia si se niega, se planifica o la pieza ya la tiene o tiene corona", () => {
  assert.equal(write("No se realiza tratamiento endodóntico en la pieza 1.2.").cards.length, 0);
  assert.equal(write("Se planifica realizar tratamiento endodóntico en la pieza 1.2.").cards.length, 0);
  for (const status of ["Endodoncia terminada", "Corona", "Ausente"]) {
    assert.equal(write("Se realiza tratamiento endodóntico en la pieza 1.2.", { 12: status }).cards.length, 0, status);
  }
});

test("obturación con gutapercha: endodoncia terminada", () => {
  const [card] = write("Se realiza obturación con gutapercha en la pieza 1.2.").cards;
  assert.equal(card?.lines[0].after, "Endodoncia terminada");
});

test("una pieza no queda a la vez en proceso y terminada", () => {
  for (const [body, expected] of [
    ["Se realiza trepanación endodóntica en la pieza 1.2. Se realiza obturación con gutapercha en la pieza 1.2.", "Endodoncia terminada"],
    ["Se realiza tratamiento endodóntico en la pieza 1.2. Se realiza obturación con gutapercha en la pieza 1.2.", "Endodoncia terminada"],
    ["Se realiza tratamiento endodóntico en la pieza 1.2. Se deja medicación intraconducto en la pieza 1.2.", "Endodoncia en proceso"],
  ]) {
    const [card] = write(body).cards;
    assert.deepEqual(card?.lines.map((line) => line.after), [expected], body);
    assert.equal(card.review, false, body);
  }
});

test("la obturación con gutapercha planificada o la desobturación no dan la endodoncia por terminada", () => {
  for (const body of [
    "Se planifica la obturación con gutapercha en la pieza 1.2.",
    "En la próxima sesión se realizará la obturación con gutapercha en la pieza 1.2.",
    "Se realiza desobturación con gutapercha parcial en la pieza 1.2.",
  ]) assert.ok(!write(body).cards.some((card) => card.lines.some((line) => line.after === "Endodoncia terminada") && !card.review), body);
});

test("no pregunta la cara por líneas de arancel, diagnóstico, examen ni por hallazgos", () => {
  const body = "Examen\nSe observa caries radicular en la pieza 1.5.\n\nPrestaciones (arancel)\n5005024 · Reconstrucción dentinaria con resina compuesta (FDI 3.7)";
  assert.ok(!asksFace(write(body).notices), JSON.stringify(write(body).notices));
});
