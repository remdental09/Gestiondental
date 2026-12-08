import assert from "node:assert/strict";
import test from "node:test";
import { changedMinutes, endOf, moveStart, tramoLabel, tramoMinutes, validMinutes } from "../lib/tramo.ts";

test("muestra el tramo desde–hasta y su duración", () => {
  assert.equal(endOf("18:00", 60), "19:00");
  assert.equal(endOf("23:30", 60), "23:59");
  assert.equal(tramoLabel("18:00", "19:30"), "De 18:00 a 19:30 (1 h 30 min)");
  assert.equal(tramoMinutes("18:00", "18:00"), null);
  assert.match(tramoLabel("18:00", "17:00"), /Hasta/);
});

test("mover «Desde» conserva la duración y solo se guarda si cambió", () => {
  assert.equal(moveStart("18:00", "19:00", "09:15"), "10:15");
  assert.deepEqual(changedMinutes(60, "09:15", "10:15"), {});
  assert.deepEqual(changedMinutes(60, "18:00", "18:30"), { minutes: 30 });
  assert.equal(validMinutes(30), 30);
  for (const value of [undefined, 0, -5, 2000, "abc"]) assert.equal(validMinutes(value), undefined, String(value));
});
