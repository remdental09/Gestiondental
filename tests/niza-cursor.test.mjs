import assert from "node:assert/strict";
import test from "node:test";
import { actTurn, cancelPendingAct, scrollCue, setShowcase, showcaseActive, showAct, showScroll } from "../lib/live-showcase.ts";

test("396e2857 · el puntero acompaña la dirección del panel, incluso al reanudar a media página", () => {
  const cue = direction => scrollCue({ top: -600, bottom: 1200, left: 30, right: 530 }, 1440, 800, direction);
  assert.deepEqual(cue("up"), { x: 430, y: 160 });
  assert.deepEqual(cue("down"), { x: 430, y: 640 });
  assert.deepEqual(cue("left"), { x: 130, y: 400 });
  assert.deepEqual(cue("right"), { x: 430, y: 400 });
  assert.equal(scrollCue({ top: 900, bottom: 1234, left: 20, right: 400 }, 1440, 800, "up"), null);
});

test("pausa invalida el turno y sin pantalla el indicador nunca simula una acción", async () => {
  setShowcase(true);
  try {
    const turn = actTurn();
    assert.equal(showcaseActive(), false);
    showScroll({}, "y", 20);
    assert.equal(await showAct({}, "point"), true);
    cancelPendingAct();
    assert.notEqual(actTurn(), turn);
  } finally { setShowcase(false); }
});
