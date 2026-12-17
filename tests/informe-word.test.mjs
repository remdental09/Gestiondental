import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { wordKind, docText, docxContent, docxParagraphs, odtParagraphs, rtfText, documentLines, documentTypeOf, documentExtension, documentLabel, fileDisposition, isDocumentType, DOCUMENT_MIME } from "../lib/word-report.ts";
import { pickInboxFiles } from "../lib/inbound-mail.ts";

// Informes ficticios hechos con LibreOffice, sin datos de pacientes reales. Se guardan tal como llegan; solo se lee su texto.
const read = name => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
const doc = read("informe-ficticio.doc"), docx = read("informe-ficticio.docx"), odt = read("informe-ficticio.odt"), rtf = read("informe-ficticio.rtf");
const pdf = new TextEncoder().encode("%PDF-1.4 contenido");

test("reconoce el documento por su contenido, no por el nombre", () => {
  assert.equal(wordKind(doc), "doc");
  assert.equal(wordKind(docx), "docx");
  assert.equal(wordKind(odt), "odt");
  assert.equal(wordKind(rtf), "rtf");
  assert.equal(wordKind(pdf), null);
  assert.equal(wordKind(new Uint8Array([0x50, 0x4b, 3, 4, ...new Array(40).fill(0)])), null);
  const latin = new Uint8Array([0x52, 0x61, 0x64, 0x69, 0x6f, 0x67, 0x72, 0x61, 0x66, 0xed, 0x61]);
  assert.equal(wordKind(latin), null, "un .txt solo se acepta por el nombre");
  assert.equal(wordKind(latin, "informe.txt"), "txt");
});

test("saca el texto de un .doc con tildes, eñes y comillas", () => {
  const text = docText(doc);
  for (const piece of ["INFORME RADIOLÓGICO", "Paciente Ficticio Prueba", "Ñúñez", "Radiografía panorámica", "“sin otros hallazgos”"]) assert.ok(text.includes(piece), piece);
  assert.match(text, /Pieza 3\.6 · Lesión periapical[ ·]*\n/);
});

test("saca el texto de .docx, .odt y .rtf con las celdas de tabla en una línea", async () => {
  for (const [bytes, type] of [[docx, DOCUMENT_MIME.docx], [odt, DOCUMENT_MIME.odt], [rtf, DOCUMENT_MIME.rtf], [doc, DOCUMENT_MIME.doc]]) {
    const lines = await documentLines(bytes, type);
    assert.ok(lines, type);
    for (const piece of ["INFORME RADIOLÓGICO", "Ñúñez", "Pieza 3.6 · Lesión periapical", "“sin otros hallazgos”"]) assert.ok(lines.join("\n").includes(piece), `${type}: ${piece}`);
    assert.ok(!lines.join("\n").includes("Times New Roman"), "la tabla de fuentes no se cuela al texto");
  }
  assert.ok((await docxContent(docx)).lines.includes("Pieza 3.6 · Lesión periapical"));
  assert.equal(docxParagraphs('<w:body><w:p><w:r><w:t>Hola &amp; chao</w:t><w:tab/><w:t xml:space="preserve"> mundo</w:t></w:r></w:p></w:body>')[0], "Hola & chao     mundo");
  assert.deepEqual(odtParagraphs('<office:body><text:p>Hola<text:s text:c="2"/>mundo</text:p></office:body>'), ["Hola  mundo"]);
  assert.ok(rtfText("{\\rtf1{\\fonttbl{\\f0 Arial;}}Hola\\par chao}").includes("chao"));
});

test("un documento dañado o de otro tipo no se lee y no rompe", async () => {
  assert.equal(await documentLines(doc.slice(0, 600), DOCUMENT_MIME.doc), null);
  assert.equal(await documentLines(pdf, "application/pdf"), null);
});

