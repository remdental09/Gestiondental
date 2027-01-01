// Al llegar la corrección del dictado (botón o Niza), la ventana baja sola al marco verde, sin molestar si el usuario está escribiendo o desplazándose.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { USER_SCROLL_GRACE_MS, isEditingElement, reviewScrollOptions, shouldScrollToReview } from "../lib/dictation/review-scroll.ts";

test("baja al marco verde cuando llega la nota redactada y nadie está tocando la ventana", () => {
  assert.equal(shouldScrollToReview({ hasEvolution: true, editing: false, sinceUserScrollMs: null }), true);
  assert.equal(shouldScrollToReview({ hasEvolution: true, editing: false, sinceUserScrollMs: USER_SCROLL_GRACE_MS + 1 }), true);
});

test("no se mueve si no hay nota, si el usuario escribe o si acaba de desplazarse", () => {
  assert.equal(shouldScrollToReview({ hasEvolution: false, editing: false, sinceUserScrollMs: null }), false);
  assert.equal(shouldScrollToReview({ hasEvolution: true, editing: true, sinceUserScrollMs: null }), false);
  assert.equal(shouldScrollToReview({ hasEvolution: true, editing: false, sinceUserScrollMs: 300 }), false);
});

test("escribir cuenta solo en campos de texto habilitados, no en botones ni casillas", () => {
  assert.equal(isEditingElement({ tagName: "TEXTAREA" }), true);
  assert.equal(isEditingElement({ tagName: "TEXTAREA", disabled: true }), false);
  assert.equal(isEditingElement({ tagName: "INPUT", type: "text" }), true);
  assert.equal(isEditingElement({ tagName: "INPUT", type: "date" }), true);
  assert.equal(isEditingElement({ tagName: "INPUT", type: "checkbox" }), false);
  assert.equal(isEditingElement({ tagName: "BUTTON" }), false);
  assert.equal(isEditingElement({ tagName: "DIV", isContentEditable: true }), true);
  assert.equal(isEditingElement(null), false);
});

test("desplazamiento suave, salvo con «reducir movimiento»", () => {
  assert.deepEqual(reviewScrollOptions(false), { behavior: "smooth", block: "start", inline: "nearest" });
  assert.equal(reviewScrollOptions(true).behavior, "auto");
});

test("la ventana del dictado usa el desplazamiento al recibir la corrección y no mueve el foco", () => {
  const source = readFileSync(new URL("../components/clinical-dictation.tsx", import.meta.url), "utf8");
  assert.match(source, /ref=\{evolutionSectionRef\}[^>]*data-testid="dictation-evolution"/);
  assert.match(source, /scrollIntoView\(reviewScrollOptions\(/);
  assert.match(source, /\}, \[open, outcome\]\);/, "se dispara con cada corrección nueva, venga del botón o de Niza");
  assert.match(source, /onWheel=\{markUserScroll\} onTouchMove=\{markUserScroll\}/);
  const effect = source.slice(source.indexOf("const evolutionSectionRef"), source.indexOf("}, [open, outcome]);"));
  assert.doesNotMatch(effect, /\.focus\(/, "no roba el foco");
});
