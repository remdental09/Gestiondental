import test from "node:test";
import assert from "node:assert/strict";
import { LiveSessionUpdates } from "../lib/live-session-updates.ts";
import { AdaptiveReasoning } from "../lib/live-adaptive-reasoning.ts";
import { EngineSwitch } from "../lib/niza-engines.ts";
import { readFileSync } from "node:fs";
const event=id=>({type:"session.update",event_id:id});
const ack=id=>({type:"session.updated",client_event_id:id});
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));

test("serializes engine and reasoning updates and ignores unrelated confirmations",async()=>{
  const sent=[];let idle=false;
  const u=new LiveSessionUpdates(e=>{sent.push(e);return true;},()=>idle);
  const a=u.request(event("a"),()=>true);const b=u.request(event("b"),()=>true);
  assert.equal(sent.length,0);idle=true;u.pump();assert.deepEqual(sent.map(x=>x.event_id),["a"]);
  u.handle(ack("b"));assert.equal(u.busy,true);assert.equal(sent.length,1);
  u.handle(ack("a"));assert.equal(await a,"confirmed");await tick();assert.deepEqual(sent.map(x=>x.event_id),["a","b"]);
  u.handle(ack("b"));assert.equal(await b,"confirmed");assert.equal(u.busy,false);
});
test("explicit rejection frees next update without repeating the rejected payload",async()=>{
  const sent=[];const u=new LiveSessionUpdates(e=>{sent.push(e);return true;},()=>true);
  const a=u.request(event("a"),()=>true);const b=u.request(event("b"),()=>true);
  u.handle({type:"error",error:{event_id:"a"}});assert.equal(await a,"rejected");await tick();
  u.handle(ack("b"));assert.equal(await b,"confirmed");assert.equal(sent.length,2);
});
test("timeout or incompatible ack freezes further session updates; late ack does not unblock",async()=>{
  const sent=[];const u=new LiveSessionUpdates(e=>{sent.push(e);return true;},()=>true);
  const a=u.request(event("a"),()=>true,10);const b=u.request(event("b"),()=>true);
  assert.equal(await a,"unknown");assert.equal(await b,"not_sent");u.handle(ack("a"));
  assert.equal(await u.request(event("c"),()=>true),"not_sent");assert.equal(sent.length,1);
  const v=new LiveSessionUpdates(()=>true,()=>true);
  const mismatch=v.request(event("a"),()=>false);v.handle(ack("a"));assert.equal(await mismatch,"unknown");assert.equal(v.uncertain,true);
});
test("shared controller preserves conservative clinical floor after a lost lowering confirmation",async()=>{
  const sent=[];const u=new LiveSessionUpdates(e=>{sent.push(e);return true;},()=>true);
  const r=new AdaptiveReasoning(()=>false,"medium",true,10,u);
  const lowering=r.set("low");await tick();assert.equal(r.floor(),"low");
  assert.equal(await lowering,false);assert.equal(r.floor(),"low");assert.equal(r.mustRetry("save_clinical_review",r.floor()),true);
  assert.equal(await r.set("medium"),false);assert.equal(sent.length,1);
});
test("shared engine rejects invalid tool config without replay or claiming success",async()=>{
  const sent=[];const u=new LiveSessionUpdates(e=>{sent.push(e);return true;},()=>true);
  const engine=new EngineSwitch(()=>false,[{name:"find_patient"}],50,{},u);
  const result=engine.select("clinico");await tick();
  u.handle({type:"error",error:{event_id:sent[0].event_id}});
  assert.equal((await result).loaded,false);assert.equal(sent.length,1);assert.equal(engine.engine,"directo");
});
test("closed session settles in-flight and queued updates without sending more",async()=>{
  const sent=[];const u=new LiveSessionUpdates(e=>{sent.push(e);return true;},()=>true);
  const a=u.request(event("a"),()=>true);const b=u.request(event("b"),()=>true);u.close();
  assert.equal(await a,"unknown");assert.equal(await b,"not_sent");assert.equal(sent.length,1);
});
test("panel shares a single update coordinator and prevents response creation during changes",()=>{
  const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
  assert.equal((panel.match(/new LiveSessionUpdates\(/g)??[]).length,1);
  assert.match(panel,/new AdaptiveReasoning\(sendEvent, adaptive.baseline, adaptive.adaptive, undefined, updates\)/);
  assert.match(panel,/new EngineSwitch\(sendEvent, data.engines.tools, undefined, data.engines.instructions, updates\)/);
  assert.match(panel,/if \(!updates.busy\) continuation.flush/);
});
