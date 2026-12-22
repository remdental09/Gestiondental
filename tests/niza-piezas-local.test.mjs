import test from "node:test";
import assert from "node:assert/strict";
import { spokenTooth } from "../lib/niza-tooth.ts";
import { fdiToChile } from "../lib/tooth-numbering.ts";

test("Niza local distingue el punto FDI de un número nacional", () => {
  for (const text of [
    "2.1",
    "2,1",
    "dos punto uno",
    "FDI dos uno",
    "efe de i dos punto uno",
    "número 2.1",
    "nueve",
    "Chile 9",
  ]) {
    assert.equal(spokenTooth(text), 21, text);
  }
  assert.equal(spokenTooth("veintiuno"), 44);
  assert.equal(spokenTooth("21"), 44);
  assert.equal(spokenTooth("treinta"), 36);
  assert.equal(spokenTooth("treinta y dos"), 38);
});

test("las 52 piezas FDI se reconocen por voz y las 32 permanentes también por número chileno", () => {
  const units = "cero uno dos tres cuatro cinco seis siete ocho".split(" ");
  for (let q = 1; q <= 8; q++) {
    for (let p = 1; p <= (q <= 4 ? 8 : 5); p++) {
      const fdi = q * 10 + p;
      assert.equal(spokenTooth(units[q] + " punto " + units[p]), fdi);
      if (q <= 4) assert.equal(spokenTooth(fdiToChile(fdi)), fdi);
    }
  }
});

test("una pieza ambigua, fuera de rango o con otra acción adjunta no se adivina", () => {
  for (const text of [
    "",
    "2 1",
    "dos uno",
    "dos punto",
    "dos punto nueve",
    "dos punto cero",
    "0",
    "33",
    "36",
    "8.6",
    "5.7",
    "FDI 21",
    "Chile 2.1",
    "2.10",
    "2.1 y 3.6",
    "uno o dos",
    "2.1 y guarda",
    "nueve y pulsa el número cinco",
    "tres punto seis mil",
  ]) {
    assert.equal(spokenTooth(text), null, text);
  }
});
