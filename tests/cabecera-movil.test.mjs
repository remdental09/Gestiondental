import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

// Ocultar botones por su posición escondió la casa fuera de Inicio: con «Volver» pasa a ser el tercero.
test("la cabecera del celular no oculta botones según su posición", () => {
  assert.doesNotMatch(css, /header\.fx-glass[^{}]*button:nth-(?:of-type|child)\([^)]*\)[^{}]*\{[^}]*display:\s*none/);
});
