import test from "node:test";
import assert from "node:assert/strict";
import { EVOLVE_PRESETS, canEvolveZone, evolveBlocker, evolveDestination, evolveNote, evolveProblem, evolveSteps, evolveSummary, evolveZoneNote, suggestEvolveTarget } from "../lib/tooth-evolve.ts";
import { procedureSessions } from "../lib/tooth-evolution-milestones.ts";
import { toothMarks, toothTreatments } from "../lib/tooth-treatments.ts";

const today = "2026-12-05";

test("EVOLVE_PRESETS reúne 40 prestaciones por especialidad, con IDs únicos", () => {
  assert.equal(EVOLVE_PRESETS.length, 280);
  const specialties = new Set(EVOLVE_PRESETS.map((p) => p.specialty));
  for (const required of ["Básicas", "Operatoria", "Prótesis fija", "Prótesis removible", "Conductos", "Cirugía / Implantes", "Perio / Orto"]) {
    assert.ok(specialties.has(required), `Falta especialidad ${required}`);
    assert.equal(EVOLVE_PRESETS.filter(item => item.specialty === required).length, 40, required);
  }
  const ids = new Set(EVOLVE_PRESETS.map((p) => p.id));
  assert.equal(ids.size, 280);
  for (const id of ["overlay", "carilla", "perno", "puente", "pr_parcial", "pr_total", "sellante", "destartraje", "fluor", "pulido_radicular", "ortodoncia"]) {
    assert.ok(ids.has(id), `Falta prestación ${id}`);
  }
});

test("una prestación de boca o sextante genera una sola evolución y ninguna marca dental", () => {
  const prophylaxis = { kind: "prestacion", label: "Profilaxis" };
  const scaling = { kind: "destartraje", scope: "subgingival" };
  assert.equal(canEvolveZone(prophylaxis), true);
  assert.equal(canEvolveZone(scaling), true);
  assert.equal(evolveDestination(36, scaling, today), "historial");
  const whole = evolveZoneNote("perm:boca", prophylaxis, "control de placa");
  assert.match(whole.body, /Boca completa: Profilaxis/);
  assert.doesNotMatch(whole.body, /FDI 3\.6/);
  assert.match(evolveZoneNote("perm:sext-4", scaling, "").body, /Sextante 4/);
  assert.throws(() => evolveZoneNote("perm:boca", { kind: "obturacion", surfaces: ["O"], material: "Resina compuesta" }, ""));
  assert.equal(canEvolveZone({ kind: "implante", status: "Implante" }), false);
});

test("solo los procedimientos con estado o superficie confirmados dibujan en la pieza", () => {
  assert.equal(evolveDestination(36, { kind: "obturacion", surfaces: ["O"], material: "Resina compuesta" }, today), "odontograma");
  assert.equal(evolveDestination(36, { kind: "sellante", surfaces: ["O"] }, today), "odontograma");
  assert.equal(evolveDestination(36, { kind: "prestacion", label: "Injerto óseo" }, today), "historial");
  assert.equal(evolveDestination(36, { kind: "fluor" }, today), "historial");
});

test("propone boca, sextante o arcada desde la pieza, sin convertir el alcance en piezas marcadas", () => {
  const preset = id => EVOLVE_PRESETS.find(item => item.id === id);
  assert.deepEqual(suggestEvolveTarget(preset("profilaxis"), 36), { kind: "zone", zone: "perm:boca" });
  assert.deepEqual(suggestEvolveTarget(preset("destartraje_sub"), 36), { kind: "zone", zone: "perm:sext-6" });
  assert.deepEqual(suggestEvolveTarget(preset("pr_parcial"), 36), { kind: "zone", zone: "perm:arc-inf" });
  assert.deepEqual(suggestEvolveTarget(preset("fluor"), 54), { kind: "zone", zone: "temp:boca" });
  assert.deepEqual(suggestEvolveTarget(preset("resina"), 36), { kind: "tooth", tooth: 36 });
});

