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

// Revisión independiente: falsos positivos que no deben volver.
test("corona retirada: no queda corona si la nueva es futura, pendiente, provisional, prueba o escaneo", async () => {
  for (const text of [
    "Se retira corona de 1.1. Se toma impresión. Se cementará corona la próxima sesión.",
    "Se retira corona de 3.6. Corona se cementará con ionómero.",
    "Se retira corona de 3.6. Queda pendiente cementar corona.",
    "Se retira corona de 3.6. Se confecciona corona definitiva, pendiente cementación.",
    "Se retira corona de 3.6. Se instala corona provisional de acrílico.",
    "Se retira corona de 3.6. Se cementa corona temporal.",
    "Se retira corona de 3.6. Escaneo para corona CEREC.",
    "Se retira corona de 3.6. Prueba de corona CEREC, se ajusta oclusión.",
  ]) assert.ok(!marked(await propose(text)).some((k) => k.includes("Corona")), text);
  assert.deepEqual(marked(await propose("Se retira corona de 3.6. Se cementa corona de zirconio en la pieza 3.6.")), ["36 Corona:tooth"]);
});

test("«caras comprometidas» solo en las piezas trabajadas, no en las de plan o control", async () => {
  const plan = await propose("Caries en las piezas 1.6, cara oclusal, y 2.6, cara distal. Se indica endodoncia en 2.6 y 1.6 queda en control. Se restaura con resina en las caras comprometidas.");
  assert.ok(!marked(plan).some((k) => k.endsWith("restored")), marked(plan).join("; "));
  const otra = await propose("Caries en las piezas 1.6, cara oclusal, y 2.6, cara distal. Se realiza eliminación de caries en las piezas 1.6 y 1.7. Se restaura con resina en las caras comprometidas.");
  assert.deepEqual(marked(otra), ["16 O restored", "26 D caries"]);
});

test("fístula «no cerrada» o «no resuelta» sigue siendo absceso crónico", async () => {
  for (const text of ["Pieza 2.1 con fístula no cerrada.", "Pieza 2.1, fístula no resuelta, se indica endodoncia."]) {
    assert.ok(marked(await propose(text)).includes("21 Absceso apical crónico (fístula)"), text);
  }
});

test("fractura de un instrumento, provisorio o restauración no pregunta por el tipo de fractura dental", async () => {
  for (const text of ["Fractura de lima en conducto de la pieza 3.6.", "Fractura de la corona provisoria de 1.1.", "Fractura de restauración en 2.6.", "Fractura de la resina de 2.6."]) {
    assert.ok(!(await propose(text)).clarifications.some((c) => /sin tipo/.test(c)), text);
  }
  assert.ok((await propose("Fractura de cúspide palatina en 1.5.")).clarifications.some((c) => /FDI 1\.5 sin tipo/.test(c)));
});

test("tallado de la corona no es corona colocada", async () => {
  assert.ok(!marked(await propose("Exodoncia de 3.8 y tallado de la corona de 3.7.")).includes("37 Corona:tooth"));
});

test("corona CEREC confeccionada y cementada con Duolink aunque «e.max» corte la frase", async () => {
  const p = await propose("Se retira la corona de metal-porcelana de la pieza 1.6. Se retalla el muñón. Se confecciona corona CEREC de IPS e.max, color A3, y se utilizan Duolink y Futurabond.");
  assert.deepEqual(marked(p), ["16 Corona:tooth"]);
});
