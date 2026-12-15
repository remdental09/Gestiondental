import test from "node:test";
import assert from "node:assert/strict";
import {cases} from "./browser/niza-context-cases.mjs";
assert.equal(cases.length,100);
for(const c of cases)test("Niza · "+c.area+" · "+c.label,async()=>assert.equal(await c.run(),true));

import {patientGuard} from "../lib/live-context-route.ts";
test("dictado sin ID fija el paciente inicial y rechaza un cambio mientras espera la respuesta",async()=>{
 let current=7,active=true;
 const guard=patientGuard(undefined,current,()=>current,()=>active);
 assert.equal(guard(),true);
 await Promise.resolve();
 current=9;
 assert.equal(guard(),false);
 assert.equal(guard(9),false);
 current=7;
 assert.equal(guard(9),false);
 active=false;
 assert.equal(guard(7),false);
 assert.equal(patientGuard(undefined,undefined,()=>7,()=>true)(),false);
 assert.equal(patientGuard(7,undefined,()=>7,()=>true)(7),true);
});
