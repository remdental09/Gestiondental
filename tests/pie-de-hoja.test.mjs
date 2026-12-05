import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getDocumentProxy } from "unpdf";
import { buildDocumentPdf } from "../lib/document-pdf.ts";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const base = {
  title: "Receta", clinicName: "Clínica de prueba", clinicLines: [], doctorName: "Profesional de prueba", doctorLines: ["Cirujano dentista"],
  patientLines: ["Paciente: Ficticio"], issuedDate: "1 de enero de 2026",
  verification: { url: "https://speakdent.cl/api/verificar?t=abc", code: "AAAA-BBBB", text: "Escanee para verificar." },
};
async function verificationPosition(lines) {
  const pdf = await getDocumentProxy(await buildDocumentPdf({ ...base, sections: [{ lines }] }));
  const page = await pdf.getPage(pdf.numPages);
  const item = (await page.getTextContent()).items.find(i => i.str?.startsWith("VERIFICACIÓN"));
  return { pages: pdf.numPages, y: item.transform[5] };
}

test("PDF: la verificación queda al pie, con receta corta o de varias páginas", async () => {
  const corta = await verificationPosition(["Un medicamento"]);
  const larga = await verificationPosition(Array.from({ length: 70 }, (_, i) => `Línea ${i}`));
  assert.equal(corta.pages, 1);
  assert.ok(larga.pages > 1);
  assert.ok(corta.y < 130, `al pie (y=${corta.y})`);
  assert.equal(Math.round(larga.y), Math.round(corta.y));
});

test("impresión: firma y verificación ancladas al pie de la hoja", () => {
  const panel = read("components/documentation-panel.tsx");
  assert.match(panel, /data-print-sheet=""/);
  assert.match(panel, /<div data-print-foot="">/);
  assert.match(read("app/globals.css"), /\[data-print-sheet\]>\[data-print-foot\]\{margin-top:auto\}/);
});
