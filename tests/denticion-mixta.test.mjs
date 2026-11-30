import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ALL_TOOTH_STATUSES, applyStatusToChart, isNotInMouth, pruneChartExtras, statusAllowedForTooth } from "../lib/tooth-status.ts";
import { defaultDentition, MIXED_ROWS, PERMANENT_TEETH, PRIMARY_TEETH, quadrantRows, quadrantTabOf, teethOf } from "../lib/dentition.ts";
import { calculateCariesExperience, copEvolution } from "../app/odontogram-index.ts";
import { auditChart } from "../lib/chart-audit.ts";
import { excludedKind, toothLevels } from "../app/perio-arch-layout.ts";
import { guideStart } from "../lib/dictation/perio-guide.ts";
import { checkSurface, checkTransition, eventsFrom } from "../lib/dictation/tooth-model.ts";
import { describeChange, stagePhoto } from "../lib/tooth-story.ts";

const chart = (teeth = {}, extra = {}) => ({ teeth, surfaces: {}, missingReason: {}, crowns: {}, history: [], ...extra });

test("«Exfoliado» es solo para temporales; «Sin erupcionar» sirve para cualquier pieza", () => {
  for (const status of ["Sin erupcionar", "Exfoliado"]) assert.ok(ALL_TOOTH_STATUSES.includes(status));
  assert.equal(statusAllowedForTooth("Exfoliado", 55), true);
  assert.equal(statusAllowedForTooth("Exfoliado", 85), true);
  assert.equal(statusAllowedForTooth("Exfoliado", 15), false);
  assert.equal(statusAllowedForTooth("Sin erupcionar", 15), true);
  assert.equal(statusAllowedForTooth("Sin erupcionar", 55), true);
  assert.deepEqual(["Ausente", "Sin erupcionar", "Exfoliado", "Corona", "Implante"].map(isNotInMouth), [true, true, true, false, false]);
});

test("sin erupcionar y exfoliado no cuentan en COP-D ni ceo-d; ausente sin causa sigue contando", () => {
  const data = chart({ 16: "Sin erupcionar", 55: "Exfoliado", 54: "Ausente" }, { surfaces: { 16: { O: { condition: "caries" } } }, missingReason: { 55: "caries" } });
  assert.equal(calculateCariesExperience(PERMANENT_TEETH, data).total, 0);
  const ceo = calculateCariesExperience(PRIMARY_TEETH, data);
  assert.equal(ceo.missing, 1);
  assert.equal(ceo.missingUnknownCause, 1);
  const event = (tooth, status, date) => ({ id: `${tooth}-${date}`, tooth, eventType: "status", recordedAt: `${date}T12:00:00Z`, clinicalDate: date, after: { status, surfaces: {} } });
  const points = copEvolution(PRIMARY_TEETH, [event(64, "Ausente", "2026-01-05"), event(64, "Exfoliado", "2026-02-05")]);
  assert.deepEqual(points.map(point => point.total), [1, 0]);
});

test("marcar una pieza como exfoliada o sin erupcionar borra sus lesiones anotadas", () => {
  for (const status of ["Sin erupcionar", "Exfoliado"]) {
    const teeth = { 75: "Fisura coronaria" }, extras = { 75: ["Absceso apical agudo"] };
    const data = { teeth, extras };
    applyStatusToChart(data, 75, status);
    pruneChartExtras(data);
    assert.equal(data.teeth[75], status);
    assert.equal(data.extras?.[75], undefined);
  }
});

test("la vista mixta se abre entre los 6 y los 12 años; fuera de ese rango abre en permanente", () => {
  assert.deepEqual([5, 6, 9, 12, 13, 36, null, undefined].map(defaultDentition), ["permanent", "mixed", "mixed", "mixed", "permanent", "permanent", "permanent", "permanent"]);
});

