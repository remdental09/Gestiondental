import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { proposeFromTranscript, planChartWrites } from "../lib/dictation/proposal.ts";
import { cardsFromChanges, withCrownMaterials, CROWN_MATERIAL_CHOICES, proposeChangesFromEvolution, applyAcceptedChanges } from "../lib/evolution-changes.ts";

const empty = { teeth: {}, surfaces: {}, missingReason: {} };
const run = async (transcript) => (await proposeFromTranscript({ transcript, chart: [] }, null, () => {}, { sensitivity: "basic" })).proposal;
const crown = (proposal) => proposal.odontogram.find((item) => item.kind === "crown");

test("Corona sin material: la hoja lo pregunta y lo elegido se guarda", async () => {
  const { odontogram } = await run("Se cementa corona en la pieza 1.4.");
  const [card] = cardsFromChanges(odontogram, empty);
  assert.equal(card.askMaterial, true);
  const writes = planChartWrites(1, empty, empty, withCrownMaterials(odontogram, { 14: "PMMA" }));
  assert.ok(writes.some((action) => action.action === "setCrownDetails" && action.material === "PMMA"));
  assert.ok(!planChartWrites(1, empty, empty, withCrownMaterials(odontogram, {})).some((action) => action.action === "setCrownDetails"), "sin elegir, no se inventa");
});

test("Si el material se dictó o ya está en la ficha, no se pregunta ni se pisa", async () => {
  const proposal = await run("Se cementa corona de disilicato de litio en la pieza 1.4.");
  assert.equal(cardsFromChanges(proposal.odontogram, empty)[0].askMaterial, undefined);
  assert.equal(crown({ odontogram: withCrownMaterials(proposal.odontogram, { 14: "Zirconio" }) }).material, "Disilicato");
  const bare = await run("Se cementa corona en la pieza 1.4.");
  assert.equal(cardsFromChanges(bare.odontogram, { ...empty, crowns: { 14: { material: "Zirconio" } } })[0].askMaterial, undefined);
});

test("PMMA y metal porcelana se reconocen, y el cobro corresponde al material", async () => {
  const pmma = await run("Se cementa corona de PMMA en la pieza 1.4.");
  assert.equal(crown(pmma).material, "PMMA");
  assert.ok(pmma.prestaciones.some((item) => item.code === "5007005"), JSON.stringify(pmma.prestaciones));
  const metal = await run("Se cementa corona metal porcelana en la pieza 1.4.");
  assert.equal(crown(metal).material, "Metal cerámica");
  assert.ok(metal.prestaciones.some((item) => item.code === "5007002"), JSON.stringify(metal.prestaciones));
  assert.ok(!metal.prestaciones.some((item) => item.code === "5007041"));
});

test("Todos los materiales que se ofrecen los acepta el servidor", () => {
  const route = readFileSync(new URL("../app/api/clinical/route.ts", import.meta.url), "utf8").replace(/\s+/g, "");
  const list = JSON.stringify(CROWN_MATERIAL_CHOICES.map(([value]) => value)).replace(/\s+/g, "");
  assert.equal(route.split(list).length - 1, 2);
});

test("En la evolución escrita también se pregunta, aunque la corona ya la ponga la proyección", async () => {
  for (const [body, status] of [["Se cementa corona en la pieza 1.4 con ionómero de vidrio.", "Corona"], ["Se instala corona sobre implante en la pieza 1.4.", "Implante"]]) {
    const shown = status === "Implante" ? { ...empty, teeth: { 14: "Implante" } } : empty;
    const { items, cards } = proposeChangesFromEvolution(body, "2026-12-08", shown, [14]);
    assert.ok(cards.some((card) => card.askMaterial), body);
    const sent = [];
    const result = await applyAcceptedChanges({ patientId: 1, noteId: 3, projectedTeeth: [14], shown, chart: { ...empty, teeth: { 14: status } }, accepted: withCrownMaterials(items, { 14: "Zirconio" }), save: async (action) => { sent.push(action); return {}; } });
    assert.deepEqual(result.pending, [], body);
    assert.ok(sent.some((action) => action.material === "Zirconio"), body);
  }
});

