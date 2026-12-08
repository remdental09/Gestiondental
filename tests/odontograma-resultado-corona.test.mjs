import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { proposeFromTranscript, planChartWrites } from "../lib/dictation/proposal.ts";
import { cardsFromChanges, proposeChangesFromEvolution, applyAcceptedChanges } from "../lib/evolution-changes.ts";
import { calculateCariesExperience, copEvolution } from "../app/odontogram-index.ts";

// El odontograma muestra cómo terminó la pieza: con corona cementada hoy, no las caries que había debajo.
const empty = { teeth: {}, surfaces: {}, missingReason: {} };
// Caras que quedan dibujadas tras aplicar las escrituras en orden (la corona de hoy limpia las anteriores).
const drawn = (writes, tooth, before = []) => {
  const set = new Set(before);
  for (const action of writes.filter((item) => item.tooth === tooth)) {
    if (action.action === "setToothSurface") set.add(action.surface);
    if (action.clearSurfaces) set.clear();
  }
  return [...set];
};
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
    assert.deepEqual(drawn(writes, 14), [], "no queda ninguna cara dibujada");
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
const faces = (proposal, tooth) => drawn(planChartWrites(1, empty, empty, proposal.odontogram), tooth);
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

const old = { teeth: {}, surfaces: { 14: { O: { condition: "caries" }, D: { condition: "caries" } } }, missingReason: {} };

test("La caries de una sesión anterior sale del dibujo al cementar hoy la corona", async () => {
  const proposal = await run("Se cementa corona de zirconio en la pieza 1.4.");
  const writes = planChartWrites(1, old, old, proposal.odontogram);
  assert.deepEqual(drawn(writes, 14, ["O", "D"]), []);
  assert.ok(writes.some((action) => action.status === "Corona" && action.clearSurfaces));
  assert.match(cardsFromChanges(proposal.odontogram, old)[0].note, /quedan en la historia de la pieza/);
});

test("Lo visto hoy bajo la corona queda anotado en la historia antes de cubrirlo", async () => {
  const writes = planChartWrites(1, empty, empty, (await run(P + "Se cementa corona de zirconio en la pieza 1.4.")).odontogram);
  const crown = writes.findIndex((action) => action.clearSurfaces);
  assert.equal(writes.slice(0, crown).filter((action) => action.action === "setToothSurface").length, 4);
});

test("Una corona planificada o transitoria no borra las caras anteriores", async () => {
  for (const line of ["Pieza 1.4: mañana se cementa corona.", "Se instala corona de acrílico transitoria en pieza 1.4."]) {
    const writes = planChartWrites(1, old, old, (await run(line)).odontogram);
    assert.ok(!writes.some((action) => action.clearSurfaces), line);
  }
});

test("El servidor limpia las caras en el cambio de estado que usa el dictado", () => {
  const route = readFileSync(new URL("../app/api/clinical/route.ts", import.meta.url), "utf8");
  const handler = route.slice(route.indexOf('if (action === "setToothStatus") {'), route.indexOf('if (action === "removeToothLesion") {'));
  assert.match(handler, /input\.clearSurfaces === true && effective === "Corona"[\s\S]{0,500}delete data\.surfaces\[tooth\]/);
  assert.ok(handler.indexOf("toothHistorySnapshot") < handler.indexOf("delete data.surfaces"), "primero se guarda cómo estaba");
});

test("El COP-D no baja cuando la corona cubre una caries", () => {
  const before = { status: "Sin hallazgos", surfaces: { O: { condition: "caries" } } };
  const after = { status: "Corona", surfaces: {} };
  const history = [
    { id: "a", tooth: 14, recordedAt: "2026-11-01T12:00:00Z", clinicalDate: "2026-11-01", eventType: "surface", before: { status: "Sin hallazgos", surfaces: {} }, after: before },
    { id: "b", tooth: 14, recordedAt: "2026-12-08T12:00:00Z", clinicalDate: "2026-12-08", eventType: "status", before, after },
  ];
  const data = { teeth: { 14: "Corona" }, surfaces: {}, missingReason: {}, crowns: {}, history };
  assert.equal(calculateCariesExperience([14], data).total, 1);
  assert.deepEqual(copEvolution([14], history).map((point) => point.total), [1, 1]);
  assert.equal(calculateCariesExperience([14], { ...data, history: [] }).total, 0, "una corona sin caries previa sigue sin contar");
});

test("En la evolución escrita a mano la corona que cubre una caries anterior se ofrece", () => {
  const { items } = proposeChangesFromEvolution("Se cementa corona de zirconio en la pieza 1.4.", "2026-12-08", old, [14]);
  assert.ok(items.some((item) => item.coversFaces));
});

test("El reintento no redibuja lo cubierto y la fecha pasada no borra lo posterior", () => {
  const route = readFileSync(new URL("../app/api/clinical/route.ts", import.meta.url), "utf8");
  assert.match(route, /input\.underCrown === true[\s\S]{0,400}chart\.teeth\[tooth\] === "Corona"\) return/);
  assert.match(route, /event\.eventType === "surface" && \(event\.clinicalDate \?\? ""\) > \(historyMeta\.clinicalDate/);
});

test("Escrita a mano: aunque la proyección ya puso la corona, las caras salen del dibujo", async () => {
  const { items } = proposeChangesFromEvolution("Se cementa corona de zirconio en la pieza 1.4.", "2026-12-08", old, [14]);
  const sent = [];
  const result = await applyAcceptedChanges({ patientId: 1, noteId: 5, projectedTeeth: [14], shown: old, chart: { ...old, teeth: { 14: "Corona" } }, accepted: items, save: async (action) => { sent.push(action); return {}; } });
  assert.deepEqual(result.pending, []);
  assert.ok(sent.some((action) => action.clearSurfaces));
});

test("Si las caras cambiaron mientras se revisaba, no se pisan", async () => {
  const { items } = proposeChangesFromEvolution("Se cementa corona de zirconio en la pieza 1.4.", "2026-12-08", old, [14]);
  const sent = [];
  const result = await applyAcceptedChanges({ patientId: 1, noteId: 5, projectedTeeth: [14], shown: old, chart: { teeth: { 14: "Corona" }, surfaces: { 14: { V: { condition: "caries" } } }, missingReason: {} }, accepted: items, save: async (action) => { sent.push(action); return {}; } });
  assert.equal(sent.length, 0);
  assert.equal(result.pending.length, 1);
});
