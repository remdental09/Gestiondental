import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CADCAM_MAX_BYTES, cadcamFormat, cadcamViewable, cleanTeeth, guessArch, parseCadcamMeta, cadcamFileName, cadcamItem } from "../lib/cadcam.ts";
import { apiDenied, tabAllowed } from "../lib/role-policy.ts";

const read = file => readFileSync(file, "utf8");

test("formatos: se aceptan los 3D y de diseño, y solo STL, PLY y OBJ se ven en 3D", () => {
  for (const name of ["Superior.STL", "scan.ply", "modelo.obj", "caso.zip", "diseño.3mf", "informe.pdf"]) assert.ok(cadcamFormat(name), name);
  for (const name of ["virus.exe", "página.html", "sinextension", "script.js", "a.svg"]) assert.equal(cadcamFormat(name), "", name);
  assert.deepEqual(["stl", "ply", "obj", "zip", "3mf"].map(cadcamViewable), [true, true, true, false, false]);
  assert.equal(CADCAM_MAX_BYTES, 90 * 1024 * 1024);
});

test("los datos dependen del tipo y se limpian", () => {
  const scan = parseCadcamMeta("escaneo", { arch: "Superior", source: " iTero ", job: "Corona", teeth: "11", status: "Aprobado", takenOn: "2026-12-03", note: "x" });
  assert.equal(scan.arch, "Superior"); assert.equal(scan.source, "iTero"); assert.equal(scan.job, ""); assert.equal(scan.status, "");
  const design = parseCadcamMeta("diseno", { arch: "Superior", job: "Puente", software: "exocad", teeth: "14, 15 y 99, 14", status: "Aprobado", takenOn: "2026-02-30" });
  assert.equal(design.arch, ""); assert.equal(design.job, "Puente"); assert.equal(design.teeth, "14, 15"); assert.equal(design.status, "Aprobado"); assert.equal(design.takenOn, "");
  assert.equal(parseCadcamMeta("diseno", { status: "Inventado", arch: "Otra" }).status, "");
  assert.equal(cleanTeeth("11,12,21 36 45 55 85 86 19"), "11, 12, 21, 36, 45, 55, 85");
  assert.equal(cadcamFileName("C:\\fakepath\\Mi Caso.stl"), "Mi Caso.stl");
});

test("la arcada se adivina por el nombre del archivo", () => {
  assert.equal(guessArch("UpperJaw.stl"), "Superior");
  assert.equal(guessArch("paciente_mandibula.ply"), "Inferior");
  assert.equal(guessArch("superior_inferior.stl"), "Ambas");
  assert.equal(guessArch("bite_registro.stl"), "Mordida");
  assert.equal(guessArch("caso1.stl"), "");
});

test("la fila de la base se muestra con el visor solo si se puede abrir", () => {
  const row = { id: 1, patient_id: 2, kind: "escaneo", name: "a.stl", format: "stl", size: 10, taken_on: "", arch: "", source: "", job: "", software: "", teeth: "", status: "", note: "", added_at: "" };
  assert.equal(cadcamItem(row).viewable, true);
  assert.equal(cadcamItem({ ...row, format: "zip" }).viewable, false);
});

test("la API valida dueño, origen, tamaño real y cuota; el archivo nunca se interpreta", () => {
  const route = read("app/api/cadcam/route.ts");
  assert.match(route, /owner_id = \?/);
  assert.match(route, /request\.headers\.get\("origin"\) !== new URL\(request\.url\)\.origin/);
  assert.match(route, /content-length/);
  assert.match(route, /stored\.size !== size/);
  assert.match(route, /checkUploadQuota/);
  assert.match(route, /env\.BUCKET\.put\(key, request\.body/);
  const file = read("app/api/cadcam/[id]/route.ts");
  assert.match(file, /application\/octet-stream/);
  assert.match(file, /nosniff/);
  assert.match(file, /attachment/);
  for (const verb of ["GET", "PATCH", "DELETE"]) assert.match(file, new RegExp(`export async function ${verb}`));
  assert.match(file, /owner_id = \?/);
});

test("la cuota de almacenamiento cuenta también los archivos CAD/CAM", () => {
  assert.match(read("lib/space-quota.ts"), /FROM cadcam_files WHERE owner_id = \?/);
});

test("Recepción y Asistente no ven ni usan el módulo", () => {
  for (const role of ["recepcion", "asistente"]) {
    assert.equal(tabAllowed(role, "cadcam"), false);
    assert.ok(apiDenied(role, "GET", "/api/cadcam"));
    assert.ok(apiDenied(role, "POST", "/api/cadcam"));
    assert.ok(apiDenied(role, "GET", "/api/cadcam/5"));
  }
  for (const role of ["titular", "admin", "dentista"]) assert.equal(tabAllowed(role, "cadcam"), true);
});

test("la pestaña, el visor y la migración existen", () => {
  assert.match(read("app/page.tsx"), /\{value:"cadcam",label:"CAD\/CAM"/);
  assert.match(read("app/page.tsx"), /<TabsContent value="cadcam">/);
  const viewer = read("components/cad-viewer.tsx");
  for (const loader of ["STLLoader", "PLYLoader", "OBJLoader", "OrbitControls"]) assert.match(viewer, new RegExp(loader));
  assert.match(viewer, /disconnect\(\)/);
  assert.match(viewer, /renderer\.dispose\(\)/);
  const migration = read("drizzle/0045_cadcam_files.sql");
  for (const column of ["owner_id", "patient_id", "object_key", "format", "size", "arch", "job", "software", "teeth", "status"]) assert.match(migration, new RegExp(column));
  assert.match(read("lib/drive-backup-tables.ts"), /cadcam_files:/);
  assert.match(read("lib/help-guide.ts"), /id: "cadcam"/);
});
