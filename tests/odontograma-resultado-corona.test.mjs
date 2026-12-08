import test from "node:test";
import assert from "node:assert/strict";
import { proposeFromTranscript, planChartWrites } from "../lib/dictation/proposal.ts";
import { cardsFromChanges } from "../lib/evolution-changes.ts";

// El odontograma muestra cómo terminó la pieza: con corona cementada hoy, no las caries que había debajo.
const empty = { teeth: {}, surfaces: {}, missingReason: {} };
const run = async (transcript) => (await proposeFromTranscript({ transcript, chart: [] }, null, () => {}, { sensitivity: "basic" })).proposal;
const P = "Pieza 1.4 con caries oclusal, mesial, vestibular y distal. ";

for (const line of [
  "Se elimina caries, tallado para corona, escaneo y se cementa corona de zirconio CAD CAM en la pieza 1.4.",
  "Tallado para corona y se cementa corona de zirconio pieza 1.4.",
  "Se cementa corona de zirconio en la pieza 1.4.",
]) {
  test(`Queda solo la corona: ${line}`, async () => {
    const proposal = await run(P + line);
    const writes = planChartWrites(1, empty, empty, proposal.odontogram);
    assert.ok(writes.some((action) => action.action === "setToothStatus" && action.status === "Corona"));
    assert.ok(!writes.some((action) => action.action === "setToothSurface"));
    const [card] = cardsFromChanges(proposal.odontogram, empty);
    assert.deepEqual(card.lines.map((item) => item.after), ["Corona de zirconio"]);
    assert.ok(proposal.diagnoses.some((item) => item.tooth === 14), "la caries sigue como diagnóstico");
  });
}

for (const line of [
  "Tallado y escaneo para corona de zirconio pieza 1.4.",
  "Se instala corona provisoria de PMMA en la pieza 1.4.",
  "Tallado para corona, se cementa corona en la próxima cita pieza 1.4.",
  "No se cementa la corona pieza 1.4.",
]) {
  test(`Sin corona definitiva puesta, las caries no se tocan: ${line}`, async () => {
    const proposal = await run(P + line);
    const writes = planChartWrites(1, empty, empty, proposal.odontogram);
    assert.ok(!writes.some((action) => action.status === "Corona"));
    assert.equal(writes.filter((action) => action.action === "setToothSurface").length, 4);
  });
}

// Casos de la segunda revisión: ante la duda, las caras se conservan.
const C = "Pieza 1.4 con caries oclusal y distal. ";
const faces = (proposal, tooth) => planChartWrites(1, empty, empty, proposal.odontogram).filter((action) => action.action === "setToothSurface" && action.tooth === tooth).map((action) => action.surface);
for (const line of [
  "Se cementa corona de zirconio en la pieza 1.4. Luego se detecta caries cervical vestibular en la pieza 1.4.",
  "Se cementa corona en pieza 1.4. Pieza 1.4 con caries distal recurrente bajo la corona.",
  "Pieza 1.4: mañana se cementa corona.", "Pieza 1.4: se cementa corona el lunes.", "Pieza 1.4: en un mes se instala corona.", "Pieza 1.4: después se cementa corona.",
  "Pieza 1.4: se cementa corona al terminar la endodoncia.", "Se instala corona de acrílico transitoria en pieza 1.4.", "Se cementa corona antigua desalojada en la pieza 1.4.",
  "Pieza 1.4: se cementa corona en otro centro hace años.", "El 2020 se instala corona en pieza 1.4.", "Se cementa corona parcial en pieza 1.4.", "¿Se cementa corona en pieza 1.4? Se decide postergar.", "Pieza 1.4: todavía no. Se cementa corona.",
]) {
  test(`No esconde las caries: ${line}`, async () => {
    const written = faces(await run(C + line), 14);
    assert.ok(written.includes("O") && written.includes("D"), JSON.stringify(written));
  });
}

test("La corona de una pieza no esconde las caries de otra nombrada en la misma frase", async () => {
  const proposal = await run("Pieza 1.5 con caries oclusal y distal. Se cementa corona en 1.4 y control de 1.5.");
  assert.deepEqual(faces(proposal, 15).sort(), ["D", "O"]);
});

test("«Sin molestias» no impide mostrar la corona terminada", async () => {
  const proposal = await run(C + "Se talla la pieza 1.4 y se cementa la corona definitiva sin molestias.");
  assert.deepEqual(faces(proposal, 14), []);
});
