import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { newCase, normalizeEndo } from "../lib/endodontics.ts";
import { archStatus, canalState, coronalState, lesionSize, progressSteps, rootForCanal, toothShape, typicalCanals } from "../lib/endo-visual.ts";

const canal = (id, name, workingLength = 0) => ({ id, name, apparentLength: 0, apexLocator: 0, workingLength, reference: "", apexDistance: 0, masterFile: "", masterCone: "", notes: "" });
const base = (over = {}) => ({ ...newCase("c1", 36, "2026-10-01"), ...over });
const today = "2026-12-09";

test("forma de cada pieza: raíces según tipo, arcada y dentición", () => {
  assert.equal(toothShape(36).roots.length, 2);
  assert.equal(toothShape(36).upper, false);
  assert.equal(toothShape(16).roots.length, 3);
  assert.equal(toothShape(16).upper, true);
  assert.equal(toothShape(14).roots.length, 2, "1.4 tiene raíz vestibular y palatina");
  assert.equal(toothShape(15).roots.length, 1);
  assert.equal(toothShape(11).kind, "incisivo");
  assert.equal(toothShape(43).kind, "canino");
  assert.equal(toothShape(75).kind, "molar");
  assert.equal(toothShape(75).primary, true);
  assert.deepEqual(typicalCanals(46), ["MV", "ML", "D"]);
  assert.deepEqual(typicalCanals(26), ["MV", "DV", "P"]);
});

test("cada conducto cae en su raíz por nombre", () => {
  const lower = toothShape(36), upper = toothShape(26), pm = toothShape(24);
  assert.equal(lower.roots[rootForCanal(lower, "MV", 0)].key, "M");
  assert.equal(lower.roots[rootForCanal(lower, "ML", 1)].key, "M");
  assert.equal(lower.roots[rootForCanal(lower, "D", 2)].key, "D");
  assert.equal(upper.roots[rootForCanal(upper, "MV2", 0)].key, "MV");
  assert.equal(upper.roots[rootForCanal(upper, "DV", 0)].key, "DV");
  assert.equal(upper.roots[rootForCanal(upper, "P", 0)].key, "P");
  assert.equal(pm.roots[rootForCanal(pm, "V", 0)].key, "V");
  assert.equal(pm.roots[rootForCanal(pm, "P", 0)].key, "P");
  assert.equal(rootForCanal(lower, "raro", 3), 1, "sin nombre reconocible se reparte en orden");
});

test("estado del conducto sigue el avance de la ficha", () => {
  const k = canal("k", "MV");
  assert.equal(canalState(base(), k), "pendiente");
  assert.equal(canalState(base(), canal("k", "MV", 21)), "medido");
  const pqm = base({ sessions: [{ id: "s", date: "2026-10-02", steps: ["Preparación químico-mecánica"], irrigants: [], medication: "", temporary: "", notes: "" }] });
  assert.equal(canalState(pqm, k), "preparado");
  const med = base({ sessions: [{ id: "s", date: "2026-10-02", steps: ["Preparación químico-mecánica"], irrigants: [], medication: "Hidróxido de calcio", temporary: "Cavit / IRM", notes: "" }] });
  assert.equal(canalState(med, k), "medicado");
  assert.equal(coronalState(med), "provisorio");
  assert.equal(canalState(base({ obturation: { date: "2026-10-09", technique: "", sealer: "", coronalSeal: "Resina compuesta", notes: "" } }), k), "obturado");
  assert.equal(coronalState(base({ obturation: { date: "2026-10-09", technique: "", sealer: "", coronalSeal: "Resina compuesta", notes: "" } })), "definitivo");
  assert.equal(canalState(base({ prior: true }), k), "obturado");
  assert.equal(coronalState(base({ obturation: { date: "2026-10-09", technique: "", sealer: "", coronalSeal: "Corona provisoria", notes: "" } })), "provisorio");
});

test("lesión periapical: el último control manda sobre el diagnóstico", () => {
  assert.equal(lesionSize(base()), 0);
  assert.equal(lesionSize(base({ periapical: "Absceso apical crónico" })), 3);
  assert.equal(lesionSize(base({ periapical: "Periodontitis apical asintomática" })), 2);
  const healed = base({ periapical: "Absceso apical crónico", followUps: [{ id: "f", date: "2026-11-01", pai: 1, symptoms: "", outcome: "Sanado", notes: "" }] });
  assert.equal(lesionSize(healed), 0);
  const worse = base({ followUps: [{ id: "f", date: "2026-11-01", pai: 5, symptoms: "", outcome: "No sanado", notes: "" }] });
  assert.equal(lesionSize(worse), 3);
  const unsure = base({ periapical: "Tejidos apicales normales", followUps: [{ id: "f", date: "2026-11-01", pai: 0, symptoms: "", outcome: "Incierto", notes: "" }] });
  assert.equal(lesionSize(unsure), 0, "un control incierto sin PAI no inventa lesión");
});

test("línea de avance: pasos, fechas y control atrasado", () => {
  const c = base({ pulpal: "Necrosis pulpar", periapical: "Periodontitis apical asintomática", canals: [canal("k", "D", 21)],
    sessions: [{ id: "s", date: "2026-10-02", steps: ["Acceso cameral", "Conductometría"], irrigants: [], medication: "", temporary: "", notes: "" }],
    obturation: { date: "2026-10-09", technique: "Cono único", sealer: "", coronalSeal: "", notes: "" }, nextControlDate: "2026-11-01" });
  const steps = progressSteps(c, today);
  assert.deepEqual(steps.map(s => s.key), ["dx", "acceso", "lt", "pqm", "obt", "sello", "ctrl"]);
  assert.deepEqual(steps.map(s => s.done), [true, true, true, false, true, false, false]);
  assert.equal(steps[1].date, "2026-10-02");
  assert.equal(steps.at(-1).warn, true, "control vencido se marca");
  const prior = progressSteps(base({ prior: true, priorYear: "2019" }), today);
  assert.deepEqual(prior.map(s => s.key), ["previa", "ctrl"]);
});

test("mapa de la boca: el caso más reciente pinta la pieza y cuenta los anteriores", () => {
  const data = normalizeEndo({ cases: [base({ id: "a", openedOn: "2025-01-01", closedReason: "Otro" }), base({ id: "b", openedOn: "2026-10-01" }), base({ id: "c", tooth: 11 })] });
  const map = archStatus(data.cases, today);
  assert.equal(map.get(36).caseId, "b");
  assert.equal(map.get(36).count, 2);
  assert.equal(map.get(36).status, "Diagnóstico");
  assert.equal(map.has(46), false);
});

test("el endograma visual se puede operar por voz: botones con nombre y formularios intactos", () => {
  const ui = readFileSync(new URL("../components/endo-visual.tsx", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../components/endodontics.tsx", import.meta.url), "utf8");
  assert.match(ui, /aria-label=\{`Pieza \$\{fdi\(t\)\}: /);
  assert.match(ui, /aria-label=\{`Ver conductos de la pieza/);
  for (const id of ["endo-diagnosis", "endo-canals", "endo-sessions", "endo-save", "endo-new-case"]) assert.ok(panel.includes(`data-testid="${id}"`), id);
  assert.match(panel, /<EndoArch /);
  assert.match(panel, /<EndoCaseVisual /);
});
