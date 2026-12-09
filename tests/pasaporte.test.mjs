import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DOCUMENT_LABEL, asDocumentType, displayDocument, documentTypeOf, isValidDocument, patientDocumentText, storedDocument, storedDocumentKind } from "../lib/patient-document.ts";
import { emptyProfile, normalizeProfile, profileHasData } from "../lib/patient-profile.ts";
import { mentionsPassport, prepareLivePatientIntake, registeredMatches, spokenDocument } from "../lib/live-patient-intake.ts";
import { searchPatients } from "../lib/patient-search.ts";
import { autoMap, buildApptRows, buildPatientRows, normalizePassport, normalizeRut } from "../lib/patient-import.ts";
import { patientIntent } from "../lib/niza-manual.ts";

// Datos inventados: ningún número corresponde a un paciente real.
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("pasaporte: tipo propio, sin dígito verificador, guardado limpio", () => {
  assert.equal(asDocumentType("pasaporte"), "pasaporte");
  assert.equal(asDocumentType("Pasaporte"), "pasaporte");
  assert.equal(asDocumentType("passport"), "pasaporte");
  assert.equal(asDocumentType("extranjero"), "extranjero");
  assert.equal(asDocumentType("cualquier cosa"), "rut");
  assert.equal(DOCUMENT_LABEL.pasaporte, "Pasaporte");
  for (const doc of ["AB123456", "pc 123 456", "123456789", "X1234567"]) assert.equal(isValidDocument(doc, "pasaporte"), true, doc);
  for (const doc of ["", "AB", "ABCDEFG", "1".repeat(21)]) assert.equal(isValidDocument(doc, "pasaporte"), false, doc);
  // Un pasaporte numérico no se valida como RUT (no tiene dígito verificador).
  assert.equal(isValidDocument("123456789", "rut"), false);
  assert.equal(storedDocument("ab-123.456", "pasaporte"), "AB123456");
  assert.equal(displayDocument("ab 123 456", "pasaporte"), "AB123456");
  assert.equal(storedDocumentKind("pasaporte"), "pasaporte");
  assert.equal(storedDocumentKind("pasaporte", false), "");
  assert.equal(storedDocumentKind("rut"), "");
});

test("el tipo guardado en la ficha manda; las fichas antiguas se siguen deduciendo", () => {
  assert.equal(documentTypeOf("AB123456", "pasaporte"), "pasaporte");
  assert.equal(documentTypeOf("123456785", "pasaporte"), "pasaporte", "un pasaporte numérico que calza con módulo 11 sigue siendo pasaporte");
  assert.equal(documentTypeOf("123456785"), "rut");
  assert.equal(documentTypeOf("123456785", ""), "rut");
  assert.equal(documentTypeOf("AB123456"), "extranjero");
  assert.equal(documentTypeOf("", "pasaporte"), "rut");
  assert.equal(patientDocumentText("AB123456", "pasaporte", "Perú"), "Pasaporte AB123456 (Perú)");
  assert.equal(patientDocumentText("123456785"), "RUT 12.345.678-5");
  assert.equal(patientDocumentText("123456785", "", "Perú"), "RUT 12.345.678-5");
  assert.equal(patientDocumentText("AB123456"), "Documento AB123456");
  assert.equal(patientDocumentText(""), "");
});

test("los datos adicionales guardan el tipo de documento y el país, compatibles con fichas antiguas", () => {
  assert.equal(emptyProfile().documentType, "");
  assert.equal(normalizeProfile({}).documentType, "", "una ficha anterior al pasaporte no cambia");
  assert.deepEqual([normalizeProfile({ documentType: "pasaporte", documentCountry: "  Perú " }).documentType, normalizeProfile({ documentType: "pasaporte", documentCountry: "  Perú " }).documentCountry], ["pasaporte", "Perú"]);
  assert.equal(normalizeProfile({ documentType: "otro", documentCountry: "Perú" }).documentType, "");
  assert.equal(normalizeProfile({ documentType: "otro", documentCountry: "Perú" }).documentCountry, "", "sin tipo no se guarda país suelto");
  assert.equal(profileHasData(normalizeProfile({ documentType: "pasaporte" })), true);
});

test("Niza: pasaporte deletreado, sin validarlo como RUT", () => {
  assert.deepEqual(spokenDocument("pe ce uno dos tres cuatro cinco seis"), { status: "ok", document: "PC123456" });
  assert.deepEqual(spokenDocument("pasaporte número AB 123 456"), { status: "ok", document: "AB123456" });
  assert.deepEqual(spokenDocument("a be uno dos tres cuatro"), { status: "ok", document: "AB1234" });
  assert.deepEqual(spokenDocument("AB123456"), { status: "ok", document: "AB123456" });
  // «BE 123456» con cifras escritas puede ser B123456 o BE123456: se pregunta, no se elige en silencio.
  assert.deepEqual(spokenDocument("BE 123456"), { status: "confirm", document: "B123456", literal: "BE123456" });
  assert.deepEqual(spokenDocument("pe ce 123456"), { status: "confirm", document: "PC123456", literal: "PECE123456" });
  const ambiguous = prepareLivePatientIntake({ name: "Ana Prueba", rut: "BE 123456", documentType: "pasaporte" }, "2026-12-09");
  assert.equal(ambiguous.fields.rut, undefined);
  assert.match(ambiguous.problems[0].message, /BE123456 o B123456/);
  assert.deepEqual(spokenDocument("doble ve equis nueve ocho siete seis"), { status: "ok", document: "WX9876" });
  assert.equal(spokenDocument("ciento veinte mil").status, "unclear");
  assert.equal(mentionsPassport("su pasaporte es AB123456"), true);
  assert.equal(mentionsPassport("12.345.678 raya 5"), false);

  const intake = prepareLivePatientIntake({ name: "Ana Prueba", rut: "AB 123 456", documentType: "pasaporte", documentCountry: "perú" }, "2026-12-09");
  assert.deepEqual(intake.problems, []);
  assert.deepEqual([intake.fields.rut, intake.fields.docType, intake.fields.documentCountry], ["AB123456", "pasaporte", "Perú"]);
  // Dijo «pasaporte» aunque el modelo no marcó documentType: no se trata como RUT.
  const said = prepareLivePatientIntake({ name: "Ana Prueba", rut: "pasaporte 98765432" }, "2026-12-09");
  assert.deepEqual(said.problems, []);
  assert.deepEqual([said.fields.rut, said.fields.docType], ["98765432", "pasaporte"]);
  const unclear = prepareLivePatientIntake({ name: "Ana Prueba", rut: "ciento veinte mil", documentType: "pasaporte" }, "2026-12-09");
  assert.equal(unclear.problems[0].field, "Pasaporte");
  assert.match(unclear.problems[0].message, /deletree/);
  assert.match(unclear.problems[0].message, /No lo valides como RUT/);
  assert.doesNotMatch(unclear.problems[0].message, /dígito verificador/);
});

