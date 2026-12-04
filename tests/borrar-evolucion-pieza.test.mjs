import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { isToothBlank, toothNotes, withoutToothHistory } from "../lib/tooth-clear.ts";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const chart = (extra = {}) => ({ teeth: {}, surfaces: {}, missingReason: {}, history: [], ...extra });
const done = "Prestaciones realizadas: resina palatina: valor por definir";

test("pieza en blanco: solo sin estado, corona, lesión ni hallazgos en las caras", () => {
  assert.equal(isToothBlank(chart(), 22), true);
  assert.equal(isToothBlank(chart({ surfaces: { 22: { P: { condition: "not_examined" }, V: { condition: "sound" } } } }), 22), true);
  assert.equal(isToothBlank(chart({ surfaces: { 22: { P: { condition: "restored" } } } }), 22), false);
  assert.equal(isToothBlank(chart({ teeth: { 22: "Ausente" } }), 22), false);
  assert.equal(isToothBlank(chart({ extras: { 22: ["Fractura coronaria"] } }), 22), false);
  assert.equal(isToothBlank(chart({ crowns: { 22: { material: "Zirconio" } } }), 22), false);
});

test("solo salen las evoluciones que tratan únicamente esa pieza", () => {
  const notes = [
    { id: 1, title: "Procedimiento realizado · pieza chilena 10 (FDI 2.2)", body: done },
    { id: 2, title: "Control general", body: "Sensibilidad en 2.2 al frío." },
    { id: 3, title: "Operatoria · FDI 2.2 y 2.3", body: done },
    { id: 4, title: "Evolución · FDI 2.2", body: "Procedimientos realizados\n- FDI 2.3: resina" },
    { id: 5, title: "Evolución · FDI 2.2", body: done, diagnoses: [{ tooth: 21 }] },
    { id: 6, title: "Evolución · FDI 2.2", body: done, status: "anulada" },
    { id: 7, title: "Evolución · FDI 2.3", body: done },
  ];
  const { own, shared } = toothNotes(notes, 22);
  assert.deepEqual(own.map(note => note.id), [1]);
  assert.deepEqual(shared.map(note => note.id), [2, 3, 4, 5]);
});

test("el historial de la pieza sale; el de otras piezas y el de evoluciones conservadas queda", () => {
  const history = [{ id: "a", tooth: 22 }, { id: "b", tooth: 22, sourceEvolutionId: 9 }, { id: "c", tooth: 22, sourceEvolutionId: 1 }, { id: "d", tooth: 23 }];
  assert.deepEqual(withoutToothHistory(chart({ history }), 22, [9]).history.map(event => event.id), ["b", "d"]);
});

test("el servidor exige pieza en blanco, confirmación, autoría y copia antes de quitar", () => {
  const route = read("app/api/clinical/route.ts");
  const block = route.slice(route.indexOf('action === "removeToothEvolution"'), route.indexOf('action === "setEvolutionDiagnoses"'));
  assert.match(block, /input\.confirm !== "eliminar"/);
  assert.match(block, /!isToothBlank\(data, tooth\)/);
  assert.ok(block.indexOf("mayChangeEvolution") < block.indexOf("archiveEvolution"));
  assert.ok(block.indexOf("archiveEvolution") < block.indexOf("db.delete(evolutions)"));
  assert.doesNotMatch(block, /budgets|payments/);
});

test("la pantalla pregunta antes de borrar y deja un botón si se cancela", () => {
  assert.match(read("app/page.tsx"), /const removeToothEvolution=async[\s\S]{0,900}reviewChange[\s\S]{0,900}removeToothEvolution",patientId/);
  const view = read("components/odontogram.tsx");
  assert.match(view, /Borrar evolución de la pieza/);
  assert.match(view, /!previous\.blank&&leftover&&evolved/);
});
