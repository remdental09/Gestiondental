import test from "node:test";
import assert from "node:assert/strict";
import { dentalLabels, isDentalNumbering, DEFAULT_DENTAL_NUMBERING } from "../lib/dental-numbering-preference.ts";
import { chileToFdiTooth, fdiToChile } from "../lib/tooth-numbering.ts";

test("las preferencias solo aceptan Chile o FDI", () => {
  assert.equal(DEFAULT_DENTAL_NUMBERING, "fdi");
  assert.equal(isDentalNumbering("chile"), true);
  assert.equal(isDentalNumbering("fdi"), true);
  for (const value of [null, undefined, "12", "universal", {}]) assert.equal(isDentalNumbering(value), false);
});
test("el orden cambia sin alterar la pieza", () => {
  assert.deepEqual(dentalLabels(24, "chile"), { primary: "12", secondary: "2.4", primarySystem: "Chile", secondarySystem: "FDI" });
  assert.deepEqual(dentalLabels(24, "fdi"), { primary: "2.4", secondary: "12", primarySystem: "FDI", secondarySystem: "Chile" });
  assert.equal(dentalLabels(12, "chile").primary, "7");
  assert.equal(dentalLabels(53, "chile").primary, "C");
  for (let n = 1; n <= 32; n++) assert.equal(fdiToChile(chileToFdiTooth(n)), String(n));
});
