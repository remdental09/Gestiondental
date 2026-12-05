import test from "node:test";
import assert from "node:assert/strict";
import { proposeFromTranscript, planChartWrites, finalizeEvolution } from "../lib/dictation/proposal.ts";
import { proposeChangesFromEvolution } from "../lib/evolution-changes.ts";
import { toothPhotoFor } from "../lib/tooth-photos.ts";

const emptyChart = { teeth: {}, surfaces: {}, missingReason: {} };
const run = async transcript => (await proposeFromTranscript({ transcript, chart: [] }, null, () => {}, { sensitivity: "basic" })).proposal;
const states = items => items.map(item => [item.tooth, item.surface, item.finding?.condition]);

for (const line of [
  "Se realiza obturación ocluso distal con resina composite en pieza 3.7.",
  "Se obturó ocluso distal con composite.",
  "Le pongo una resina obturación composite ocluso distal.",
]) {
  test(`Caries y tratamiento en 3.7: ${line}`, async () => {
    const text = `Caries ocluso distal pieza 3.7. ${line}`;
    const proposal = await run(text);
    const expected = [[37, "O", "restored"], [37, "D", "restored"]];
    assert.deepEqual(states(proposal.odontogram), expected);
    assert.deepEqual(states(proposeChangesFromEvolution(text, "2026-12-05", emptyChart).items), expected);
    assert.ok(proposal.diagnoses.some(item => item.tooth === 37 && item.code === "DA08.0"));
    assert.match(finalizeEvolution(proposal.evolution.body, proposal.odontogram, proposal.diagnoses), /antes del tratamiento:.*caries/i);
    const actions = planChartWrites(1, emptyChart, emptyChart, proposal.odontogram);
    for (const face of ["O", "D"]) {
      const writes = actions.filter(action => action.tooth === 37 && action.surface === face);
      assert.deepEqual(writes.map(action => action.finding.condition), ["caries", "restored"]);
      assert.equal(writes.at(-1).finding.restorationMaterial, "Resina compuesta");
    }
    const photo = toothPhotoFor({ fdi: 37, restorations: proposal.odontogram.map(item => ({ surface: item.surface, material: item.finding.restorationMaterial })) });
    assert.deepEqual(photo.layers.map(layer => [layer.surface, layer.kind, layer.material?.name]), [["O", "obturacion", "resina"], ["D", "obturacion", "resina"]]);
  });
}

test("El plan escrito no se registra como obturación realizada", async () => {
  const p = await run("Caries ocluso distal pieza 3.7. Plan: obturación ocluso distal con resina composite.");
  assert.deepEqual(states(p.odontogram), [[37, "O", "caries"], [37, "D", "caries"]]);
});

test("Tratar solo oclusal no elimina la caries distal", async () => {
  const p = await run("Caries ocluso distal pieza 3.7. Se obturó oclusal con composite en pieza 3.7.");
  assert.deepEqual(states(p.odontogram), [[37, "D", "caries"], [37, "O", "restored"]]);
});
