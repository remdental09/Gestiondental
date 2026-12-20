import assert from "node:assert/strict";
import test from "node:test";
import { pickButton } from "../lib/live-labels.ts";
import { relativeDay } from "../lib/spoken-datetime.ts";
import { parseLiveNavigation } from "../lib/live-navigation.ts";

const row = { label: "FD Ficha de prueba 37 · Nacimiento sin registrar", index: 0 };
const del = { label: "Eliminar a Ficha de prueba 37", index: 1 };

test("desempate: sin pedir borrar, la fila gana a «Eliminar a …»", () => {
  assert.equal(pickButton("Ficha de prueba 37", [row, del]).match?.index, 0);
  assert.equal(pickButton("Ficha de prueba 37", [del, row]).match?.index, 0);
});
test("desempate: si pidió eliminar, no se le cambia por otra cosa", () => {
  assert.equal(pickButton("Eliminar a Ficha de prueba 37", [row, del]).match?.index, 1);
});
test("desempate: lo que se ve y está en el contenido gana al menú o a lo oculto", () => {
  const a = { label: "Buscar paciente", index: 0, rank: 2 }, b = { label: "Buscar paciente por nombre", index: 1, rank: 0 };
  assert.equal(pickButton("buscar", [a, b]).match?.index, 1);
  assert.equal(pickButton("buscar", [{ ...a, rank: 1 }, { ...b, rank: 1 }]).ambiguous?.length, 2);
});
test("desempate: dos iguales siguen preguntando", () => {
  const x = { label: "Editar", index: 0, context: "Primero" }, y = { label: "Editar", index: 1, context: "Segundo" };
  assert.equal(pickButton("Editar", [x, y]).ambiguous?.length, 2);
});
test("fechas habladas relativas a hoy (domingo 20-dic-2026)", () => {
  const today = "2026-12-20";
  assert.equal(relativeDay("mañana", today), "2026-12-21");
  assert.equal(relativeDay("pasado mañana", today), "2026-12-22");
  assert.equal(relativeDay("el martes", today), "2026-12-22");
  assert.equal(relativeDay("el martes pasado", today), "2026-12-15");
  assert.equal(relativeDay("ayer", today), "2026-12-19");
  assert.equal(relativeDay("sin fecha", today), null);
  assert.equal(relativeDay("el martes por la mañana", today), "2026-12-22");
  assert.equal(relativeDay("mañana por la mañana", today), "2026-12-21");
});
test("open_agenda_date acepta «mañana», «el martes» y «15 de enero», y vista por defecto", () => {
  const today = "2026-12-20";
  assert.deepEqual(parseLiveNavigation("open_agenda_date", { day: "mañana", view: "day" }, today), { kind: "agenda", day: "2026-12-21", view: "day" });
  assert.deepEqual(parseLiveNavigation("open_agenda_date", { day: "el martes" }, today), { kind: "agenda", day: "2026-12-22", view: "day" });
  assert.deepEqual(parseLiveNavigation("open_agenda_date", { day: "15 de enero", view: "week" }, today), { kind: "agenda", day: "2027-01-15", view: "week" });
  assert.equal(parseLiveNavigation("open_agenda_date", { day: "el viernes 15 de enero de 2027", view: "day" }, today).day, "2027-01-15");
  assert.equal(parseLiveNavigation("open_agenda_date", { day: "el martes por la mañana", view: "day" }, today).day, "2026-12-22");
  assert.equal(parseLiveNavigation("open_agenda_date", { day: "2026-02-30", view: "day" }, today), null);
  assert.equal(parseLiveNavigation("open_agenda_date", { day: "cuando puedas", view: "day" }, today), null);
});
