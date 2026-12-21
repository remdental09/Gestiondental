import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { DEFAULT_FORMAT, PALETTES, checkBudgetFormat, clinicContactGroups, clinicContactParts, clinicForBudget, decodeBudgetFormat, formatForPdf, luminance, previewActions } from "../lib/budget-format.ts";
import { buildBudgetPdf, itemZoneText, pdfColors } from "../lib/budget-pdf.ts";

const base = {
  budget: { id: 7, title: "Plan", date: "17 nov 2026", items: [{ label: "Destartraje", amount: 45000, zone: "perm:boca" }, { label: "Implante", amount: 790000, teeth: [36] }] },
  patientName: "Paciente Ejemplo", professionalName: "Dr(a). Ana Pérez", professionalSpecialty: "Periodoncia", professionalDocument: "12.345.678-5",
  clinicName: "Una clínica con un nombre bastante largo para la cabecera del documento",
};

test("formato: paletas listas, colores propios oscuros y valores por defecto", () => {
  assert.deepEqual(decodeBudgetFormat(null), DEFAULT_FORMAT);
  assert.deepEqual(decodeBudgetFormat("{dañado"), DEFAULT_FORMAT);
  const azul = checkBudgetFormat({ palette: "azul", primary: "#ffffff" });
  assert.ok(azul.ok && azul.format.primary === PALETTES.azul.primary, "una paleta lista ignora colores enviados");
  const claro = checkBudgetFormat({ palette: "propio", primary: "#ffee00", accent: "#000000" });
  assert.equal(claro.ok, false, "un principal claro dejaría ilegible el texto blanco");
  const propio = checkBudgetFormat({ palette: "propio", primary: "#123456", accent: "#ABCDEF" });
  assert.ok(propio.ok && propio.format.accent === "#abcdef");
  for (const [key, p] of Object.entries(PALETTES)) if (key !== "blanco") assert.ok(luminance(p.primary) <= 0.2, p.label);
  const nota = checkBudgetFormat({ note: " Válido 30 días \n\n\nPago en cuotas ", namePosition: "raro" });
  assert.ok(nota.ok && nota.format.note === "Válido 30 días\nPago en cuotas" && nota.format.namePosition === "ambos");
});