test("vista mixta: cuatro filas con las 52 piezas y cada temporal bajo su sucesora", () => {
  assert.deepEqual(MIXED_ROWS.map(row => row.label), ["Permanentes superiores", "Temporales superiores", "Temporales inferiores", "Permanentes inferiores"]);
  const all = teethOf("mixed");
  assert.equal(all.length, 52);
  assert.equal(new Set(all).size, 52);
  const column = tooth => { const row = MIXED_ROWS.find(item => item.teeth.includes(tooth)); return row.offset + row.teeth.indexOf(tooth); };
  for (const [primary, permanent] of [[55, 15], [51, 11], [61, 21], [65, 25], [85, 45], [75, 35]]) assert.equal(column(primary), column(permanent), `${primary}/${permanent}`);
  for (const row of MIXED_ROWS) assert.equal(row.offset * 2 + row.teeth.length, 16);
});

test("celular: cada cuadrante mixto alinea temporales con permanentes en 8 casillas", () => {
  assert.deepEqual([16, 55, 26, 65, 46, 85, 36, 75].map(quadrantTabOf), [0, 0, 1, 1, 2, 2, 3, 3]);
  for (let tab = 0; tab < 4; tab++) {
    const rows = quadrantRows("mixed", tab);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].key, tab < 2 ? "permanent" : "primary");
    const column = tooth => { const row = rows.find(item => item.teeth.includes(tooth)); return row.offset + row.teeth.indexOf(tooth); };
    const [permanent, primary] = ["permanent", "primary"].map(key => rows.find(row => row.key === key).teeth);
    for (const tooth of primary) assert.equal(column(tooth), column(permanent.find(other => other % 10 === tooth % 10)), String(tooth));
  }
  assert.deepEqual(quadrantRows("permanent", 2)[0].teeth, [48, 47, 46, 45, 44, 43, 42, 41]);
  assert.deepEqual(quadrantRows("primary", 3)[0].teeth, [71, 72, 73, 74, 75]);
});

test("la revisión del odontograma avisa un permanente exfoliado y caras en piezas que no están en boca", () => {
  const issues = auditChart(chart({ 15: "Exfoliado", 24: "Sin erupcionar" }, { surfaces: { 24: { O: { condition: "caries" } } } }));
  assert.ok(issues.some(issue => issue.tooth === 15 && /exfoliado/.test(issue.problem)));
  assert.ok(issues.some(issue => issue.tooth === 24 && /sin erupcionar/.test(issue.problem)));
});

test("periodontograma: las piezas sin erupcionar no se sondean y se rotulan como tales", () => {
  assert.equal(excludedKind("Sin erupcionar"), "absent");
  assert.equal(toothLevels(17, undefined, "vestibular", "Sin erupcionar").absentLabel, "sin erupcionar");
  assert.equal(toothLevels(17, undefined, "vestibular", "Ausente").absentLabel, undefined);
  assert.ok(!guideStart({ 18: "Sin erupcionar" }, "", undefined).state.order.includes(18));
});

test("dictado: una pieza sin erupcionar puede erupcionar o indicarse su extracción, pero no recibe caras", () => {
  const current = { tooth: 18, status: "Sin erupcionar" };
  assert.equal(checkSurface(current, undefined).ok, false);
  assert.equal(checkTransition(current, { status: "Indicación de exodoncia" }, eventsFrom([])).ok, true);
  assert.equal(checkTransition({ tooth: 55, status: "Exfoliado" }, { status: "Corona" }, eventsFrom([])).ok, false);
});

test("historial de la pieza: nombra el recambio y muestra solo la silueta", () => {
  const snap = status => ({ status, surfaces: {} });
  assert.match(describeChange(snap("Sin hallazgos"), false, snap("Exfoliado"), false, 55), /Diente exfoliado/);
  assert.match(describeChange(snap("Sin erupcionar"), false, snap("Sin hallazgos"), false, 16), /Pieza erupcionada/);
  assert.equal(stagePhoto(55, snap("Exfoliado"), false).absent, true);
});

test("el servidor y el conector rechazan «Exfoliado» en permanentes y caras fuera de boca", () => {
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.equal(read("../app/api/clinical/route.ts").match(/statusAllowedForTooth\(status, tooth\)/g).length, 2);
  assert.match(read("../app/mcp/route.ts"), /statusAllowedForTooth\(status, tooth\)/);
  assert.match(read("../app/mcp-tooth-surface.ts"), /isNotInMouth\(chart\.teeth\[tooth\]\)/);
  assert.match(read("../app/page.tsx"), /<Odontogram [^>]*age=\{patient\?ageFromBirthDate\(patient\.birthDate\):null\}/);
});
