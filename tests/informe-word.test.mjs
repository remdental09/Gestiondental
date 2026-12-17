import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { wordKind, wordToPdf, docText, docxContent, docxParagraphs, odtParagraphs, rtfText, wordAttachmentsAsPdf, pdfNameFor } from "../lib/word-report.ts";
import { pickInboxFiles } from "../lib/inbound-mail.ts";

// Informes ficticios hechos con LibreOffice (Word 97-2003 y Word 2007+), sin datos de pacientes reales.
const doc = new Uint8Array(readFileSync(new URL("./fixtures/informe-ficticio.doc", import.meta.url)));
const docx = new Uint8Array(readFileSync(new URL("./fixtures/informe-ficticio.docx", import.meta.url)));

test("reconoce el Word por su contenido, no por el nombre", () => {
  assert.equal(wordKind(doc), "doc");
  assert.equal(wordKind(docx), "docx");
  assert.equal(wordKind(new TextEncoder().encode("%PDF-1.4 x")), null);
  assert.equal(wordKind(new Uint8Array([0x50, 0x4b, 3, 4, ...new Array(40).fill(0)])), null);
});

test("saca el texto de un .doc con tildes, eñes y comillas", () => {
  const text = docText(doc);
  assert.match(text, /Pieza 3\.6 · Lesión periapical[ ·]*\n/);
  for (const piece of ["INFORME RADIOLÓGICO", "Paciente Ficticio Prueba", "Ñúñez", "Radiografía panorámica", "Pieza 3.6", "Lesión periapical", "“sin otros hallazgos”"]) assert.match(text, new RegExp(piece.replace(/[.*?()]/g, "\\$&")), piece);
});

test("saca el texto de un .docx, con las celdas de tabla en una línea", async () => {
  const result = await wordToPdf(docx, "informe.docx");
  assert.ok(result);
  assert.equal(result.name, "informe.pdf");
  assert.equal(String.fromCharCode(...result.bytes.subarray(0, 5)), "%PDF-");
  const lines = docxParagraphs('<w:body><w:p><w:r><w:t>Hola &amp; chao</w:t><w:tab/><w:t xml:space="preserve"> mundo</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body>');
  assert.equal(lines[0], "Hola & chao     mundo");
  assert.equal(lines[1], "A · B");
  // Una fila de tabla de un .docx real queda en una sola línea.
  assert.ok((await docxContent(docx)).lines.includes("Pieza 3.6 · Lesión periapical"));
});

test("el PDF de un .doc se abre y tiene páginas", async () => {
  const result = await wordToPdf(doc, "Informe Tonino.doc");
  assert.ok(result);
  assert.equal(result.name, "Informe Tonino.pdf");
  const pdf = await PDFDocument.load(result.bytes);
  assert.ok(pdf.getPageCount() >= 1);
});

test("un Word dañado no rompe: queda fuera, igual que un archivo no aceptado", async () => {
  const broken = doc.slice(0, 600);
  assert.equal(await wordToPdf(broken, "roto.doc"), null);
});

test("la bandeja recibe el Word como PDF y deja pasar lo demás igual", async () => {
  const pdf = new TextEncoder().encode("%PDF-1.4 contenido");
  const attachments = await wordAttachmentsAsPdf([
    { filename: "informe.doc", mimeType: "application/msword", content: doc },
    { filename: "informe.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", content: docx.buffer.slice(docx.byteOffset, docx.byteOffset + docx.byteLength) },
    { filename: "otro.pdf", mimeType: "application/pdf", content: pdf },
    { filename: "nota.txt", mimeType: "text/plain", content: "hola" },
  ]);
  const files = pickInboxFiles(attachments);
  assert.deepEqual(files.map(file => [file.name, file.contentType]), [["informe.pdf", "application/pdf"], ["informe.pdf", "application/pdf"], ["otro.pdf", "application/pdf"]]);
  assert.equal(pdfNameFor("x.DOCX"), "x.pdf");
});

test("también LibreOffice (.odt), RTF y texto plano pasan a PDF con su texto", async () => {
  const read = name => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
  const odt = read("informe-ficticio.odt"), rtf = read("informe-ficticio.rtf");
  assert.equal(wordKind(odt), "odt");
  assert.equal(wordKind(rtf), "rtf");
  assert.deepEqual(odtParagraphs('<office:body><text:p>Hola<text:s text:c="2"/>mundo</text:p><table:table><table:table-row><table:table-cell><text:p>A</text:p></table:table-cell><table:table-cell><text:p>B</text:p></table:table-cell></table:table-row></table:table></office:body>'), ["Hola  mundo", "A · B"]);
  const text = rtfText(Array.from(rtf, b => String.fromCharCode(b)).join(""));
  for (const piece of ["INFORME RADIOLÓGICO", "Ñúñez", "Pieza 3.6 · Lesión periapical", "“sin otros hallazgos”"]) assert.ok(text.includes(piece), piece);
  assert.ok(!text.includes("Times New Roman"), "la tabla de fuentes no se cuela al texto");
  // Un .txt no tiene firma: se acepta solo por el nombre; en Latin-1 (Windows) también se lee bien.
  const latin = new Uint8Array([0x52, 0x61, 0x64, 0x69, 0x6f, 0x67, 0x72, 0x61, 0x66, 0xed, 0x61]);
  assert.equal(wordKind(latin), null);
  assert.equal(wordKind(latin, "informe.txt"), "txt");
  for (const [bytes, name] of [[odt, "a.odt"], [rtf, "b.rtf"], [latin, "c.txt"]]) {
    const result = await wordToPdf(bytes, name);
    assert.ok(result, name);
    assert.ok((await PDFDocument.load(result.bytes)).getPageCount() >= 1);
  }
});

test("la bandeja acepta fotos WebP", () => {
  const webp = new Uint8Array([...new TextEncoder().encode("RIFF"), 0x30, 0, 0, 0, ...new TextEncoder().encode("WEBPVP8 "), ...new Array(40).fill(1)]);
  const [file] = pickInboxFiles([{ filename: "", content: webp }]);
  assert.equal(file.contentType, "image/webp");
  assert.equal(file.name, "informe-1.webp");
});
