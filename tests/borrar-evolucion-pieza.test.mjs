import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { isToothBlank, removableEvents, toothNotes, toothOfTitle } from "../lib/tooth-clear.ts";
import { KIND_LABEL, evolveNote } from "../lib/tooth-evolve.ts";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const chart = (extra = {}) => ({ teeth: {}, surfaces: {}, missingReason: {}, history: [], ...extra });
const done = "Prestaciones realizadas: resina palatina: valor por definir";
const dictated = "Procedimiento realizado · pieza chilena 10 (FDI 2.2)";

test("pieza en blanco: «sin lesión visible» sigue siendo un hallazgo", () => {
  assert.equal(isToothBlank(chart(), 22), true);
  assert.equal(isToothBlank(chart({ surfaces: { 22: { P: { condition: "not_examined" } } } }), 22), true);
  assert.equal(isToothBlank(chart({ surfaces: { 22: { P: { condition: "sound" } } } }), 22), false);
  assert.equal(isToothBlank(chart({ surfaces: { 22: { P: { condition: "restored" } } } }), 22), false);
  assert.equal(isToothBlank(chart({ teeth: { 22: "Ausente" } }), 22), false);
  assert.equal(isToothBlank(chart({ extras: { 22: ["Fractura coronaria"] } }), 22), false);
  assert.equal(isToothBlank(chart({ crowns: { 22: { material: "Zirconio" } } }), 22), false);
});

test("solo se reconocen los títulos que la app crea para una pieza", () => {
  assert.equal(toothOfTitle(dictated), 22);
  assert.equal(toothOfTitle("Evolución clínica · pieza chilena 10 (FDI 2.2)"), 22);
  for (const kind of Object.keys(KIND_LABEL)) {
    const note = evolveNote(22, { kind, surfaces: ["P"], material: "Resina compuesta", status: "Implante", reason: "unknown" }, "listo");
    assert.equal(toothOfTitle(note.title), 22, note.title);
  }
  for (const title of ["Control general · revisar 2.2", "Control a 1.5 años", "Anestesia 1.8 cc", "Operatoria 2.2 y 23", "Evolución · FDI 2.2", "Endodoncia · FDI 2.2", "Implantología · pieza 2.2 · cirugía"])
    assert.equal(toothOfTitle(title), null, title);
});

test("una nota que nombra o cambió otra pieza se conserva", () => {
  const notes = [
    { id: 1, title: dictated, body: done },
    { id: 2, title: "Control general", body: "Sensibilidad en 2.2 al frío." },
    { id: 3, title: dictated, body: "También resina 2.3" },
    { id: 4, title: dictated, body: "También pieza 23" },
    { id: 5, title: dictated, body: done, diagnoses: [{ tooth: 21 }] },
    { id: 6, title: dictated, body: done, status: "anulada" },
    { id: 7, title: dictated, body: done },
    { id: 8, title: "Pieza FDI 2.3 · Obturación", body: done },
  ];
  const { own, kept } = toothNotes(notes, 22, [{ id: "x", tooth: 46, sourceEvolutionId: 7 }]);
  assert.deepEqual(own.map(note => note.id), [1]);
  assert.deepEqual(kept.map(note => note.id), [2, 3, 4, 5, 7]);
});

test("cualquier número dudoso hace que la nota se conserve", () => {
  for (const body of ["Control; se hace además resina en la 23", "piezas 22 y 23", "piezas 2.2, 23", "pieza 9", "pieza chilena 11", "Exodoncia del 23", "pieza número 23", "puente 23-25", "molar 36", "2,3", "resina en veintitrés y 2.3", "puente 2.2-2.4"])
    assert.equal(toothNotes([{ id: 1, title: dictated, body }], 22).own.length, 0, body);
  for (const body of [done, "Resina en la pieza chilena 10 (FDI 2.2): 45.000 CLP el 04-12-2026", "Lidocaína 2% 1,8 cc, color A2, caries de 3 mm en 2.2."])
    assert.equal(toothNotes([{ id: 1, title: dictated, body }], 22).own.length, 1, body);
});

test("los hitos del dictado de una nota que se conserva no salen", () => {
  const history = [{ id: "a", tooth: 22, recordedAt: "2026-01-10T12:00:00.000Z" }, { id: "b", tooth: 22, recordedAt: "2026-01-10T15:00:00.000Z" }];
  assert.deepEqual(removableEvents(chart({ history }), 22, [1], [{ id: 2, title: "x", body: "", recordedAt: "2026-01-10T12:00:01.000Z" }]).map(event => event.id), ["b"]);
});

test("salen los hitos a mano y de las notas quitadas; los de otras evoluciones y piezas quedan", () => {
  const history = [{ id: "a", tooth: 22 }, { id: "b", tooth: 22, sourceEvolutionId: 9 }, { id: "c", tooth: 22, sourceEvolutionId: 1 }, { id: "d", tooth: 23 }];
  assert.deepEqual(removableEvents(chart({ history }), 22, [1]).map(event => event.id), ["a", "c"]);
});

test("el servidor revisa todo antes y aplica el borrado con su copia en un solo lote", () => {
  const route = read("app/api/clinical/route.ts");
  const block = route.slice(route.indexOf('action === "removeToothEvolution"'), route.indexOf('action === "setEvolutionDiagnoses"'));
  assert.match(block, /input\.confirm !== "eliminar"/);
  assert.match(block, /!isToothBlank\(data, tooth\)/);
  assert.match(block, /input\.eventIds/);
  assert.ok(block.indexOf("mayChangeEvolution") < block.indexOf("raw.batch"));
  assert.ok(block.indexOf("hasLinks") < block.indexOf("raw.batch"));
  assert.match(block, /raw\.batch\(\[[\s\S]*EVOLUTION_REMOVALS_COPY[\s\S]*historial de pieza[\s\S]*DELETE FROM evolutions[\s\S]*UPDATE tooth_statuses[\s\S]*\]\)/);
  assert.doesNotMatch(block, /budgets|payments|db\.delete/);
});

test("la pantalla muestra lo que sale y solo pregunta sola al quitar algo a mano", () => {
  assert.match(read("app/page.tsx"), /const removeToothEvolution=async[\s\S]{0,1500}Sale del historial[\s\S]{0,900}removeToothEvolution",patientId/);
  const view = read("components/odontogram.tsx");
  assert.match(view, /Borrar evolución de la pieza/);
  assert.match(view, /takingOff\(\(\)=>onSetSurface/);
  assert.match(view, /takingOff\(\(\)=>onRemoveLesion/);
});
