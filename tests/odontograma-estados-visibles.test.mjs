import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../components/odontogram.tsx", import.meta.url), "utf8");

test("el panel distingue hallazgos, prestaciones pendientes y realizadas", () => {
  assert.match(source, /Hallazgos por superficie/);
  assert.match(source, /\[false,true\] as const/);
  assert.match(source, /filter\(item=>Boolean\(item.doneOn\)===done\)/);
  assert.match(source, /done\?"Realizadas":"Pendientes"/);
});
