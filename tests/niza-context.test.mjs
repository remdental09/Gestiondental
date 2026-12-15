import test from "node:test";
import assert from "node:assert/strict";
import {cases} from "./browser/niza-context-cases.mjs";
assert.equal(cases.length,100);
for(const c of cases)test("Niza · "+c.area+" · "+c.label,async()=>assert.equal(await c.run(),true));
