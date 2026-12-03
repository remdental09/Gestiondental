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
  assert.match(route, /sameOrigin\(request\)/);
  assert.match(read("app/cadcam-server.ts"), /request\.headers\.get\("origin"\) === new URL\(request\.url\)\.origin/);
  assert.match(route, /content-length/);
  assert.match(route, /stored\.size !== size/);
  assert.match(route, /checkUploadQuota/);
  assert.match(route, /env\.BUCKET\.put\(key, request\.body/);
  const file = read("app/api/cadcam/[id]/route.ts");
  const headers = read("app/cadcam-server.ts");
  assert.match(headers, /application\/octet-stream/);
  assert.match(headers, /nosniff/);
  assert.match(headers, /attachment/);
  assert.match(file, /downloadHeaders/);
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

test("enlaces de Drive: solo carpetas de drive.google.com", async () => {
  const { driveFolderIdFromUrl } = await import("../lib/cadcam.ts");
  assert.equal(driveFolderIdFromUrl("https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp?usp=sharing"), "1AbCdEfGhIjKlMnOp");
  assert.equal(driveFolderIdFromUrl("https://drive.google.com/drive/u/0/folders/1AbCdEfGhIjKlMnOp"), "1AbCdEfGhIjKlMnOp");
  assert.equal(driveFolderIdFromUrl("https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp"), "1AbCdEfGhIjKlMnOp");
  for (const bad of ["http://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp", "https://evil.com/drive/folders/1AbCdEfGhIjKlMnOp", "https://drive.google.com/drive/folders/x", "hola", "", null]) assert.equal(driveFolderIdFromUrl(bad), "", String(bad));
});

test("rutas de carpeta: sin escapes ni rutas raras", async () => {
  const { cleanRelativePath, driveQuote, patientFolderName } = await import("../lib/cadcam.ts");
  assert.deepEqual(cleanRelativePath("pieza 11/corona.stl"), ["pieza 11", "corona.stl"]);
  assert.deepEqual(cleanRelativePath("a\\b\\c.ply"), ["a", "b", "c.ply"]);
  for (const bad of ["../x.stl", "a/../b.stl", "", "///", "a/\u0000b", Array(9).fill("a").join("/"), "x".repeat(200)]) assert.equal(cleanRelativePath(bad), null, bad);
  assert.equal(driveQuote("O'Brien\\x"), "'O\\'Brien\\\\x'");
  assert.equal(patientFolderName("Ana / Pérez: <x>", 12), "Ana Pérez x (ficha 12)");
  assert.equal(patientFolderName("   ", 3), "Paciente (ficha 3)");
});

test("recorrido de carpetas: rutas, límites y papelera", async () => {
  const { walkTree, isInsideFolder, TREE_MAX_ENTRIES } = await import("../lib/cadcam-tree.ts");
  const tree = { root: [{ id: "f1", name: "pieza", mimeType: "application/vnd.google-apps.folder" }, { id: "a", name: "caso.xml", size: "10" }, { id: "t", name: "viejo.stl", trashed: true }], f1: [{ id: "b", name: "corona.stl", size: "2048" }] };
  const out = await walkTree(async id => tree[id] ?? [], "root");
  assert.deepEqual(out.entries.map(entry => entry.path), ["caso.xml", "pieza/corona.stl"]);
  assert.equal(out.entries[1].size, 2048);
  assert.equal(TREE_MAX_ENTRIES, 300);
  const parents = { b: ["f1"], f1: ["root"], z: ["otra"], otra: [] };
  assert.equal(await isInsideFolder(async id => parents[id] ?? null, "b", "root"), true);
  assert.equal(await isInsideFolder(async id => parents[id] ?? null, "z", "root"), false);
});

test("Drive: estructura por paciente, sin permisos nuevos y sin borrar en Drive", () => {
  const drive = read("app/cadcam-drive.ts");
  assert.match(drive, /SpeakDent CAD-CAM/);
  assert.match(drive, /patientFolderName/);
  assert.match(drive, /FixedLengthStream/);
  assert.match(read("lib/cadcam-tree.ts"), /export async function walkTree/);
  assert.match(drive, /isInsideFolder/);
  assert.doesNotMatch(drive, /method: "DELETE"/);
  assert.doesNotMatch(read("app/drive-oauth.ts"), /auth\/drive(?!\.file)["'\s]/);
  const archivo = read("app/api/cadcam/[id]/archivo/route.ts");
  assert.match(archivo, /insideFolder/);
  assert.match(archivo, /cleanRelativePath/);
  assert.match(archivo, /sameOrigin/);
  assert.match(read("app/api/cadcam/enlace/route.ts"), /driveFolderIdFromUrl/);
  assert.match(read("app/api/cadcam/carpeta/route.ts"), /driveCreateFolder/);
  assert.match(read("app/api/cadcam/[id]/route.ts"), /keptInDrive/);
  assert.doesNotMatch(read("app/api/cadcam/[id]/route.ts"), /driveApi|method: "DELETE"/);
  assert.match(read("app/api/cadcam/route.ts"), /storage === "drive"/);
  assert.match(read("lib/space-quota.ts"), /storage = 'app'/);
  assert.match(read("lib/public-pages.ts"), /SpeakDent CAD-CAM/);
  for (const column of ["storage", "drive_id", "is_folder"]) assert.match(read("drizzle/0046_cadcam_drive.sql"), new RegExp(column));
  assert.match(read("drizzle/0046_cadcam_drive.sql"), /cadcam_drive_folders/);
});

test("el panel ofrece guardar en la app o en Drive, carpetas y enlaces, y muestra el espacio", () => {
  const panel = read("components/cadcam-panel.tsx");
  for (const text of ["cadcam-space", "Mi Google Drive", "Una carpeta", "Enlazar carpeta de Drive", "webkitdirectory", "/api/cadcam/carpeta", "/api/cadcam/estado", "/contenido", "Abrir en Drive"]) assert.ok(panel.includes(text), text);
  assert.match(panel, /isApple/);
  for (const role of ["recepcion", "asistente"]) for (const path of ["/api/cadcam/estado", "/api/cadcam/carpeta", "/api/cadcam/enlace", "/api/cadcam/3/archivo", "/api/cadcam/3/contenido"]) assert.ok(apiDenied(role, "POST", path) && apiDenied(role, "GET", path), `${role} ${path}`);
});

test("elegir de Drive: el selector solo se ofrece con clave, y lo vinculado se valida contra Drive", async () => {
  const { cadcamItem, CADCAM_VIEW_MAX_BYTES } = await import("../lib/cadcam.ts");
  const row = { id: 1, patient_id: 2, kind: "escaneo", name: "a.stl", format: "stl", size: 10, taken_on: "", arch: "", source: "", job: "", software: "", teeth: "", status: "", note: "", added_at: "", storage: "drive", drive_id: "1AbCdEfGhIjKl", is_folder: 0, object_key: "" };
  assert.equal(cadcamItem(row).viewable, true);
  assert.equal(cadcamItem({ ...row, size: CADCAM_VIEW_MAX_BYTES + 1 }).viewable, false);
  assert.equal(cadcamItem(row).driveUrl, "https://drive.google.com/file/d/1AbCdEfGhIjKl/view");
  const oauth = read("app/drive-oauth.ts");
  assert.match(oauth, /GOOGLE_PICKER_API_KEY/);
  assert.match(oauth, /drivePickerEnabled/);
  assert.match(oauth, /clientId\.split\("-"\)\[0\]/);
  const link = read("app/api/cadcam/vincular/route.ts");
  for (const piece of ["sameOrigin", "driveFileInfo", "es una carpeta", "formato no aceptado", "ya estaba vinculado", "MAX_PER_CALL", "owner_id = ? AND patient_id = ? AND drive_id = ?"]) assert.ok(link.includes(piece), piece);
  assert.match(read("app/api/cadcam/estado/route.ts"), /picker: Boolean\(email\) && drivePickerEnabled\(\)/);
  const loader = read("components/drive-picker.ts");
  for (const piece of ["apis.google.com/js/api.js", "setIncludeFolders(false)", "MULTISELECT_ENABLED", "setAppId"]) assert.ok(loader.includes(piece), piece);
  const panel = read("components/cadcam-panel.tsx");
  for (const piece of ["Elegir de mi Drive", "/api/cadcam/vincular", "/api/cadcam/picker", "space?.drive.picker"]) assert.ok(panel.includes(piece), piece);
  for (const role of ["recepcion", "asistente"]) for (const path of ["/api/cadcam/picker", "/api/cadcam/vincular"]) assert.ok(apiDenied(role, "GET", path) && apiDenied(role, "POST", path), `${role} ${path}`);
});

test("CAD/CAM: globo de instrucciones junto a «Subir escaneo/diseño»", () => {
  const help = readFileSync(new URL("../components/cadcam-help.tsx", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../components/cadcam-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /<CadcamHelp kind=\{kind\}/);
  assert.match(help, /Elegir de mi Drive/);
  assert.match(help, /pointerType === "mouse"/);
});

test("CAD/CAM: el selector de Drive navega carpetas y permite subir desde el computador", () => {
  const picker = readFileSync(new URL("../components/drive-picker.ts", import.meta.url), "utf8");
  assert.match(picker, /setIncludeFolders\(true\)\.setSelectFolderEnabled\(false\)/);
  assert.match(picker, /DocsUploadView/);
  assert.match(picker, /Compartidos conmigo/);
});
