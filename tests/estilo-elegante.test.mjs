import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

test("la paleta de marca se conserva", () => {
  assert.match(css, /--primary:#594775/);
  assert.match(css, /--coral:#ef895f/);
});

test("esquinas amplias y bordes finos en tarjetas", () => {
  assert.match(css, /--radius:\.625rem/);
  assert.match(css, /\.surface\{[^}]*border-radius:1rem/);
});

test("el fondo no pinta manchas intensas", () => {
  const body = css.match(/body\{background:([^;]*);/)?.[1] ?? "";
  const alphas = [...body.matchAll(/rgba\([^)]*,\s*(\.\d+)\)/g)].map((m) => Number(m[1]));
  assert.ok(alphas.length >= 2);
  assert.ok(alphas.every((a) => a <= 0.2), `alfas del fondo: ${alphas}`);
});

test("sin brillos automáticos, latidos ni rebotes continuos", () => {
  const layer = css.slice(css.indexOf("Capa de elegancia"));
  assert.match(layer, /\.fx-shine-auto::after \{ animation: none; \}/);
  assert.match(layer, /\.fx-mic \{ animation: none; \}/);
  assert.match(layer, /\.fx-clinical-trigger \{ animation: none;/);
});

test("las tarjetas ya no saltan al pasar el dedo o el cursor", () => {
  const layer = css.slice(css.indexOf("Capa de elegancia"));
  assert.match(layer, /\.fx-card:hover[^}]*transform: none/);
  assert.match(layer, /\.fx-clinical-tab:hover[^}]*transform: none/);
});
