import test from "node:test";
import assert from "node:assert/strict";
import { proposeFromTranscript } from "../lib/dictation/proposal.ts";
import { itemKey } from "../lib/dictation/coherence-cases.ts";

// Casos sintéticos inspirados en los fallos medidos sobre las evoluciones de prueba (sin datos de pacientes).
const propose = async (transcript, chart = []) => (await proposeFromTranscript({ transcript, chart }, null, () => {}, { today: "2026-12-07" })).proposal;
const marked = (p) => p.odontogram.filter((i) => !i.advisory && !i.conflict).map(itemKey).sort();
const unmarked = (p) => p.odontogram.filter((i) => i.advisory || i.conflict).map(itemKey).sort();

test("pieza incluida, retenida o impactada: se propone «Sin erupcionar», no «Ausente»", async () => {
  const p = await propose("En la radiografía se observan las piezas 3.8 y 4.8 incluidas y la pieza 1.3 retenida. La pieza 2.8 está ausente.");
  assert.deepEqual(marked(p), ["13 Sin erupcionar", "28 Ausente", "38 Sin erupcionar", "48 Sin erupcionar"]);
  const impactada = await propose("Se informa la pieza 3.8 impactada. Se aplica láser en una úlcera de la mucosa.");
  assert.deepEqual(marked(impactada), ["38 Sin erupcionar"]);
});

test("semierupcionada: «Sin erupcionar» queda sin marcar para que el clínico decida", async () => {
  const p = await propose("Se observa la pieza 2.7 semierupcionada.");
  assert.deepEqual(marked(p), []);
  assert.deepEqual(unmarked(p), ["27 Sin erupcionar"]);
});

test("incluida con exodoncia hecha o indicada: manda la exodoncia; ya registrada sin erupcionar: no se repite", async () => {
  assert.deepEqual(marked(await propose("Se realiza exodoncia de la pieza 3.8 incluida con osteotomía y sutura.")), ["38 Ausente"]);
  assert.deepEqual(marked(await propose("Se observa la pieza 4.8 incluida.", [{ tooth: 48, status: "Sin erupcionar" }])), []);
});

test("«retenido» que no habla de erupción no deja la pieza sin erupcionar", async () => {
  const p = await propose("En la pieza 3.6 se observa un resto radicular retenido con endodoncia.");
  assert.ok(!marked(p).some((k) => k.includes("Sin erupcionar")), marked(p).join("; "));
});

test("endodoncia iniciada y obturada en la misma atención: solo «terminada»", async () => {
  const p = await propose("Se administra anestesia en la pieza 1.2. Se realiza trepanación y preparación de conductos. Se realiza obturación de conductos con gutapercha. Se realiza restauración de resina en cervical vestibular.");
  assert.deepEqual(marked(p), ["12 Endodoncia terminada", "12 V restored"]);
});

test("«se realiza tratamiento endodóntico» o «desobturación de conductos» sin obturar: endodoncia en proceso", async () => {
  assert.deepEqual(marked(await propose("Se realiza tratamiento endodóntico en la pieza 1.7. Se deja algodón y vidrio ionómero.")), ["17 Endodoncia en proceso"]);
  assert.deepEqual(marked(await propose("Se realiza desobturación de los conductos MV, DV y P de la pieza 2.6. Se coloca algodón y vidrio ionómero.")), ["26 Endodoncia en proceso"]);
  // Endodoncia previa sigue siendo terminada.
  assert.deepEqual(marked(await propose("La pieza 3.6 viene con endodoncia previa.")).filter((k) => k.includes("Endodoncia")), ["36 Endodoncia terminada"]);
});

test("los nombres de los conductos (mesiovestibular, distovestibular, palatino) no son caras", async () => {
  const p = await propose("En la pieza 1.7 se realiza preparación químico-mecánica de los conductos mesiovestibular, distovestibular y palatino. Se deja algodón y vidrio ionómero.");
  assert.deepEqual(marked(p), ["17 Endodoncia en proceso"]);
});

test("endodoncia conducto por conducto: la pieza nombrada al inicio sigue valiendo al final", async () => {
  const p = await propose("Se administra anestesia en la pieza 1.6. Se realiza preparación de los conductos MV, DV y P. En el conducto MV se trabaja a 20 mm. En el conducto DV se trabaja a 19 mm. En el conducto P se trabaja a 20 mm. Se irriga con hipoclorito. Se efectúa obturación de conductos con gutapercha. Se realiza restauración de resina compuesta en la cara oclusal.");
  assert.deepEqual(marked(p), ["16 Endodoncia terminada", "16 O restored"]);
});

test("restauraciones en varias piezas separadas por punto y coma: cada pieza con sus caras", async () => {
  const p = await propose("Se realizan restauraciones de resina compuesta en la pieza 4.7, cara oclusal; en la pieza 4.5, caras mesial, oclusal y vestibular; y en la pieza 3.5, caras distal y oclusal.");
  assert.deepEqual(marked(p), ["35 D restored", "35 O restored", "45 M restored", "45 O restored", "45 V restored", "47 O restored"]);
});

test("«ausencia de las piezas X e Y»: ambas ausentes", async () => {
  assert.deepEqual(marked(await propose("Se observa dentición permanente con ausencia de las piezas 2.4 y 4.6.")), ["24 Ausente", "46 Ausente"]);
});
