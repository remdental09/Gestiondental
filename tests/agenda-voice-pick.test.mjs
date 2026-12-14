import test from "node:test";
import assert from "node:assert/strict";
import { pickByName } from "../lib/agenda-voice-pick.ts";

const boxes = [{ id: 1, name: "Box 1" }, { id: 2, name: "Box 2" }, { id: 3, name: "Pabellón" }];
const pros = [{ id: 10, name: "Ana Pérez Soto" }, { id: 11, name: "Bruno Pérez" }, { id: 12, name: "Carla Díaz" }];

test("box dicho de varias formas", () => {
  assert.equal(pickByName(boxes, "box dos").item?.id, 2);
  assert.equal(pickByName(boxes, "el 2").item?.id, 2);
  assert.equal(pickByName(boxes, "pabellon").item?.id, 3);
  const none = pickByName(boxes, "box 9");
  assert.equal(none.item, null);
  assert.deepEqual(none.options, ["Box 1", "Box 2", "Pabellón"]);
});

test("profesional por apellido o nombre; si calzan dos, no elige", () => {
  assert.equal(pickByName(pros, "la doctora Díaz").item?.id, 12);
  assert.equal(pickByName(pros, "Ana Pérez").item?.id, 10);
  const two = pickByName(pros, "doctor Pérez");
  assert.equal(two.item, null);
  assert.equal(two.ambiguous, true);
});
