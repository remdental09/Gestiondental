import test from "node:test";
import assert from "node:assert/strict";
import { proposeFromTranscript } from "../lib/dictation/proposal.ts";

// Resina hecha hoy y dictada sin cara («se realiza resina en la 2.2»): antes no quedaba nada. Ahora la pieza queda como
// obturación incompleta (sin cara), se pregunta la cara, y la prestación de una cara se propone desmarcada. Una
// «Aclaración: 2.2 vestibular» la completa. Dictados ficticios.
const propose = async (transcript, model = null) => (await proposeFromTranscript({ transcript, chart: [] }, model, () => {}, { today: "2026-12-06" })).proposal;
const faceless = (proposal) => (proposal.incomplete ?? []).filter((item) => item.kind === "surface" && !item.surface && item.finding?.condition === "restored").map((item) => item.tooth);
const marked = (proposal) => proposal.odontogram.filter((item) => !item.advisory && !item.conflict && item.kind === "surface").map((item) => `${item.tooth} ${item.surface} ${item.finding?.condition}`);
const prest = (proposal) => (proposal.prestaciones ?? []).map((item) => `${item.code}@${item.tooth}${item.advisory ? "?" : ""}`);

const iaCon = (dictado, hallazgos) => ({
  id: "mock", model: "mock",
  async complete() {
    return JSON.stringify({
      nota: { motivo: "", anamnesis: "", alergias: "", medicamentos: "", examen: "", diagnostico: "", procedimientos: dictado, plan: "", indicaciones: "", presupuesto: "" },
      hallazgos: hallazgos.map(([pieza, caras]) => ({ pieza, sistema: "fdi", tipo: "superficie", condicion: "obturacion", estado: "", caras, profundidad: "", material: "", color: "", evidencia: dictado })),
      procedimientos: [], presupuesto: [], ficha: [], texto_corregido: dictado, periodonto: [], pagos: [], citas: [], diagnosticos: [], diagnosticos_sugeridos: [], dudas: [], actos: [], lista_clinica: [],
    });
  },
});

test("resina sin cara: queda incompleta, pregunta la cara y propone la prestación desmarcada", async () => {
  const proposal = await propose("Se realiza restauración con resina compuesta en pieza 2.2.");
  assert.deepEqual(faceless(proposal), [22]);
  assert.deepEqual(marked(proposal), []);
  assert.ok(proposal.clarifications.some((note) => /Cara no dictada: la obturación de FDI 2\.2/.test(note)), proposal.clarifications.join(" | "));
  assert.ok(!proposal.clarifications.some((note) => /Falta la superficie/.test(note)));
  assert.deepEqual(prest(proposal), ["5005005@22?"]);
});

test("resina sin cara en dos piezas y en presente («se restauran»)", async () => {
  const proposal = await propose("Se restauran con resina las piezas 3.5 y 3.1.");
  assert.deepEqual(faceless(proposal).sort(), [31, 35]);
  assert.deepEqual(prest(proposal).sort(), ["5005005@31?", "5005017@35?"]);
});

test("una pieza con cara y otra sin cara en la misma frase", async () => {
  const proposal = await propose("Se realiza resina en pieza 1.4 cara oclusal y resina en pieza 1.7.");
  assert.deepEqual(marked(proposal), ["14 O restored"]);
  assert.deepEqual(faceless(proposal), [17]);
  assert.ok(prest(proposal).includes("5005017@14"));
  assert.ok(prest(proposal).includes("5005017@17?"));
});

for (const aclaracion of ["Aclaración: 2.2 vestibular.", "Aclaración: pieza 2.2 cara vestibular.", "Aclaración: la resina de la 2.2 fue vestibular."]) {
  test(`«${aclaracion}» completa la resina sin cara`, async () => {
    const proposal = await propose(`Se realiza resina en pieza 2.2. ${aclaracion}`);
    assert.deepEqual(marked(proposal), ["22 V restored"]);
    assert.deepEqual(faceless(proposal), []);
    assert.ok(!proposal.clarifications.some((note) => /Cara no dictada/.test(note)));
    assert.deepEqual(prest(proposal), ["5005005@22"]);
  });
}

test("resina sin cara del examen o planificada: no queda como obturación de hoy", async () => {
  for (const dictado of ["Pieza 1.2 con resina antigua en buen estado.", "Plan: resina en pieza 2.4."]) {
    const proposal = await propose(dictado);
    assert.deepEqual(faceless(proposal), [], dictado);
    assert.deepEqual(prest(proposal), [], dictado);
  }
});

test("con IA: la cara que la IA inventa no se marca; la obturación queda incompleta", async () => {
  const dictado = "Se realiza restauración con resina compuesta en pieza 2.2.";
  for (const caras of [[], ["V"]]) {
    const proposal = await propose(dictado, iaCon(dictado, [["2.2", caras]]));
    assert.deepEqual(marked(proposal), [], JSON.stringify(caras));
    assert.deepEqual(faceless(proposal), [22], JSON.stringify(caras));
  }
});