test("la bandeja guarda el Word tal como llega (con su tipo y su extensión) y deja pasar lo demás", () => {
  const files = pickInboxFiles([
    { filename: "informe.doc", mimeType: "application/msword", content: doc },
    { filename: "", mimeType: "", content: docx.buffer.slice(docx.byteOffset, docx.byteOffset + docx.byteLength) },
    { filename: "informe.odt", content: odt },
    { filename: "otro.pdf", mimeType: "application/pdf", content: pdf },
    { filename: "falso.doc", mimeType: "application/msword", content: new TextEncoder().encode("<html>no soy word</html>") },
  ]);
  assert.deepEqual(files.map(file => [file.name, file.contentType]), [
    ["informe.doc", DOCUMENT_MIME.doc], ["informe-2.docx", DOCUMENT_MIME.docx], ["informe.odt", DOCUMENT_MIME.odt], ["otro.pdf", "application/pdf"],
  ]);
  assert.deepEqual(files[0].bytes, doc, "los bytes no se tocan");
  // Por correo un .txt suelto no es un informe; subido a mano sí.
  const txt = new TextEncoder().encode("Informe en texto");
  assert.equal(pickInboxFiles([{ filename: "a.txt", content: txt }], { skipSignatureImages: true }).length, 0);
  assert.equal(pickInboxFiles([{ filename: "a.txt", content: txt }])[0].contentType, "text/plain");
});

test("la bandeja acepta fotos WebP", () => {
  const webp = new Uint8Array([...new TextEncoder().encode("RIFF"), 0x30, 0, 0, 0, ...new TextEncoder().encode("WEBPVP8 "), ...new Array(40).fill(1)]);
  const [file] = pickInboxFiles([{ filename: "", content: webp }]);
  assert.equal(file.contentType, "image/webp");
  assert.equal(file.name, "informe-1.webp");
});

test("un documento se descarga con su nombre y extensión; PDF e imágenes se ven dentro de la app", () => {
  assert.ok(isDocumentType(DOCUMENT_MIME.docx) && !isDocumentType("application/pdf"));
  assert.equal(documentExtension(DOCUMENT_MIME.doc), ".doc");
  assert.equal(documentLabel(DOCUMENT_MIME.docx), "Word");
  assert.equal(fileDisposition("application/pdf", "x.pdf"), "inline");
  assert.equal(fileDisposition("image/png", "x.png"), "inline");
  assert.match(fileDisposition(DOCUMENT_MIME.doc, "Informe Ñúñez"), /^attachment; filename="Informe Nunez\.doc"; filename\*=UTF-8''Informe%20%C3%91%C3%BA%C3%B1ez\.doc$/);
  assert.equal(documentTypeOf(doc, "x"), DOCUMENT_MIME.doc);
});

test("el servidor guarda y lee el archivo original y la IA recibe solo su texto", () => {
  const src = f => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  assert.match(src("app/api/inbox/route.ts"), /pickInboxFiles\(\[\{ filename: String\(data\.get\("name"\)/);
  assert.match(src("app/api/images/route.ts"), /documentTypeOf\(/);
  assert.match(src("app/api/inbox/[id]/route.ts"), /fileDisposition\(row\.content_type, row\.name\)/);
  assert.match(src("app/report-ai.ts"), /isDocumentType\(contentType\)[\s\S]*documentLines\(bytes, contentType\)/);
});

test("un .docx lleva también encabezado y pie (ahí suelen estar el centro y quien firma)", async () => {
  const lines = await documentLines(read("informe-ficticio-pie.docx"), DOCUMENT_MIME.docx);
  assert.deepEqual(lines, ["Centro Ejemplo", "Informe ficticio de prueba", "Firma: Dra. Ejemplo, Radióloga"]);
});

test("un .docx chico que se expande enormemente no agota la memoria: se rechaza", async () => {
  const bomb = read("bomba-ficticia.docx");
  assert.ok(bomb.length < 1024 * 1024, "el archivo comprimido es pequeño");
  assert.equal(await documentLines(bomb, DOCUMENT_MIME.docx), null);
});

test("la búsqueda de horas también acepta 10 minutos (misma regla que agendar)", async () => {
  const { agendaAvailabilityTool } = await import("../app/mcp-agenda.ts").catch(() => ({ agendaAvailabilityTool: null }));
  const src = readFileSync(new URL("../app/mcp-agenda.ts", import.meta.url), "utf8");
  assert.match(src, /minutes: \{ type: "integer", minimum: 10, maximum: 240/);
  assert.ok(agendaAvailabilityTool === null || agendaAvailabilityTool.inputSchema.properties.minutes.minimum === 10);
});
