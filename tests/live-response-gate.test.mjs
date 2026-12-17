import test from "node:test";
import assert from "node:assert/strict";
import { LiveResponseGate, liveProviderErrorCode, liveProviderErrorField, liveProviderErrorOrigin } from "../lib/live-response-gate.ts";
import { readFileSync } from "node:fs";

test("continuation waits for both active response and all queued tools, then emits once", () => {
  const sent=[]; const gate=new LiveResponseGate(e=>{sent.push(e);return true;});
  gate.request(); gate.request();
  assert.equal(gate.flush(1,0),false); assert.equal(gate.flush(0,2),false);
  assert.equal(gate.flush(0,0),true); assert.equal(gate.flush(0,0),false);
  assert.equal(sent.length,1); assert.equal(gate.waiting,true);
  gate.started(); assert.equal(gate.waiting,false);
});
test("tool output received while creation is pending is coalesced until response completes", () => {
  const sent=[];const gate=new LiveResponseGate(e=>{sent.push(e);return true;});
  gate.request();gate.flush(0,0);gate.request();assert.equal(gate.flush(0,0),false);
  gate.started();assert.equal(gate.flush(1,0),false);assert.equal(gate.flush(0,0),true);
  assert.equal(sent.length,2);
});
test("only correlated active-response collision retries once, never replays a tool", () => {
  const sent=[];const gate=new LiveResponseGate(e=>{sent.push(e);return true;});
  gate.request();gate.flush(0,0);
  const error=id=>({type:"error",error:{event_id:id,code:"conversation_already_has_active_response"}});
  assert.equal(gate.reject(error("unrelated"),1),false);assert.equal(gate.waiting,true);
  assert.equal(gate.reject(error(sent[0].event_id),1),true);assert.equal(gate.flush(1,0),false);
  assert.equal(gate.flush(0,0),true);
  assert.equal(gate.reject(error(sent[1].event_id),1),false);assert.equal(gate.waiting,false);
  assert.equal(gate.flush(0,0),false);assert.equal(sent.length,2);
});
test("unknown or malformed response requests are not replayed", () => {
  const sent=[];const gate=new LiveResponseGate(e=>{sent.push(e);return true;});
  gate.request();gate.flush(0,0);
  gate.reject({error:{event_id:sent[0].event_id,code:"invalid_request_error"}},1);
  assert.equal(gate.waiting,false);assert.equal(gate.flush(0,0),false);
});
test("closed channel leaves no pending response creation", () => {
  const gate=new LiveResponseGate(()=>false);
  gate.request();assert.equal(gate.flush(0,0),false);assert.equal(gate.waiting,false);
});
test("event logs allow only technical fields, not clinical text", () => {
  assert.equal(liveProviderErrorCode("conversation_already_has_active_response"),"conversation_already_has_active_response");
  assert.equal(liveProviderErrorCode("patient name"),"");
  assert.equal(liveProviderErrorField("session.delegation.responses.reasoning.effort"),"session.delegation.responses.reasoning.effort");
  assert.equal(liveProviderErrorField("patient.name"),"");
});
test("panel routes normal, confirmation-blocked and queue-error outputs through session-scoped gate", () => {
  const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
  assert.equal((panel.match(/continuation\.request\(\)/g)??[]).length,3);
  assert.match(panel,/uncertain:true\}\);[\s\S]*?function_call_output[\s\S]*?continuation\.request\(\)/);
  assert.doesNotMatch(panel,/channel\.send\(JSON\.stringify\(\{\s*type:\s*"response\.create"/);
  assert.match(panel,/continuation\.flush\(activeResponseIdsRef\.current\.size, pendingOutputs\)/);
  assert.match(panel,/pendingOutputs = Math\.max\(0, pendingOutputs - 1\);\s*flushContinuation\(\)/);
  assert.match(panel,/releaseOutput\(\);\s*\/\/ La vista de una lectura/);
});

test("diagnostica invalid_value sin exponer texto del paciente",()=>{
 assert.equal(liveProviderErrorOrigin({type:"error",client_event_id:"speakdent_engine_2"}),"motor");
 assert.equal(liveProviderErrorOrigin({type:"error",error:{event_id:"speakdent_reasoning_1"}}),"razonamiento");
 assert.equal(liveProviderErrorOrigin({type:"error",event_id:"private-user-data"}),"");
 assert.equal(liveProviderErrorField("item.call_id"),"item.call_id");
 assert.equal(liveProviderErrorField("private.patient.name"),"");
});