test("PDF: se genera con cada posición del nombre, con o sin numeración chilena y con nota propia", async () => {
  for (const namePosition of ["ambos", "cabecera", "firma"]) {
    const checked = checkBudgetFormat({ palette: "verde", namePosition, note: "Válido por 30 días.", keepDefaultNotes: false, registry: "123456", showTitles: true });
    const bytes = await buildBudgetPdf({ ...base, format: checked.format, professionalTitles: "Magíster" });
    const doc = await PDFDocument.load(bytes);
    assert.ok(doc.getPageCount() >= 1, namePosition);
  }
  const withLogo = await buildBudgetPdf({ ...base, logo: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" });
  assert.ok((await PDFDocument.load(withLogo)).getPageCount() >= 1, "con logo PNG");
  const badLogo = await buildBudgetPdf({ ...base, logo: "data:image/png;base64,AAAA" });
  assert.ok(badLogo.length > 1000, "un logo dañado se omite sin romper el PDF");
  assert.equal(itemZoneText({ label: "x", amount: 1, teeth: [36] }, false), "Piezas 3.6".replace("Piezas", "Pieza"));
  assert.equal(itemZoneText({ label: "x", amount: 1, teeth: [36] }), "Pieza 3.6 · Chile 30");
});

test("el formato es del profesional que arma el presupuesto, y el logo es de la clínica", () => {
  const mail = readFileSync(new URL("../app/budget-mail.ts", import.meta.url), "utf8");
  assert.match(mail, /loadBudgetFormat\(professionalId\)/);
  assert.match(mail, /loadClinic\(ownerId\)/);
  const route = readFileSync(new URL("../app/api/presupuesto/formato/route.ts", import.meta.url), "utf8");
  assert.match(route, /saveBudgetFormat\(personalId, checked\.format\)/, "se guarda en el id personal, no en el de la clínica");
  assert.doesNotMatch(route, /patients|SELECT/, "la vista previa no lee pacientes reales");
});

test("formato: rechaza nombres heredados como paleta, acentos casi blancos y más de 8 líneas de notas", () => {
  assert.equal(checkBudgetFormat({ palette: "__proto__" }).format.palette, DEFAULT_FORMAT.palette);
  assert.equal(checkBudgetFormat({ palette: "toString" }).format.palette, DEFAULT_FORMAT.palette);
  assert.equal(checkBudgetFormat({ palette: "propio", primary: "#2a1f4d", accent: "#ffffff" }).ok, false);
  assert.equal(checkBudgetFormat({ note: Array.from({ length: 9 }, (_, i) => `n${i}`).join("\n") }).ok, false);
});

test("vista previa: el borrador solo se aplica a quien armó el presupuesto", () => {
  const saved = { ...DEFAULT_FORMAT, note: "guardado" }, draft = { ...DEFAULT_FORMAT, note: "borrador", palette: "azul" };
  assert.deepEqual(formatForPdf(saved, { viewerId: "ana", format: draft }, "ana"), { format: draft, editable: true });
  assert.deepEqual(formatForPdf(saved, { viewerId: "titular", format: draft }, "ana"), { format: saved, editable: false });
  assert.deepEqual(formatForPdf(saved, undefined, "ana"), { format: saved, editable: false });
});

test("el diálogo de vista previa muestra el PDF real, no una maqueta HTML", () => {
  const source = readFileSync(new URL("../components/budget-print-dialog.tsx", import.meta.url), "utf8");
  assert.match(source, /\/api\/presupuesto\/pdf/);
  assert.match(source, /<iframe/);
  assert.doesNotMatch(source, /budget-print-document/);
  assert.match(source, /BudgetFormatEditor/);
});

test("el borrador del diseño se arma con el mismo PDF que se entrega: colores propios cambian la cabecera", async () => {
  const a = await buildBudgetPdf({ ...base, format: { ...DEFAULT_FORMAT } });
  const b = await buildBudgetPdf({ ...base, format: checkBudgetFormat({ palette: "verde" }).format });
  assert.notDeepEqual(Buffer.from(a), Buffer.from(b));
});

test("vista previa: descargar y enviar solo con el PDF al día; enviar además sin cambios sin guardar ni diseño inválido", () => {
  const ok = { inSync: true, hasPdf: true, problem: false, canEdit: true, dirty: false, invalid: false };
  assert.deepEqual(previewActions(ok), { canDownload: true, canSend: true });
  assert.deepEqual(previewActions({ ...ok, dirty: true }), { canDownload: true, canSend: false }, "cambios sin guardar: se baja lo que se ve, no se envía");
  assert.deepEqual(previewActions({ ...ok, inSync: false }), { canDownload: false, canSend: false }, "mientras se rearma, nada");
  assert.deepEqual(previewActions({ ...ok, invalid: true, dirty: true }), { canDownload: false, canSend: false }, "diseño inválido: la vista quedó vieja");
  assert.deepEqual(previewActions({ ...ok, problem: true }), { canDownload: false, canSend: false });
  assert.deepEqual(previewActions({ ...ok, canEdit: false, dirty: true }), { canDownload: true, canSend: true }, "sin editor (otro autor) no hay borrador que guardar");
});

const CLINIC = { name: "Centro Dental Viña Norte", rut: "76.123.456-7", address: "Av. Libertad 1234", city: "Viña del Mar", phone: "+56 9 1234 5678", email: "Contacto@DentalVina.cl", web: "https://www.dentalvina.cl/" };

test("datos de la clínica: se limpian, el correo se valida y la ubicación por defecto es no mostrarlos", () => {
  const f = checkBudgetFormat({ clinic: CLINIC, clinicPlacement: "firma" }).format;
  assert.equal(f.clinic.email, "contacto@dentalvina.cl");
  assert.equal(f.clinic.web, "www.dentalvina.cl");
  assert.equal(f.clinicPlacement, "firma");
  assert.equal(checkBudgetFormat({ clinic: { email: "no-es-correo" } }).ok, false);
  assert.equal(checkBudgetFormat({ clinicPlacement: "__proto__" }).format.clinicPlacement, "no");
  assert.equal(DEFAULT_FORMAT.clinicPlacement, "no");
  assert.deepEqual(decodeBudgetFormat(JSON.stringify({ palette: "azul" })).clinic, { name: "", rut: "", address: "", city: "", phone: "", email: "", web: "" }, "formatos guardados antes siguen funcionando");
  const nb = text => text.replace(/ /g, "\u00A0");
  assert.deepEqual(clinicContactParts(f.clinic), [nb("RUT clínica 76.123.456-7"), "Av. Libertad 1234, Viña del Mar", nb("Tel. +56 9 1234 5678"), "contacto@dentalvina.cl", "www.dentalvina.cl"], "teléfono y RUT con espacio duro: no se parten");
  assert.deepEqual(clinicContactGroups(f.clinic).map(g => g.length), [2, 3], "dos grupos: el teléfono y el correo tienen su propia línea");
  assert.equal(checkBudgetFormat({ clinic: { city: "Vin\u0303a\u200B" } }).format.clinic.city, "Viña", "NFC y sin caracteres invisibles");
});

test("datos de la clínica en el PDF: salen donde el dentista elige y el nombre propio reemplaza al de arriba", async () => {
  const textOf = async placement => {
    const bytes = await buildBudgetPdf({ ...base, format: checkBudgetFormat({ clinic: CLINIC, clinicPlacement: placement }).format });
    const doc = await PDFDocument.load(bytes);
    return { pages: doc.getPageCount(), raw: Buffer.from(bytes).toString("latin1") };
  };
  for (const placement of ["cabecera", "paciente", "firma", "pie"]) {
    const { pages } = await textOf(placement);
    assert.equal(pages, 1, placement);
  }
  const without = await buildBudgetPdf({ ...base, format: checkBudgetFormat({ clinic: CLINIC, clinicPlacement: "no" }).format });
  const withFoot = await buildBudgetPdf({ ...base, format: checkBudgetFormat({ clinic: CLINIC, clinicPlacement: "pie" }).format });
  assert.notDeepEqual(Buffer.from(without), Buffer.from(withFoot));
  const plain = await buildBudgetPdf({ ...base, format: { ...DEFAULT_FORMAT }, issuedAt: new Date("2026-11-17T12:00:00Z") });
  const noClinic = await buildBudgetPdf({ ...base, format: checkBudgetFormat({ clinic: { ...CLINIC, name: "" }, clinicPlacement: "no" }).format, issuedAt: new Date("2026-11-17T12:00:00Z") });
  assert.deepEqual(Buffer.from(noClinic), Buffer.from(plain), "con «No mostrar» y sin nombre propio, el PDF queda como antes");
});

test("con la misma hora de emisión el PDF sale igual byte a byte, aunque el reloj avance", async t => {
  const issuedAt = new Date("2026-11-17T12:00:00Z");
  const build = async now => {
    t.mock.timers.enable({ apis: ["Date"], now: new Date(now) });
    try { return Buffer.from(await buildBudgetPdf({ ...base, format: { ...DEFAULT_FORMAT }, issuedAt })); }
    finally { t.mock.timers.reset(); }
  };
  // Horas con distinta cantidad de dígitos repetidos: antes cambiaban la compresión y el tamaño en un byte.
  const first = await build("2026-12-11T04:28:34Z");
  for (const now of ["2026-12-11T04:28:35Z", "2027-01-01T00:00:00Z", "2026-12-31T23:59:59Z"]) {
    assert.deepEqual(await build(now), first, now);
  }
  const { PDFDocument: Doc } = await import("pdf-lib");
  const doc = await Doc.load(first, { updateMetadata: false });
  assert.equal(doc.getModificationDate()?.toISOString(), issuedAt.toISOString(), "la fecha de modificación es la de emisión, no la del reloj");
  assert.equal(doc.getCreationDate()?.toISOString(), issuedAt.toISOString());
});

test("la vista previa tiene botón Imprimir que imprime el mismo PDF mostrado", () => {
  const source = readFileSync(new URL("../components/budget-print-dialog.tsx", import.meta.url), "utf8");
  assert.match(source, /data-testid="budget-print"/);
  assert.match(source, /frame\.print\(\)/);
});

test("formato por defecto: el caso común (subtítulo en 2 líneas + correo de envío) sigue en una hoja, como antes", async () => {
  const items = Array.from({ length: 4 }, (_, i) => ({ label: "Prestación " + i, amount: 100000 }));
  const bytes = await buildBudgetPdf({ budget: { id: 1, title: "Plan", date: "1 nov 2026", items }, patientName: "Paciente", professionalName: "Dr. Luis Paul Rodríguez Murga",
    professionalDocument: "13.051.751-K", professionalSpecialty: "Rehabilitación oral e implantología", contactEmail: "lpaulr@gmail.com", format: { ...DEFAULT_FORMAT } });
  assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1);
});

test("sin condiciones, la firma no queda sola en otra hoja: la última hoja también lleva el total", async () => {
  const { PDFArray, decodePDFRawStream } = await import("pdf-lib");
  for (const count of [5, 6, 18, 19, 31, 32]) {
    const items = Array.from({ length: count }, (_, i) => ({ label: "Prestación " + i, amount: 50000 }));
    const bytes = await buildBudgetPdf({ budget: { id: 1, title: "Plan", date: "1 nov 2026", items }, patientName: "P", professionalName: "Dra. Ana", format: { ...DEFAULT_FORMAT, keepDefaultNotes: false } });
    const doc = await PDFDocument.load(bytes);
    const contents = doc.getPage(doc.getPageCount() - 1).node.Contents();
    const streams = contents instanceof PDFArray ? contents.asArray().map(ref => doc.context.lookup(ref)) : [contents];
    const drawn = streams.map(stream => Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1")).join("");
    assert.ok(drawn.includes(Buffer.from("TOTAL", "latin1").toString("hex").toUpperCase()), `${count} prestaciones`);
  }
});

test("en una clínica donde el profesional es invitado salen los datos de ESA clínica, no los de su consulta", () => {
  const mine = checkBudgetFormat({ clinic: CLINIC, clinicPlacement: "pie" }).format;
  assert.equal(clinicForBudget(mine, true, null), mine);
  const there = clinicForBudget(mine, false, { clinicName: "Clínica X", address: "Calle 1", city: "Santiago", phone: "+56 2 2222 2222", email: "x@x.cl" });
  assert.equal(there.clinic.name, "", "el nombre propio no reemplaza al de la clínica anfitriona");
  assert.equal(there.clinic.address, "Calle 1");
  assert.equal(there.clinicPlacement, "pie", "la ubicación sí es la que eligió el profesional");
});


test("paleta blanca predeterminada: persistencia y PDF sin fondos oscuros, texto monocromático", async () => {
  const checked = checkBudgetFormat({ palette: "blanco", primary: "#000000", accent: "#ff0000" });
  assert.ok(checked.ok);
  assert.equal(checked.format.primary, "#ffffff");
  assert.equal(checked.format.accent, "#555555");
  assert.deepEqual(decodeBudgetFormat(JSON.stringify(checked.format)), checked.format);
  assert.equal(DEFAULT_FORMAT.palette, "lila");
  for (const color of Object.values(pdfColors(checked.format))) {
    assert.equal(color.red, color.green);
    assert.equal(color.green, color.blue);
  }
  const { PDFArray, decodePDFRawStream } = await import("pdf-lib");
  for (const mode of ["detailed", "total", "no-prices"]) {
    const bytes = await buildBudgetPdf({ ...base, mode, format: checked.format });
    const doc = await PDFDocument.load(bytes);
    assert.ok(doc.getPageCount() >= 1);
    for (const page of doc.getPages()) {
      const contents = page.node.Contents();
      const streams = contents instanceof PDFArray ? contents.asArray().map(ref => doc.context.lookup(ref)) : [contents];
      const drawn = streams.map(stream => Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1")).join("\n");
      const matches = [...drawn.matchAll(/([\d.]+) ([\d.]+) ([\d.]+) (?:rg|RG)\b/g)];
      assert.ok(matches.length > 0, "se inspeccionan los colores reales del PDF");
      for (const match of matches) {
        assert.equal(Number(match[1]), Number(match[2]), "no usa tintas de color");
        assert.equal(Number(match[2]), Number(match[3]), "no usa tintas de color");
      }
      assert.doesNotMatch(drawn, /595\.28 0 l|595\.28 84 re/, "no dibuja la banda de cabecera a todo el ancho");
    }
  }
  const editor = readFileSync(new URL("../components/budget-format-editor.tsx", import.meta.url), "utf8");
  assert.match(editor, /Object\.keys\(PALETTES\)/);
  assert.match(editor, /format\.palette === "blanco" \? "#000000" : "#ffffff"/);
});

test("QR de la Superintendencia: preferencia personal y PDF respetan la selección", async () => {
  const legacy = decodeBudgetFormat(JSON.stringify({ palette: "azul" }));
  assert.equal(legacy.showHabilitacionQr, true, "conserva el comportamiento anterior");
  const checked = checkBudgetFormat({ showHabilitacionQr: false });
  assert.ok(checked.ok);
  assert.equal(decodeBudgetFormat(JSON.stringify(checked.format)).showHabilitacionQr, false);
  const issuedAt = new Date("2026-11-17T12:00:00Z");
  const habilitacion = { url: "https://emisorcertificados.superdesalud.gob.cl/ValidacionCertificados/?id=12345", regSis: "12345" };
  const verification = { url: "https://example.com/verificacion", code: "ABC" };
  const plain = await buildBudgetPdf({ ...base, issuedAt, verification, format: checked.format });
  const hidden = await buildBudgetPdf({ ...base, issuedAt, verification, habilitacion, format: checked.format });
  const visible = await buildBudgetPdf({ ...base, issuedAt, verification, habilitacion, format: { ...checked.format, showHabilitacionQr: true } });
  assert.deepEqual(Buffer.from(hidden), Buffer.from(plain), "ocultar habilitación conserva el QR del presupuesto");
  assert.notDeepEqual(Buffer.from(visible), Buffer.from(hidden), "al activarlo se incorpora el QR de habilitación");
  assert.ok((await PDFDocument.load(visible)).getPageCount() >= 1);
});
