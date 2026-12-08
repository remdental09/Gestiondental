import test from "node:test";
import assert from "node:assert/strict";
import { withoutRepeatedSentences } from "../lib/dictation/clinical-writing.ts";
import { proposeFromTranscript } from "../lib/dictation/proposal.ts";

// En notas reales quedó la misma acción dos veces con otras palabras («Se realiza odontosección y extracción dentaria
// para implante inmediato…» y luego «Se realiza extracción dentaria para implante inmediato.»), lo planificado repetido
// dentro de los procedimientos y restos ya dichos en «Pendiente de aclarar». Textos ficticios.

test("quita la frase que repite parte de otra de la misma sección y deja la más completa", () => {
  const body = "Procedimientos realizados\nSe realiza odontosección y extracción dentaria de la pieza 3.6 para implante inmediato. Se instala un implante y se sutura con Vicryl.\nSe realiza extracción dentaria de la pieza 3.6 para implante inmediato.";
  assert.equal(withoutRepeatedSentences(body), "Procedimientos realizados\nSe realiza odontosección y extracción dentaria de la pieza 3.6 para implante inmediato. Se instala un implante y se sutura con Vicryl.");
});

test("dos redacciones equivalentes: queda la primera", () => {
  const body = "Procedimientos realizados\nSe entrega plano inferior y se controla la oclusión.\nSe realiza entrega de plano inferior y control de la oclusión.";
  assert.equal(withoutRepeatedSentences(body), "Procedimientos realizados\nSe entrega plano inferior y se controla la oclusión.");
});

test("no quita frases que aportan otra pieza, otro número, otra cara o una negación", () => {
  for (const body of [
    "Procedimientos realizados\nSe realiza resina en la pieza 1.6, cara oclusal.\nSe realiza resina en la pieza 2.6, cara oclusal.",
    "Procedimientos realizados\nSe administra anestesia, un tubo.\nSe administra anestesia, dos tubos.",
    "Procedimientos realizados\nSe realiza resina en la pieza 1.6 cara oclusal.\nSe realiza resina en la pieza 1.6 cara distal.",
    "Procedimientos realizados\nSe administra anestesia infiltrativa.\nNo se administra anestesia infiltrativa.",
    "Examen\nSe toma radiografía bitewing.\n\nProcedimientos realizados\nSe toma radiografía bitewing.",
  ]) assert.equal(withoutRepeatedSentences(body), body, body);
});

test("lo planificado dentro de «Procedimientos» que ya está en el plan se quita; lo realizado no", () => {
  const body = "Procedimientos realizados\nSe realiza alargamiento con composite en las piezas 1.2, 1.1 y 2.1. Posteriormente, se planifica realizar el tallado y las coronas definitivas.\n\nPlan de tratamiento\nSe planifica tallar las piezas 1.2, 1.1 y 2.1 y realizar coronas definitivas.";
  assert.equal(withoutRepeatedSentences(body), "Procedimientos realizados\nSe realiza alargamiento con composite en las piezas 1.2, 1.1 y 2.1.\n\nPlan de tratamiento\nSe planifica tallar las piezas 1.2, 1.1 y 2.1 y realizar coronas definitivas.");
});

test("un resto en «Pendiente de aclarar» ya dicho en la nota se quita, y la sección vacía desaparece", () => {
  const body = "Procedimientos realizados\nSe realiza remoción de caries en la pieza 2.7 y se deja IRM.\n\nPendiente de aclarar\nPieza 2.7 remoción de caries y se deja IRM.";
  assert.equal(withoutRepeatedSentences(body), "Procedimientos realizados\nSe realiza remoción de caries en la pieza 2.7 y se deja IRM.");
});

test("las secciones estructuradas (odontograma, CIE-11, arancel) no se tocan", () => {
  const body = "Procedimientos realizados\nSe realiza resina en la pieza 1.6 cara oclusal.\n\nExamen (odontograma)\nFDI 1.6 (Chile 3): obturación oclusal (Resina compuesta).\nFDI 1.6 (Chile 3): obturación oclusal (Resina compuesta).";
  assert.equal(withoutRepeatedSentences(body), body);
});

test("dictado que repite lo mismo con otras palabras: la nota lo dice una vez", async () => {
  for (const [dictado, una] of [
    ["Se entrega plano inferior y se controla la oclusión. Se realiza entrega de plano inferior y control de la oclusión.", /plano inferior/g],
    ["Pieza 2.7 remoción de caries y se deja IRM. Se realiza remoción de caries en la pieza 2.7 y se deja IRM.", /IRM/g],
    ["Se realiza alargamiento con composite en piezas 1.2, 1.1 y 2.1. Posteriormente se planifica tallado y coronas definitivas. Plan: tallar 1.2, 1.1 y 2.1 y coronas definitivas.", /coronas definitivas/g],
  ]) {
    const { proposal } = await proposeFromTranscript({ transcript: dictado, chart: [] }, null, () => {}, { today: "2026-12-06" });
    const body = (proposal.evolution?.body ?? "").split("\n\nPrestaciones")[0].split("\n\nDiagnósticos (CIE-11)")[0];
    assert.equal(body.match(una)?.length, 1, body);
  }
});