test("El provisorio de PMMA que se retira no cambia el cobro de la corona definitiva", async () => {
  const zirconia = await run("Se cementa corona de zirconio en la pieza 1.4. Se retira provisorio de PMMA.");
  assert.ok(zirconia.prestaciones.some((item) => item.code === "5007041" && !item.advisory), JSON.stringify(zirconia.prestaciones));
  const unknown = await run("Se cementa corona en pieza 1.4; el provisorio era de PMMA.");
  assert.ok(!unknown.prestaciones.some((item) => item.code === "5007005"), JSON.stringify(unknown.prestaciones));
  const pmma = await run("Se cementa corona de PMMA en la pieza 1.4.");
  assert.ok(pmma.prestaciones.find((item) => item.code === "5007005")?.advisory);
});

test("Corona provisional, temporal o transitoria no se marca como definitiva", async () => {
  for (const kind of ["provisional", "temporal", "transitoria"]) {
    assert.equal(crown(await run(`Se instala corona ${kind} de PMMA en la pieza 1.4.`)), undefined, kind);
  }
});

test("«metal porcelana» escrito a mano conserva el material", async () => {
  const { cementedCrownFromEvolution } = await import("../app/crown-evidence.ts");
  assert.equal(cementedCrownFromEvolution("Se cementa corona metal-porcelana en la pieza FDI 14.")?.material, "Metal cerámica");
});

test("El provisorio que se retira no define el material ni borra la corona definitiva", async () => {
  const { cementedCrownFromEvolution } = await import("../app/crown-evidence.ts");
  for (const text of [
    "Se cementa corona definitiva en la pieza 1.4. El provisorio que se retiró era de PMMA.",
    "Se retira corona temporal de PMMA. Se cementa corona en la pieza 1.4.",
    "Se retira PMMA y se cementa corona en la pieza 1.4.",
    "Se retira corona de PMMA y se cementa corona definitiva en la pieza 1.4.",
    "Se cementa corona en la pieza 1.4. Se retira provisorio, que era de PMMA.",
  ]) {
    assert.notEqual(cementedCrownFromEvolution(text.replace("1.4", "14").replace("pieza 14", "pieza FDI 14"))?.material, "PMMA", text);
    const result = await run(text);
    assert.notEqual(crown(result)?.material, "PMMA", text);
    assert.ok(!result.prestaciones.some((item) => item.code === "5007005"), text);
  }
  for (const text of ["Se cementa corona de zirconio en la pieza 1.4 con cemento provisional.", "Se cementa corona en la pieza 1.4 por dolor transitorio."]) {
    assert.ok(crown(await run(text)), text);
  }
});

test("La corona provisional escrita a mano tampoco la pone la proyección", async () => {
  const { cementedCrownFromEvolution } = await import("../app/crown-evidence.ts");
  for (const text of ["Se instala corona provisional de PMMA en la pieza 1.4.", "Se instala corona temporal de PMMA en la pieza 1.4.", "Se cementa corona de PMMA provisional en la pieza 1.4."]) {
    assert.equal(cementedCrownFromEvolution(text), null, text);
  }
});

test("Sin proyección, una corona puesta en otra sesión no se pisa", async () => {
  const { items } = proposeChangesFromEvolution("Corona en la pieza 1.4.", "2026-12-08", empty, []);
  const sent = [];
  const result = await applyAcceptedChanges({ patientId: 1, noteId: 4, projectedTeeth: [], shown: empty, chart: { ...empty, teeth: { 14: "Corona" } }, accepted: withCrownMaterials(items, { 14: "Zirconio" }), save: async (action) => { sent.push(action); return {}; } });
  assert.deepEqual(sent, []);
  if (items.length) assert.equal(result.pending.length, 1);
});
