import test from "node:test";
import assert from "node:assert/strict";
import {flowEvidence} from "../lib/niza-flow-evidence.ts";
test("El recorrido conserva el orden y excluye coincidencias parciales y permisos anteriores",()=>{
 const events=[{id:"a",at:10},{id:"b",at:20},{id:"c",at:30}];
 const entries=[events[2],{id:"d",at:20},events[0],{id:"b",at:21},events[1]];
 assert.deepEqual(flowEvidence(events,entries,20),events.slice(1));
 assert.deepEqual(flowEvidence(events,[],0),[]);
 assert.deepEqual(flowEvidence([],entries,0),[]);
});
