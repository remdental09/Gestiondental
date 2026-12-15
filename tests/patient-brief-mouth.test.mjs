import test from "node:test";
import assert from "node:assert/strict";
import { buildPatientBrief } from "../lib/patient-brief.ts";
import { zoneTeeth } from "../lib/treatment-zones.ts";

function pending(items) {
  return buildPatientBrief({
    anamnesis: null, notes: [], payments: [], today: "2026-12-15",
    budgets: [{ id: 1, title: "Plan", isAlternative: false, items }],
  }).pendingTreatments.items;
}

test("boca completa se resume con su concepto", () => {
  assert.deepEqual(pending([
    { label: "Fluoración boca completa", amount: 100, zone: "perm:boca", teeth: zoneTeeth("perm:boca") },
    { label: "Plano de relajación", amount: 100, teeth: zoneTeeth("perm:boca") },
    { label: "Fluoración", amount: 100, zone: "temp:boca", teeth: zoneTeeth("temp:boca") },
  ]), ["Fluoración boca completa", "Plano de relajación (boca completa)", "Fluoración (Boca completa (temporal))"]);
});

test("las piezas individuales se siguen mostrando", () => {
  assert.deepEqual(pending([{ label: "Obturación", amount: 100, teeth: [25, 36] }]),
    ["Obturación (2.5, 3.6)"]);
});

test("grupos, sextantes, cuadrantes y arcadas se muestran por su nombre", () => {
  const zones = ["perm:molares", "perm:sext-2", "perm:cuad-1"];
  const result = pending(zones.map(zone => ({
    label: "Fluoración", amount: 100, zone, teeth: zoneTeeth(zone),
  })));
  assert.equal(result.length, 3);
  for (const label of result) assert.doesNotMatch(label, /\d\.\d/);
  assert.match(result[0], /Molares/);
  assert.match(result[1], /Sextante 2/);
  assert.match(result[2], /Cuadrante 1/);
});
