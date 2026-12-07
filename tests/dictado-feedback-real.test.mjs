import test from "node:test";
import assert from "node:assert/strict";
import { proposeFromTranscript } from "../lib/dictation/proposal.ts";
import { itemKey } from "../lib/dictation/coherence-cases.ts";

// Casos sintéticos basados en los fallos encontrados al volver a pasar dictados reales (sin datos de pacientes).
const propose = async (transcript, chart = []) => (await proposeFromTranscript({ transcript, chart }, null, () => {}, { today: "2026-12-07" })).proposal;
const marked = (p) => p.odontogram.filter((i) => !i.advisory && !i.conflict).map(itemKey).sort();
const unmarked = (p) => p.odontogram.filter((i) => i.advisory || i.conflict).map(itemKey).sort();

test("FDI con guion en una lista («piezas 1-8, 2-8, 3-6»)", async () => {
  assert.deepEqual(marked(await propose("Presenta ausentes las piezas 1-8, 2-8, 3-6, 4-8, 4-7.")), ["18 Ausente", "28 Ausente", "36 Ausente", "47 Ausente", "48 Ausente"]);
});

test("caras compuestas con «inciso» y prefijos pegados («inciso palatodistal»)", async () => {
  assert.deepEqual(marked(await propose("Pieza 2.2 caries inciso palatodistal.")), ["22 D caries", "22 O caries", "22 P caries"]);
  assert.deepEqual(marked(await propose("Caries mesio-ocluso-distal en 3.6.")), ["36 D caries", "36 M caries", "36 O caries"]);
});

test("una medida («4.2 de altura», «de manga») no es una pieza", async () => {
  const p = await propose("Control del implante de la pieza 3.6, con un muñón de 4.5 milímetros de manga y de 4.2 de altura. Tiene una corona de circonio arriba.");
  assert.ok(!p.odontogram.some((i) => i.tooth === 42 || i.tooth === 45), p.odontogram.map(itemKey).join("; "));
});

test("control de implante: la corona que ya estaba queda sin marcar y sobre implante", async () => {
  const p = await propose("Control del implante de la pieza 3.6. Tiene una corona de circonio arriba, sin inflamación. Control en 21 días.");
  assert.deepEqual(unmarked(p), ["36 Corona:implant"]);
  assert.deepEqual(marked(p).filter((k) => k.includes("Corona")), []);
});

test("corona solo en estudio no se marca", async () => {
  const p = await propose("La pieza 2.4 tiene una resina deteriorada, así que estudiamos la factibilidad de hacer una corona de circonio.");
  assert.deepEqual(marked(p), []);
});

test("corona dictada junto al implante de la misma pieza: corona sobre implante", async () => {
  const p = await propose("Hoy conectamos el implante de la pieza 3.6 con un muñón. Tiene una corona de circonio color A3, quedó con buenos puntos de contacto.");
  assert.ok(marked(p).includes("36 Corona:implant"), marked(p).join("; "));
  assert.ok(!marked(p).includes("36 Corona:tooth"));
});

test("caras por pieza con números dichos en palabras («la catorce… la quince»)", async () => {
  const p = await propose("La pieza catorce se encuentra con una caries distal profunda y la quince presenta una caries mesial.");
  assert.deepEqual(marked(p), ["26 D caries", "27 M caries"]);
});

test("«no se detecta ninguna fístula», «ni fístula»: no hay absceso", async () => {
  assert.deepEqual(marked(await propose("Al examen no se detecta ninguna fístula en la 2.6.")), []);
  assert.deepEqual(marked(await propose("Pieza 2.6 sin dolor ni fístula.")), []);
  assert.deepEqual(marked(await propose("Pieza 2.6 no duele, presenta fístula.")), ["26 Absceso apical crónico (fístula)"]);
});

test("se elimina la caries y se coloca la obturación en la misma frase: queda obturada", async () => {
  const p = await propose("Tiene una caries en la pieza 3.7. La caries oclusal distal la vamos a eliminar, se elimina caries y colocamos una base de vidrio ionómero y finalmente una obturación de composite ocluso distal.");
  assert.deepEqual(marked(p), ["37 D restored", "37 O restored"]);
  assert.deepEqual(marked(await propose("Caries oclusal en 1.6, se planifica eliminación de caries y resina.")), ["16 O caries"]);
});

test("varias lesiones apicales en una pieza: sin marcar, para elegir una (las fracturas se acumulan y quedan marcadas)", async () => {
  const p = await propose("Pieza 4.6: absceso apical agudo. Pieza 4.6: granuloma apical. Pieza 3.6: fractura radicular horizontal. Pieza 3.6: fractura radicular vertical.");
  assert.deepEqual(marked(p), ["36 Fractura radicular horizontal", "36 Fractura radicular vertical"]);
  assert.deepEqual(unmarked(p), ["46 Absceso apical agudo", "46 Granuloma apical"]);
  // Una sola lesión por pieza sigue marcada.
  assert.deepEqual(marked(await propose("Pieza 4.6: granuloma apical. Pieza 3.6: fractura radicular vertical.")), ["36 Fractura radicular vertical", "46 Granuloma apical"]);
});

// Revisión independiente: falsos positivos y negativos que no deben volver.
test("el guion solo vale en la lista de piezas: dosis y fechas no son piezas", async () => {
  assert.deepEqual(marked(await propose("Anestesia 1-2 carpules, se realiza resina oclusal en piezas 3-6 y 3-7.")), ["36 O restored", "37 O restored"]);
  assert.deepEqual(marked(await propose("Control del 1-8 de diciembre, piezas 1-6 y 2-6 con caries oclusal.")), ["16 O caries", "26 O caries"]);
});

test("«podríamos decir» no vuelve plan lo hecho", async () => {
  assert.deepEqual(marked(await propose("Se realiza resina oclusal en 1.6, podríamos decir que quedó bien.")), ["16 O restored"]);
});

test("números de pieza en palabras con una cara compartida: todas las piezas", async () => {
  assert.equal((await propose("Se realiza resina oclusal en la dieciséis, la diecisiete y la dieciocho.")).odontogram.length, 3);
  assert.equal((await propose("Resina oclusal en la treinta y seis y en la treinta y siete.")).odontogram.length, 2);
});

test("en un control de implante, solo la corona del implante queda sin marcar", async () => {
  const p = await propose("Control de implante en 4.6, buena osteointegración. Corona en 2.6.");
  assert.ok(!p.odontogram.some((i) => i.tooth === 26 && i.foundation === "implant"), p.odontogram.map(itemKey).join("; "));
});

test("corona cementada sobre el implante dictado o deducido: sobre implante", async () => {
  assert.ok(marked(await propose("Control de implante 3.6, se cementa corona definitiva.")).includes("36 Corona:implant"));
});

test("negación: «ningún» con tilde, y «no se detecta» no alcanza más allá de la coma", async () => {
  assert.deepEqual(marked(await propose("Ningún granuloma apical en 4.6.")), []);
  assert.deepEqual(marked(await propose("No se detecta caries, absceso apical agudo en 3.6.")), ["36 Absceso apical agudo"]);
});
