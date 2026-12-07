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

// Revisión independiente: falsos positivos que no deben volver.
test("«Sin erupcionar» no se marca si es otro sentido de «retenido», negado, dudoso, relatado o ya resuelto", async () => {
  for (const text of [
    "Placa retenida en 3.6 por mala higiene.",
    "Alimento retenido en la pieza 4.6, se indica higiene.",
    "Restauración de resina en 3.6 retenida por pins.",
    "No se observa la pieza 3.8 incluida.",
    "Se descarta 3.8 incluida, se observa erupcionada.",
    "Sospecha de 3.8 incluida, se solicita radiografía.",
    "Paciente refiere que le dijeron que tiene la 3.8 incluida.",
    "Se realizó desinclusión de la 3.8 hace un mes, control post operatorio, sin complicaciones.",
  ]) assert.deepEqual((await propose(text)).odontogram.map(itemKey), [], text);
});

test("«Sin erupcionar» queda sin marcar si es solo derivación, choca con la ficha o con una cara dictada", async () => {
  assert.deepEqual(marked(await propose("Se deriva a cirujano para desinclusión de 3.8 y 4.8.")), []);
  for (const status of ["Ausente", "Implante"]) {
    const p = await propose("Se observa la pieza 3.8 incluida.", [{ tooth: 38, status }]);
    assert.deepEqual([marked(p), unmarked(p)], [[], ["38 Sin erupcionar"]], status);
  }
  const caries = await propose("Pieza 3.8 incluida, presenta caries distal.");
  assert.deepEqual(unmarked(caries), ["38 Sin erupcionar"]);
});

test("endodoncia no realizada o desobturación para perno: no queda «en proceso»", async () => {
  assert.deepEqual(marked(await propose("No se realiza tratamiento endodóntico en la 4.6 por falta de tiempo.")), []);
  assert.deepEqual(marked(await propose("Pieza 1.6 se realiza desobturación de los conductos para poste.")), []);
  assert.deepEqual((await propose("Pieza 1.1 con endodoncia. Se realiza desobturación de conducto para perno muñón.", [{ tooth: 11, status: "Endodoncia terminada" }])).odontogram.map(itemKey), []);
});

test("el acto tras el punto y coma solo se reparte a tramos que son pieza y caras", async () => {
  assert.deepEqual(marked(await propose("Se realiza exodoncia en la pieza 1.8; en la pieza 2.8, sin hallazgos.")), ["18 Ausente"]);
  assert.deepEqual(marked(await propose("Se realiza restauración de resina en la pieza 1.6, cara oclusal; en la pieza 2.6, caries distal.")), ["16 O restored", "26 D caries"]);
  assert.deepEqual(marked(await propose("Se realizan restauraciones de resina en la pieza 4.7, cara oclusal; y en la 3.5, caras distal y oclusal.")), ["35 D restored", "35 O restored", "47 O restored"]);
});

test("lo dicho de una pieza vecina no se cuelga de la única pieza de la nota", async () => {
  const p = await propose("Pieza 2.6 con caries oclusal profunda. Se anestesia. Se aísla. Se realiza apertura. Se localizan conductos. Se irriga. Se seca. Se mide. Se toma radiografía. Se observa caries distal en premolar vecino.");
  assert.deepEqual(marked(p), ["26 O caries"]);
});

test("el último tramo puede cerrar con los materiales usados", async () => {
  const p = await propose("Se realizan restauraciones de resina en la pieza 4.7, cara oclusal; y en la pieza 3.5, caras distal y oclusal, utilizando Denticlean, capa híbrida y adhesivo.");
  assert.deepEqual(marked(p), ["35 D restored", "35 O restored", "47 O restored"]);
});
