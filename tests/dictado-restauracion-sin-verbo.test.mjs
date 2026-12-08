import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { proposeFromTranscript, planChartWrites } from "../lib/dictation/proposal.ts";

// Falla vista al dictar: «caries» y «obturación» quedaban en la misma cara y, al guardar, se descartaban las dos.
const run = async (transcript) => (await proposeFromTranscript({ transcript, chart: [] }, null, () => {}, { sensitivity: "basic" })).proposal;
const states = (items) => items.filter((item) => item.kind === "surface").map((item) => [item.tooth, item.surface, item.finding?.condition]);
const restored = [[17, "O", "restored"], [17, "D", "restored"]];
const caries = [[17, "O", "caries"], [17, "D", "caries"]];

for (const text of [
  "Se observa caries dentinaria profunda en las caras oclusal y distal de la pieza 2. Se administra anestesia al 2%. Se elimina caries oclusal y distal. Base de vidrio ionómero. Restauración de resina compuesta oclusal distal pieza 2.",
  "Caries dentinaria profunda oclusal distal pieza 2. Anestesia al 2%. Eliminamos caries de la pieza 2, oclusal distal, base de vidrio ionómero. Restauración de resina compuesta oclusal distal, pieza 2.",
  "Pieza 2 con caries dentinaria profunda oclusal y distal. Se elimina caries. Restauración de resina compuesta oclusal distal.",
]) {
  test(`Restauración sin verbo tras eliminar la caries: ${text.slice(0, 50)}…`, async () => {
    const proposal = await run(text);
    assert.deepEqual(states(proposal.odontogram), restored);
    const empty = { teeth: {}, surfaces: {}, missingReason: {} };
    const writes = planChartWrites(1, empty, empty, proposal.odontogram).filter((action) => action.tooth === 17 && action.surface === "O");
    assert.equal(writes.at(-1).finding.condition, "restored");
    assert.equal(writes.at(-1).finding.restorationMaterial, "Resina compuesta");
  });
}

test("Sin decir que se eliminó la caries no se da por hecha la restauración", async () => {
  const proposal = await run("Caries oclusal distal pieza 2. Restauración de resina compuesta oclusal distal pieza 2.");
  assert.ok(caries.every(([tooth, surface]) => states(proposal.odontogram).some((item) => item[0] === tooth && item[1] === surface && item[2] === "caries")));
});

test("La caries eliminada en otra pieza no confirma la restauración", async () => {
  const proposal = await run("Caries oclusal distal pieza 2. Se elimina caries de la pieza 3. Restauración de resina compuesta oclusal distal pieza 2.");
  assert.ok(states(proposal.odontogram).some((item) => item[0] === 17 && item[2] === "caries"));
});

test("Lo que queda para otra sesión no se marca como hecho", async () => {
  const proposal = await run("Caries oclusal distal pieza 2. Se planifica eliminación de caries y restauración de resina oclusal distal pieza 2 para la próxima sesión.");
  assert.ok(!states(proposal.odontogram).some((item) => item[2] === "restored"));
});

test("El dictado pregunta antes de cambiar el odontograma, también con el detalle abierto", () => {
  const source = readFileSync(new URL("../components/clinical-dictation.tsx", import.meta.url), "utf8");
  assert.match(source, /if \(!approvedIds\) \{\s*const offered = detail/);
  assert.doesNotMatch(source, /!detail && !approvedIds/);
});

// Casos de la segunda revisión: ante la duda, la caries se conserva.
const P = "Caries oclusal distal pieza 2. ", R = " Restauración de resina compuesta oclusal distal pieza 2.";
const doubtful = [
  ...["Sin eliminación de caries.", "No se realiza eliminación de caries.", "Tampoco se elimina caries.", "Queda pendiente eliminación de caries.", "Se citará para eliminación de caries.",
    "Requiere remoción de caries.", "En la próxima cita se elimina caries.", "La semana pasada se eliminó la caries.", "Se explica al paciente que el tratamiento consiste en eliminación de caries.",
    "Se elimina caries parcialmente.", "Se elimina caries oclusal, queda caries distal."].map((line) => P + line + R),
  ...["Queda pendiente restauración de resina compuesta oclusal distal pieza 2.", "Restauración de resina compuesta oclusal distal pieza 2 queda pendiente.", "Se citará para restauración de resina oclusal distal pieza 2.",
    "Requiere restauración de resina oclusal distal pieza 2.", "No alcanzamos a hacer la restauración de resina oclusal distal pieza 2.", "Pieza 2 mantiene restauración de resina oclusal distal.",
    "Restauración de resina en mal estado oclusal distal pieza 2."].map((line) => P + "Se elimina caries. " + line),
];
for (const text of doubtful) {
  test(`No borra la caries ante la duda: ${text.slice(34)}`, async () => {
    const proposal = await run(text);
    for (const face of ["O", "D"]) assert.ok(states(proposal.odontogram).some((item) => item[0] === 17 && item[1] === face && item[2] === "caries") || /parcial|queda caries/.test(text) && face === "O", `${face} ${JSON.stringify(states(proposal.odontogram))}`);
  });
}

test("La eliminación de una cara no confirma la otra", async () => {
  const proposal = await run(P + "Se elimina caries oclusal." + R);
  assert.ok(states(proposal.odontogram).some((item) => item[1] === "D" && item[2] === "caries"));
});

test("Con varias piezas, una eliminación sin pieza no confirma ninguna", async () => {
  const proposal = await run("Caries oclusal pieza 2. Se atiende pieza 3 con caries oclusal. Se elimina caries. Restauración de resina oclusal pieza 3. Pieza 2 restauración de resina oclusal.");
  assert.ok(states(proposal.odontogram).some((item) => item[0] === 17 && item[2] === "caries"));
});