test("Niza reconoce al paciente ya ingresado por su pasaporte", () => {
  const patients = [{ id: 1, name: "Ana Prueba Ficticia", rut: "AB123456" }, { id: 2, name: "Juan Ejemplo", rut: "123456785" }];
  assert.deepEqual(registeredMatches({ rut: "AB123456", docType: "pasaporte" }, patients).byRut.map(p => p.id), [1]);
  assert.deepEqual(registeredMatches({ rut: "AB123457", docType: "pasaporte" }, patients).byRut, []);
  assert.equal(patientIntent("Agrégale a Juan Pérez el pasaporte AB123456"), "existente");
  assert.equal(patientIntent("Nuevo ingreso con pasaporte AB123456"), "nuevo");
});

test("el buscador encuentra el pasaporte con o sin espacios", () => {
  const patients = [{ id: 1, name: "Ana Prueba", rut: "AB123456" }, { id: 2, name: "Juan Ejemplo", rut: "123456785" }];
  assert.deepEqual(searchPatients(patients, "AB123456").map(p => p.id), [1]);
  assert.deepEqual(searchPatients(patients, "ab 123 456").map(p => p.id), [1]);
  assert.deepEqual(searchPatients(patients, "12.345.678-5").map(p => p.id), [2]);
});

test("importar planilla: columna Pasaporte y documentos con letras", () => {
  assert.deepEqual(normalizePassport("ab-123456"), { value: "AB123456", valid: true, empty: false, kind: "pasaporte" });
  assert.equal(normalizePassport("AB").valid, false);
  assert.deepEqual(normalizeRut("AB123456"), { value: "AB123456", valid: true, empty: false, kind: "extranjero" });
  assert.equal(normalizeRut("12.345.678-9").valid, false, "un RUT mal escrito sigue siendo error, no pasaporte");
  const headers = ["RUT", "Pasaporte", "Nombre completo"];
  const mapping = autoMap(headers);
  assert.deepEqual(mapping, ["rut", "pasaporte", "nombreCompleto"]);
  const rows = buildPatientRows([["", "XY987654", "Ana Prueba"], ["", "XY987654", "Ana Prueba"], ["12.345.678-5", "", "Juan Ejemplo"], ["", "Z", "Sin Documento"]], mapping, new Set(), 2);
  assert.deepEqual([rows[0].status, rows[0].data.rut, rows[0].data.docKind], ["nuevo", "XY987654", "pasaporte"]);
  assert.equal(rows[1].status, "duplicado");
  assert.deepEqual([rows[2].data.rut, rows[2].data.docKind], ["123456785", undefined]);
  assert.equal(rows[3].status, "error");
  assert.match(rows[3].errors[0], /Pasaporte inválido/);
  const appts = buildApptRows([["", "XY987654", "2026-12-20", "10:00"]], ["rut", "pasaporte", "fechaCita", "horaCita"], new Set(["XY987654"]), 2, new Date("2026-12-09T12:00:00Z"));
  assert.deepEqual(appts[0].errors, []);
  assert.equal(appts[0].rut, "XY987654");
});

test("servidor, ficha, MCP y Niza guardan y muestran el pasaporte", () => {
  const route = read("app/api/clinical/route.ts");
  assert.equal((route.match(/saveDocumentKind\(/g) ?? []).length, 2, "crear y editar paciente guardan el tipo");
  assert.match(route, /isForeignType\(documentType\) \? \(rut \?\? ""\)/);
  const page = read("app/page.tsx");
  assert.equal((page.match(/onCountryChange=\{documentCountry=>changeProfile\(\{documentCountry\}\)\}/g) ?? []).length, 2);
  assert.match(page, /documentTypeOf\(patient\.rut,patient\.profile\?\.documentType\)/);
  assert.match(page, /enum:\["rut","pasaporte","extranjero"\]/);
  assert.match(read("components/patient-document-field.tsx"), /País del pasaporte/);
  const mcp = read("app/mcp/route.ts");
  assert.match(mcp, /passportLike\(query\)/);
  assert.equal((mcp.match(/await rememberDocumentKind\(ownerId/g) ?? []).length, 2);
  assert.match(read("lib/live-patient-intake.ts"), /enum: \["rut", "pasaporte", "extranjero"\]/);
  assert.match(read("app/patient-import-db.ts"), /documentType: draft\.docKind/);
  assert.match(read("docs/NIZA-MANUAL.md"), /pasaporte/);
});