test("prótesis fija: overlay, carilla, perno y puente generan pasos, notas, marcas y estado clínico", () => {
  const overlay = { kind: "incrustacion", subtype: "Overlay", surfaces: ["O", "D"], material: "Disilicato", provisional: false };
  const overlaySteps = evolveSteps(47, overlay, today, "");
  assert.equal(overlaySteps.length, 2);
  assert.equal(overlaySteps[0].action, "setToothSurface");
  assert.equal(overlaySteps[0].finding.condition, "other_restoration");
  const overlayTreatments = toothTreatments(procedureSessions(evolveNote(47, overlay, "").body, today), [])[47];
  assert.equal(overlayTreatments[0].status, "realizado");
  assert.ok(toothMarks({ 47: overlayTreatments })[47].some((m) => m.kind === "onlay"));

  const carilla = { kind: "carilla", subtype: "Indirecta cerámica / disilicato", provisional: false };
  assert.equal(evolveSteps(11, carilla, today, "")[0].surface, "V");
  const carillaTreatments = toothTreatments(procedureSessions(evolveNote(11, carilla, "").body, today), [])[11];
  assert.equal(carillaTreatments[0].status, "realizado");
  assert.ok(toothMarks({ 11: carillaTreatments })[11].some((m) => m.kind === "carilla"));

  const perno = { kind: "perno", subtype: "Perno de fibra y muñón" };
  assert.equal(evolveSteps(24, perno, today, "")[0].action, "addToothNote");
  const pernoTreatments = toothTreatments(procedureSessions(evolveNote(24, perno, "").body, today), [])[24];
  assert.ok(toothMarks({ 24: pernoTreatments })[24].some((m) => m.kind === "perno" && m.status === "realizado"));

  const pilar = { kind: "puente", role: "Pilar de puente", material: "Zirconio", provisional: false };
  assert.deepEqual(evolveSteps(35, pilar, today, "").map((s) => s.action), ["setToothStatus", "setCrownDetails"]);
  const pilarTreatments = toothTreatments(procedureSessions(evolveNote(35, pilar, "").body, today), [])[35];
  assert.equal(pilarTreatments[0].status, "realizado");
  assert.ok(toothMarks({ 35: pilarTreatments })[35].some((m) => m.kind === "protesis"));

  const pontico = { kind: "puente", role: "Póntico (intermediario)", material: "Zirconio", provisional: false };
  assert.equal(evolveBlocker("Sin hallazgos", pontico)?.includes("ausente"), true);
  assert.equal(evolveBlocker("Ausente", pontico), null);
  assert.equal(evolveBlocker("Ausente", pilar)?.includes("Ausente"), true);
  assert.equal(evolveBlocker("Ausente", overlay)?.includes("superficies"), true);
  assert.equal(evolveBlocker("Ausente", carilla)?.includes("superficies"), true);
});

test("prótesis removible, preventivas, periodoncia y ortodoncia funcionan y respetan bloqueos", () => {
  const prPrueba = { kind: "protesis_removible", prosthesisKind: "Parcial metálica", stage: "Impresión / prueba" };
  const prEntrega = { kind: "protesis_removible", prosthesisKind: "Total acrílica", stage: "Instalación / entrega" };
  assert.equal(evolveBlocker("Ausente", prEntrega), null);
  assert.ok(evolveBlocker("Sin erupcionar", prEntrega));
  assert.equal(toothTreatments(procedureSessions(evolveNote(47, prPrueba, "").body, today), [])[47][0].status, "en curso");
  assert.equal(toothTreatments(procedureSessions(evolveNote(47, prEntrega, "").body, today), [])[47][0].status, "realizado");

  const sellante = { kind: "sellante", surfaces: ["O"] };
  assert.equal(evolveSteps(16, sellante, today, "")[0].finding.condition, "sealant");
  assert.equal(evolveProblem({ kind: "sellante", surfaces: [] }, "", today, today), "Marca al menos una cara sellada.");
  assert.ok(evolveBlocker("Corona", sellante));
  assert.ok(evolveBlocker("Ausente", sellante));

  for (const input of [
    { kind: "destartraje", scope: "supragingival y profilaxis" },
    { kind: "fluor" },
    { kind: "pulido_radicular" },
    { kind: "ortodoncia", actionKind: "Entrega de contención / retenedor" },
  ]) {
    assert.equal(evolveProblem(input, "", today, today), null);
    assert.equal(evolveBlocker("Sin hallazgos", input), null);
    assert.ok(evolveBlocker("Ausente", input));
    assert.ok(evolveSummary(16, input, today).length > 5);
    assert.equal(evolveSteps(16, input, today, "")[0].action, "addToothNote");
  }
});
