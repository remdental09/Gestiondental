import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isMedicalKind, medicalNote, parseReport, REPORT_PROMPT, REPORT_SCHEMA, SUMMARY_MAX } from "../lib/report-reading.ts";
import { preselected, suggestPatients } from "../lib/inbox-match.ts";
import { buildImageTree } from "../lib/image-tree.ts";
import { navAllowed, apiDenied } from "../lib/role-policy.ts";

// Casos inventados: ningún dato de pacientes.
const read = file => readFileSync(file, "utf8");
const patients = [
  { id: 1, name: "Persona Prueba Uno", rut: "11.111.111-1" },
  { id: 2, name: "Persona Prueba Dos", rut: "22.222.222-2" },
  { id: 3, name: "Persona Prueba Dos", rut: "" },
];

test("la IA distingue examen y pase, y solo en ellos copia la conclusión o indicaciones", () => {
  const raw = { tipo_documento: "pase", centro: "Centro de salud de prueba", radiologo: "Dra. Ficticia", paciente: "Persona Prueba Uno", rut: "11.111.111-1", fecha_informe: "2026-12-01", fecha_examen: null, examen: "Pase para exodoncia", resumen: "Puede atenderse.\n  Controlar presión." };
  const pase = parseReport(raw);
  assert.equal(pase.tipoDocumento, "pase");
  assert.equal(pase.rut, "11.111.111-1");
  assert.equal(pase.resumen, "Puede atenderse. Controlar presión.");
  assert.equal(parseReport({ ...raw, tipo_documento: "informe" }).resumen, "", "en imagenología no se copian hallazgos");
  assert.equal(parseReport({ ...raw, tipo_documento: "examen", resumen: "x".repeat(SUMMARY_MAX + 50) }).resumen.length, SUMMARY_MAX);
  for (const field of ["rut", "resumen"]) assert.ok(REPORT_SCHEMA.required.includes(field));
  assert.match(REPORT_PROMPT, /«examen»/);
  assert.match(REPORT_PROMPT, /«pase»/);
  assert.match(REPORT_PROMPT, /No interpretes/);
  assert.deepEqual(["examen", "pase", "informe", "", "otro"].map(isMedicalKind), [true, true, false, false, false]);
});

test("la ficha se sugiere por RUT y, si no, por nombre; ante dudas no se preselecciona", () => {
  const byRut = suggestPatients("Otro Nombre Distinto", "111111111", patients);
  assert.equal(byRut.by, "rut");
  assert.equal(preselected(byRut), 1);
  assert.equal(preselected(suggestPatients("Persona Prueba Uno", "", patients)), 1);
  assert.equal(preselected(suggestPatients("Persona Prueba Dos", "", patients)), "", "homónimos: se elige a mano");
  const conflict = suggestPatients("Persona Prueba Uno", "12.345.678-5", patients);
  assert.equal(conflict.conflict, true);
  assert.equal(preselected(conflict), "");
  assert.equal(preselected(suggestPatients("Persona Prueba Uno", "11.111.111-9", patients)), 1, "un RUT mal leído no cuenta");
  assert.equal(preselected(suggestPatients("", "", patients)), "");
});

test("queda en la ficha con su descripción y en su propia rama", () => {
  const note = medicalNote("pase", { center: "Centro de prueba", signer: "Dra. Ficticia", date: "2026-12-01", exam: "Pase", summary: "Puede atenderse." });
  assert.equal(note, "Pase médico · Centro de prueba · 01-12-2026 · Pase · firma Dra. Ficticia · Puede atenderse.");
  const image = (id, kind, text) => ({ id, patientId: 1, url: "", name: `a${id}.pdf`, kind, note: text, size: 1, contentType: "application/pdf", addedAt: "" });
  const tree = buildImageTree([image(1, "Pase médico", note), image(2, "Examen médico", "Examen médico")]);
  assert.deepEqual(tree.map(branch => [branch.label, branch.leaves.map(leaf => leaf.label)]), [["Exámenes, pases y dispositivos", ["Exámenes médicos", "Pases médicos"]]]);
  assert.match(read("app/api/images/route.ts"), /"Examen médico", "Pase médico"/);
});

test("tiene su sección y contador, y cambiar el tipo mueve el archivo de bandeja", () => {
  const page = read("app/page.tsx");
  assert.match(page, /\{name:"Exámenes y pases",icon:ClipboardPlus\}/);
  assert.match(page, /mode="medico"/);
  assert.match(page, /medicalInboxBadge\(\)/);
  assert.equal(navAllowed("recepcion", "Exámenes y pases"), false);
  assert.equal(navAllowed("asistente", "Exámenes y pases"), false);
  assert.ok(apiDenied("asistente", "PATCH", "/api/inbox/1"));
  const route = read("app/api/inbox/[id]/route.ts");
  const patch = route.slice(route.indexOf("export async function PATCH"), route.indexOf("export async function DELETE"));
  assert.match(patch, /origin/);
  assert.match(patch, /owned\(/);
  assert.match(patch, /owner_id = \?/);
  assert.match(read("app/api/inbox/route.ts"), /AS medical/);
  assert.match(read("app/inbox-reading.ts"), /doc_kind = CASE WHEN doc_kind = '' THEN \? ELSE doc_kind END/, "lo elegido a mano no lo pisa la lectura");
  assert.match(read("components/received-imaging.tsx"), /isMedicalKind\(kind\) === medical/);
  for (const column of ["patient_rut", "summary"]) {
    assert.match(read("drizzle/0054_report_inbox_medical.sql"), new RegExp(column));
    assert.match(read("app/inbox-reading.ts"), new RegExp(column));
  }
});
