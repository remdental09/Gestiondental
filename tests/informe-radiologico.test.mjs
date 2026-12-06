import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseReport, reportNote, isReportNote, REPORT_PROMPT } from "../lib/report-reading.ts";
import { buildImageTree } from "../lib/image-tree.ts";

test("parseReport valida fechas y limpia textos", () => {
  const ok = parseReport({ tipo_documento: "informe", centro: "  INARAD ", radiologo: "Dr. Claudio Godoy Téllez", paciente: "Gloria Sepúlveda Keim", fecha_informe: "2026-11-28", fecha_examen: null, examen: "Tomografía computada cone beam diente 7" });
  assert.deepEqual(ok, { centro: "INARAD", radiologo: "Dr. Claudio Godoy Téllez", paciente: "Gloria Sepúlveda Keim", fechaInforme: "2026-11-28", fechaExamen: "", examen: "Tomografía computada cone beam diente 7", rut: "", resumen: "", tipoDocumento: "informe" });
  assert.equal(parseReport({ tipo_documento: "raro" }).tipoDocumento, "otro");
  assert.equal(parseReport({ centro: null, fecha_informe: "2026-02-31", fecha_examen: "28-11-2026", examen: null }).fechaInforme, "");
  assert.equal(parseReport({ fecha_informe: "2026-02-31" }).fechaExamen, "");
  assert.equal(parseReport(null), null);
});

test("la descripción guardada lleva centro, fecha y examen, y se reconoce como informe", () => {
  const note = reportNote({ centro: "INARAD", fechaInforme: "2026-11-28", fechaExamen: "", examen: "Tomografía computada cone beam diente 7", radiologo: "Dr. Godoy" });
  assert.equal(note, "Informe · INARAD · informe 28-11-2026 · Tomografía computada cone beam diente 7 · firma Dr. Godoy");
  assert.ok(isReportNote(note));
  assert.ok(!isReportNote("Radiografía panorámica"));
});

test("los informes van a Documentos > Informes en el árbol", () => {
  const base = { patientId: 1, tooth: null, url: "/i", addedAt: "x", size: 1 };
  const tree = buildImageTree([
    { ...base, id: 1, name: "a.pdf", kind: "Radiografía", note: "Informe · INARAD", contentType: "application/pdf" },
    { ...base, id: 2, name: "b.jpg", kind: "Radiografía", note: "Informe · X", contentType: "image/jpeg" },
    { ...base, id: 3, name: "c.pdf", kind: "Radiografía", note: "Documento PDF", contentType: "application/pdf" },
  ]);
  assert.deepEqual(tree.map(branch => branch.id), ["documentos"]);
  assert.deepEqual(tree[0].leaves.map(leaf => [leaf.label, leaf.images.length]), [["Informes", 2], ["PDF", 1]]);
});

test("el prompt no pide hallazgos en imagenología y la interfaz pide confirmación", () => {
  assert.match(REPORT_PROMPT, /Fuera de «resumen», no devuelvas edad, diagnóstico ni hallazgos/);
  const page = readFileSync("components/patient-images.tsx", "utf8");
  assert.match(page, /data-testid="patient-report-box"/);
  assert.match(page, /Pegar o subir informe/);
  assert.match(readFileSync("components/report-review.tsx", "utf8"), /Guardar informe/);
  const route = readFileSync("app/api/images/informe/route.ts", "utf8");
  assert.match(readFileSync("app/report-ai.ts", "utf8"), /application\/pdf/);
  assert.match(route, /getChatGPTUser/);
  assert.match(readFileSync("lib/public-pages.ts", "utf8"), /Pegar o subir informe/);
});
