import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { requestLiveClose } from "../lib/live-close.ts";
import { reserveLive, attachLive, closeGuard } from "../app/live-guard.ts";
import { ensureAllocations, readAllocatedCredit, beginAllocation, attachAllocation } from "../app/niza-allocation-db.ts";

const offline = async () => new Response(null, {status:503});
async function setup() {
  const sql=new DatabaseSync(":memory:");
  const calls=[];
  const db={prepare(query){
    const stmt=()=>sql.prepare(query);
    let args=[];
    return {
      bind(...values){args=values;return this;},
      async first(){calls.push(query);return stmt().get(...args)??null;},
      async all(){return {results:stmt().all(...args)};},
      async run(){calls.push(query);return {meta:stmt().run(...args)};}
    };
  },async batch(stmts){return Promise.all(stmts.map(s=>s.run()));}};
  await ensureAllocations(db);
  sql.exec(`UPDATE niza_allocation_pool SET enabled=1,funded_seconds=600;
    INSERT INTO niza_allocations(owner_id,granted_seconds) VALUES ('owner',600);
    CREATE TABLE live_session_guard(owner_id,token PRIMARY KEY,session_id UNIQUE,lease_until,hard_until,provider_until,state DEFAULT 'starting');
    CREATE TABLE live_session_efficiency(session_id PRIMARY KEY,owner_id,created_ms,observed_seconds DEFAULT 0,fallback_seconds DEFAULT 0,server_closed DEFAULT 0);
    CREATE TABLE live_session_usage(session_id PRIMARY KEY,owner_id,status,model,billable_seconds,active_seconds,standby_seconds,estimated_cost_micros,close_reason,finalized_at,updated_at);
    INSERT INTO live_session_usage(session_id,owner_id,status,billable_seconds) VALUES ('s','owner','starting',27);
    CREATE TABLE ai_usage(owner_id,day,calls,input_tokens,output_tokens,audio_seconds,updated_at,PRIMARY KEY(owner_id,day));`);
  const now=Date.now();
  assert.ok(await reserveLive(db,"owner","token",now));
  calls.length=0;
  assert.equal((await readAllocatedCredit(db,"owner")).remainingSeconds,600);
  await beginAllocation(db,"owner","token");
  assert.equal(calls.length,3);
  await attachAllocation(db,"owner","token","s");
  assert.ok(await attachLive(db,"owner","token","s",600,now));
  sql.exec("UPDATE live_session_efficiency SET observed_seconds=34");
  return {db,sql,now};
}

test("sin confirmación se libera sólo la reserva de la sesión solicitada",async()=>{
  const {db,sql,now}=await setup();
  assert.equal(await closeGuard(db,"other","s","test","client_close",now,offline),false);
  assert.equal(sql.prepare("SELECT state FROM niza_allocation_sessions").get().state,"held");
  assert.equal(await closeGuard(db,"owner","s","test","client_close",now+35000,offline),false);
  assert.equal((await readAllocatedCredit(db,"owner",now+99000)).remainingSeconds,566);
  assert.equal(sql.prepare("SELECT state FROM live_session_guard").get().state,"closing");
  await beginAllocation(db,"owner","new");
  await closeGuard(db,"owner","s","test","client_close",now+36000,offline);
  assert.equal(sql.prepare("SELECT token FROM niza_allocation_sessions WHERE state='held'").get().token,"new");
  assert.equal(sql.prepare("SELECT spent_seconds FROM niza_allocations").get().spent_seconds,34);
  sql.close();
});

test("un latido válido protege la sesión y al caducar se recupera el saldo",async()=>{
  const {db,sql,now}=await setup();
  await closeGuard(db,"owner","s","test","server_timeout",now+10000,offline);
  assert.equal(sql.prepare("SELECT state FROM niza_allocation_sessions").get().state,"held");
  await closeGuard(db,"owner","s","test","server_timeout",now+60000,offline);
  assert.equal((await readAllocatedCredit(db,"owner")).remainingSeconds,566);
  sql.close();
});

test("respuesta perdida tras el cierre real, reintento sin segundo cargo",async()=>{
  const {db,sql,now}=await setup();
  const provider=async()=>({status:101,webSocket:{
    accept(){},close(){},addEventListener(name,fn){if(name==="message")this.receive=fn;},
    send(){this.receive({data:JSON.stringify({type:"session.closed",reason:"close_requested",session:{id:"s"},usage:{seconds:38}})});}
  }});
  const requests=[];
  const metrics={observed:34};
  const response=await requestLiveClose("s",metrics,async(_,options)=>{
    requests.push(options.body);
    const ok=await closeGuard(db,"owner","s","test","client_close",now+38000,provider);
    if(requests.length===1){metrics.observed=99;throw Error("offline");}
    return new Response(null,{status:ok?200:409});
  });
  assert.equal(response.status,200);
  assert.equal(requests.length,2);
  assert.equal(requests[0],requests[1]);
  assert.equal((await readAllocatedCredit(db,"owner")).remainingSeconds,562);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM live_session_guard").get().n,0);
  sql.close();
});

test("una expiración sin confirmación nunca consume la reserva completa",async()=>{
  const {db,sql,now}=await setup();
  sql.prepare("UPDATE live_session_guard SET provider_until=?").run(now+45000);
  assert.ok(await closeGuard(db,"owner","s","test","server_timeout",now+60000,offline));
  assert.equal((await readAllocatedCredit(db,"owner")).remainingSeconds,566);
  assert.equal(sql.prepare("SELECT status FROM live_session_usage").get().status,"unconfirmed");
  sql.close();
});

test("no se reintenta una denegación ni una conciliación pendiente",async()=>{
  for(const status of [403,409]){
    let attempts=0;
    const result=await requestLiveClose("s",{},async()=>{attempts++;return new Response(null,{status});});
    assert.equal(result.status,status);
    assert.equal(attempts,1);
  }
});
