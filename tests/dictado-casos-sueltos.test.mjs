import test from "node:test";
import assert from "node:assert/strict";
import { proposeFromTranscript } from "../lib/dictation/proposal.ts";
import { itemKey } from "../lib/dictation/coherence-cases.ts";

// Casos sintéticos (sin datos de pacientes) de los fallos sueltos medidos en las evoluciones de prueba.
const propose = async (transcript, chart = []) => (await proposeFromTranscript({ transcript, chart }, null, () => {}, { today: "2026-12-07" })).proposal;
const marked = (p) => p.odontogram.filter((i) => !i.advisory && !i.conflict).map(itemKey).sort();
const all = (p) => p.odontogram.map(itemKey).sort();

test("pilares conectados en plural: «Implante con pilar» en cada pieza (sin marcar si la ficha no muestra el implante)", async () => {
  const sinFicha = await propose("Se conectan pilares en los implantes de las piezas 2.4 y 2.5.");
  assert.deepEqual(all(sinFicha), ["24 Implante con pilar", "25 Implante con pilar"]);
  assert.deepEqual(marked(sinFicha), []);
  const conFicha = await propose("Se conectan pilares en los implantes de las piezas 2.4 y 2.5.", [{ tooth: 24, status: "Implante" }, { tooth: 25, status: "Implante" }]);
  assert.deepEqual(marked(conFicha), ["24 Implante con pilar", "25 Implante con pilar"]);
});

test("caries con caras por pieza y restauración «en las caras comprometidas»", async () => {
  assert.deepEqual(marked(await propose("Se constatan caries profundas en las piezas 2.5, caras oclusal y distal, y 2.6, caras oclusal y mesial.")),
    ["25 D caries", "25 O caries", "26 M caries", "26 O caries"]);
  const p = await propose("Se constatan caries profundas en las piezas 2.5, caras oclusal y distal, y 2.6, caras oclusal y mesial. Se realiza eliminación de caries en las piezas 2.5 y 2.6. Se efectúan restauraciones de resina compuesta en las caras comprometidas.");
  assert.deepEqual(marked(p), ["25 D restored", "25 O restored", "26 M restored", "26 O restored"]);
  // Una cara compartida sigue valiendo para toda la lista.
  assert.deepEqual(marked(await propose("Resina en 1.6 y 1.7 oclusal.")), ["16 O restored", "17 O restored"]);
  assert.deepEqual(marked(await propose("Caries oclusal en 1.6, 1.7 y 2.6.")), ["16 O caries", "17 O caries", "26 O caries"]);
});

test("exodoncia de una pieza y tallado de muñones de otras: solo la extraída queda ausente", async () => {
  const p = await propose("Se realiza exodoncia de la pieza 2.2 y tallado de muñones en las piezas 1.2, 1.1 y 2.3.");
  assert.deepEqual(marked(p), ["22 Ausente"]);
});

test("fístula cerrada no es absceso vigente; fístula activa sí", async () => {
  assert.deepEqual(marked(await propose("Se observa fístula cerrada en la pieza 2.6.")), []);
  assert.deepEqual(marked(await propose("Pieza 2.6 con fístula activa en vestibular.")), ["26 Absceso apical crónico (fístula)"]);
});

test("lesión de una pieza que hoy se extrae: queda solo «Ausente»", async () => {
  const p = await propose("Granuloma radicular en la pieza 1.4. Se efectúa exodoncia de resto radicular de la pieza 1.4 y curetaje del granuloma.");
  assert.deepEqual(marked(p), ["14 Ausente"]);
});

test("corona retirada y reemplazada en la misma atención: queda la nueva", async () => {
  const p = await propose("Se retira la corona de metal-porcelana de la pieza 1.6. Se retalla el muñón. Se confecciona corona CEREC de disilicato y se cementa con Duolink.");
  assert.deepEqual(marked(p), ["16 Corona:tooth"]);
  // Solo retirada (con impresión para la nueva): no se marca corona.
  assert.deepEqual(marked(await propose("Se retira la corona antigua de la pieza 1.6 y se toma impresión para corona nueva.")), []);
});

test("fractura sin tipo: no se adivina el estado, pero se pregunta", async () => {
  const p = await propose("Fractura de raíz en la pieza 1.4.");
  assert.deepEqual(all(p), []);
  assert.ok(p.clarifications.some((c) => /Fractura en FDI 1\.4 sin tipo/.test(c)), p.clarifications.join(" | "));
  assert.ok(!(await propose("Se descarta fractura de la pieza 1.4.")).clarifications.some((c) => /sin tipo/.test(c)));
});
