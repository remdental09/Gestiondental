import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { cleanImplantFields, cleanPeriImplantAssessment, mergeImplantEdit, parsePeriImplantSites, PERI_IMPLANT_SITES } from "../lib/implants.ts";
import { extrasMarkdown } from "../lib/backup-markdown-extras.ts";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const today = "2026-12-04";

test("el plan se guarda separado de los datos reales y no pisa una edición concurrente", () => {
  const planned = { placementTiming: "inmediata", loadingProtocol: "inmediata_no_funcional", restorationType: "corona_unitaria", plannedBrand: "Marca A", plannedSystem: "Sistema 1", plannedDiameter: "4,1", plannedLength: "10", alternative: "" };
  const base = { tooth: "3.6", phase: "cirugia", connection: "conica", treatmentPlan: planned };
  const current = { ...base, treatmentPlan: JSON.stringify({ ...planned, plannedDiameter: 4.1, plannedLength: 10 }) };
  const changed = { ...planned, plannedLength: "11" };
  const merged = mergeImplantEdit(current, { ...base, treatmentPlan: changed, base });
  assert.equal("error" in merged, false, "se normalizan coma decimal y números equivalentes antes de comparar");
  assert.equal(cleanImplantFields(merged.input, today).fields.treatmentPlan.plannedLength, 11);

  const concurrent = { ...current, treatmentPlan: JSON.stringify({ ...planned, plannedDiameter: 4.5, plannedLength: 10 }) };
  assert.match(mergeImplantEdit(concurrent, { ...base, treatmentPlan: changed, base }).error, /El plan/);
  assert.equal(cleanImplantFields({ tooth: "3.6", brand: "Marca ya instalada", diameter: 4.8 }, today).fields.brand, "Marca ya instalada");
});

test("la fecha de la evolución se envía por separado de la fecha de la etapa", () => {
  const panel = read("components/implantology.tsx");
  const sheet = read("components/implant-sheet.tsx");
  const route = read("app/api/implantes/route.ts");
  assert.match(sheet, /implant-evolution-date/);
  assert.match(panel, /stageNote: \{ phase, was, note, clinicalDate \}/);
  assert.match(route, /pendingEvolutionDate !== null \? pendingEvolutionDate : stageMarks\(/);
  assert.match(route, /La fecha de la evolución no puede ser futura/);
});

test("migración 0049 agrega tratamiento previsto y conserva el registro previo", () => {
  const sql = read("drizzle/0049_implant_treatment_plan.sql");
  assert.match(sql, /ALTER TABLE implants ADD COLUMN treatment_plan TEXT NOT NULL DEFAULT '\{\}'/);
  assert.doesNotMatch(sql, /\b(DROP|UPDATE|DELETE)\b/i);
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE implants (id integer PRIMARY KEY, brand text NOT NULL DEFAULT '', note text NOT NULL DEFAULT '')");
  db.exec("INSERT INTO implants (id, brand, note) VALUES (1, 'Marca ya instalada', 'nota anterior')");
  db.exec(sql);
  assert.deepEqual({ ...db.prepare("SELECT brand, note, treatment_plan FROM implants WHERE id = 1").get() }, { brand: "Marca ya instalada", note: "nota anterior", treatment_plan: "{}" });
  assert.match(read("db/schema.ts"), /treatmentPlan: text\("treatment_plan"\)\.notNull\(\)\.default\("\{\}"\)/);
});

test("el control periimplantario conserva seis sitios y no interpreta ni rellena hallazgos", () => {
  const input = { date: "2026-12-03", keratinizedWidth: "2,5", plaque: "no", note: "Control clínico.", sites: Object.fromEntries(PERI_IMPLANT_SITES.map((site, index) => [site, { probingDepth: String(index + 1), mucosalMargin: "-0,5", bleeding: "no", suppuration: "si" }])) };
  const saved = cleanPeriImplantAssessment(input, today);
  assert.equal("error" in saved, false);
  assert.equal(saved.measurements.sites.mv.probingDepth, 1);
  assert.equal(saved.measurements.sites.mv.mucosalMargin, -0.5);
  assert.equal(saved.measurements.sites.mv.bleeding, false);
  assert.equal(saved.measurements.sites.dl.suppuration, true);
  assert.equal(saved.measurements.keratinizedWidth, 2.5);
  const reloaded = parsePeriImplantSites(JSON.stringify(saved.measurements.sites));
  assert.equal(reloaded.sites.mv.probingDepth, 1);
  assert.equal(reloaded.sites.mv.mucosalMargin, -0.5);
  assert.equal(reloaded.sites.mv.bleeding, false);
  assert.equal(reloaded.sites.dl.suppuration, true);
  const blank = cleanPeriImplantAssessment({ date: "", sites: { mv: { bleeding: "no" } } }, today);
  assert.equal(blank.measurements.sites.mv.probingDepth, null);
  assert.equal(blank.date, "");
  assert.ok(cleanPeriImplantAssessment({ date: "", sites: {} }, today).error);
  assert.ok(cleanPeriImplantAssessment({ date: "2026-12-05" }, today).error);
  assert.ok(cleanPeriImplantAssessment({ sites: { mv: { probingDepth: 16 } } }, today).error);
});

test("respaldo legible muestra los controles periimplantarios, incluidos los valores negativos", () => {
  const markdown = extrasMarkdown({ periimplantAssessments: [{ tooth: "3.6", exam_date: "2026-12-03", sites: { mv: { probingDepth: 4, mucosalMargin: -1, bleeding: false, suppuration: true } }, keratinized_width: 2, plaque: 0, note: "Sin interpretación." }] }, [], []);
  const text = markdown.join("\n");
  assert.match(text, /Controles periimplantarios/);
  assert.match(text, /Pieza 3\.6 · 03-12-2026/);
  assert.match(text, /sondaje 4 mm; margen -1 mm; sangrado: no; supuración: sí/);
  assert.match(text, /Placa visible: no/);
});

test("migración 0050 crea la tabla de exámenes y su clasificación para respaldo", () => {
  const sql = read("drizzle/0050_implant_periimplant_assessments.sql");
  assert.match(sql, /CREATE TABLE `implant_periimplant_assessments`/);
  assert.match(sql, /ON DELETE set null/);
  const db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: false });
  db.exec("CREATE TABLE patients (id integer PRIMARY KEY); CREATE TABLE implants (id integer PRIMARY KEY);");
  for (const statement of sql.split("--> statement-breakpoint")) db.exec(statement);
  const columns = db.prepare("PRAGMA table_info(implant_periimplant_assessments)").all().map(column => column.name);
  assert.ok(columns.includes("sites"));
  assert.ok(columns.includes("exam_date"));
  assert.match(read("db/schema.ts"), /sqliteTable\("implant_periimplant_assessments"/);
  assert.match(read("lib/drive-backup-tables.ts"), /key: "periimplantAssessments"[^\n]+implant_periimplant_assessments/);
});

