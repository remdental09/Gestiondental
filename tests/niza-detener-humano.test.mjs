import assert from "node:assert/strict";
import test from "node:test";
import { DoubleEscape, humanTakesOver } from "../lib/live-human-stop.ts";

test("Esc dos veces dentro de un segundo detiene; una sola o muy separadas no", () => {
  const esc = new DoubleEscape();
  assert.equal(esc.press(1000), false);
  assert.equal(esc.press(1600), true);
  assert.equal(esc.press(1700), false, "tras detener se empieza de cero");
  assert.equal(esc.press(3000), false, "más de un segundo: cuenta como la primera");
  assert.equal(esc.press(3900), true);
});

test("el profesional toma el control con clic o tecla, pero puede desplazarse mientras Niza actúa", () => {
  assert.equal(humanTakesOver({ type: "pointerdown", isTrusted: true }, true, false), true);
  assert.equal(humanTakesOver({ type: "wheel", isTrusted: true }, true, false), false);
  assert.equal(humanTakesOver({ type: "keydown", key: "a", isTrusted: true }, true, false), true);
  assert.equal(humanTakesOver({ type: "keydown", key: "ArrowDown", isTrusted: true }, true, false), true);
});

test("no pausa: Niza quieta, eventos sintéticos de Niza, su propio panel, modificadores, repetición y Esc", () => {
  assert.equal(humanTakesOver({ type: "pointerdown", isTrusted: true }, false, false), false);
  assert.equal(humanTakesOver({ type: "pointerdown", isTrusted: false }, true, false), false);
  assert.equal(humanTakesOver({ type: "pointerdown", isTrusted: true }, true, true), false);
  assert.equal(humanTakesOver({ type: "keydown", key: "Shift", isTrusted: true }, true, false), false);
  assert.equal(humanTakesOver({ type: "keydown", key: "a", isTrusted: true, repeat: true }, true, false), false);
  assert.equal(humanTakesOver({ type: "keydown", key: "Escape", isTrusted: true }, true, false), false);
  assert.equal(humanTakesOver({ type: "mousemove", isTrusted: true }, true, false), false);
});
