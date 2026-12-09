import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildImageTree, flattenImageTree, radiographLeaf, cutLeaf, imageForVoice } from "../lib/image-tree.ts";

const img = (id, kind, note, extra = {}) => ({ id, patientId: 1, tooth: null, url: `/i/${id}`, name: `a${id}.jpg`, kind, note, addedAt: "x", size: 1, contentType: "image/jpeg", ...extra });

test("clasifica radiografías por el texto guardado", () => {
  assert.equal(radiographLeaf("Serie periapical completa"), "Serie periapical");
  assert.equal(radiographLeaf("nota · Radiografía bite-wing"), "Bite-wing");
  assert.equal(radiographLeaf("Radiografía periapical"), "Periapical");
  assert.equal(radiographLeaf("Telerradiografía lateral"), "Telerradiografía lateral");
  assert.equal(radiographLeaf("Radiografía de ATM"), "ATM");
  assert.equal(radiographLeaf("sin dato"), "Sin tipo");
});

test("clasifica cortes de tomografía por vista", () => {
  assert.equal(cutLeaf("Transversal"), "Transversal");
  assert.equal(cutLeaf("x · Vista 3D"), "Vista 3D");
  assert.equal(cutLeaf("Tomografía"), "Sin vista");
});

test("árbol ordenado, sin ramas vacías, PDF aparte", () => {
  const tree = buildImageTree([img(1, "Captura CBCT", "Axial"), img(2, "Radiografía", "Radiografía panorámica"), img(3, "Radiografía", "Radiografía periapical"), img(4, "Radiografía", "Radiografía periapical"), img(5, "Radiografía", "doc", { contentType: "application/pdf", name: "a.pdf" })]);
  assert.deepEqual(tree.map(branch => branch.id), ["radiografias", "tomografia", "documentos"]);
  assert.deepEqual(tree[0].leaves.map(leaf => leaf.label), ["Periapical", "Panorámica"]);
  assert.deepEqual(tree[0].leaves[0].images.map(image => image.id), [4, 3]);
  assert.equal(flattenImageTree(tree).length, 5);
  assert.deepEqual(buildImageTree([]), []);
});

test("Ver imágenes abre un lienzo en la misma pantalla, sin ventana emergente", () => {
  const page = readFileSync("components/patient-images.tsx", "utf8");
  assert.match(page, /<ImageLienzo /);
  assert.doesNotMatch(page, /aria-modal/);
  const css = readFileSync("app/globals.css", "utf8");
  assert.match(css, /@keyframes lz-reveal/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.lz/);
});

test("la voz solo selecciona una imagen de la ficha correcta y la muestra en el lienzo", () => {
  const own = [img(1, "Radiografía", "Radiografía panorámica"), img(2, "Radiografía", "Radiografía periapical")];
  assert.equal(imageForVoice(own, 2)?.name, "a2.jpg");
  assert.equal(imageForVoice(own, 3), null);
  assert.equal(imageForVoice(own, 0), null);
  const lienzo = readFileSync("components/image-lienzo.tsx", "utf8");
  assert.match(lienzo, /initialSelectedId/);
  assert.match(lienzo, /No se pudo cargar la imagen/);
});

test("los PDF (informes de tomografía) se pueden subir y pegar", () => {
  const page = readFileSync("components/patient-images.tsx", "utf8");
  assert.match(page, /application\/pdf/);
  assert.match(page, /isPdf = \(file: File\)/);
  assert.match(page, /clipboardSummary/);
  assert.match(page, /Documento PDF/);
});

test("si el iPhone no entrega nada al pegar, el aviso lo explica y manda a Subir", () => {
  const page = readFileSync("components/patient-images.tsx", "utf8");
  assert.match(page, /El iPhone no permite pegar archivos PDF/);
  assert.match(page, /pasteProblem\(event\.clipboardData, "una imagen ni un PDF", "Subir imagen"\)/);
  assert.match(page, /pasteProblem\(event\.clipboardData, "un informe en PDF o imagen", "Subir informe"\)/);
});
