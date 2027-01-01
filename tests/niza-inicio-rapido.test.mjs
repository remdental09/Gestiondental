import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { reservePersonalStart, registerPersonalStart } from "../app/live-personal-start.ts";
import { readWithSchemaRepair } from "../lib/d1-setup.ts";
import { waitForLiveRequest, waitForLiveTrack, LiveStartupTiming } from "../lib/live-startup.ts";

const read = name => readFileSync(new URL("../"+name,import.meta.url),"utf8");
const turn = () => new Promise(resolve => setImmediate(resolve));

test("con permiso concedido se envía la oferta al tener red y se espera la pista antes del SDP remoto", async () => {
  let now = 0;
  const trace = new LiveStartupTiming("button",()=>now);
  const mic = Promise.withResolvers(), network = Promise.withResolvers();
  const sent = waitForLiveRequest(mic.promise,Promise.resolve("granted"),network.promise).then(()=>trace.mark("request"));
  now=180;
  network.resolve();
  assert.equal((await sent).marks.request,180);
  let canApply = false;
  const track = waitForLiveTrack(mic.promise).then(()=>{ canApply = true; });
  await turn();
  assert.equal(canApply,false);
  now=1770;
  mic.resolve({ok:true});
  await track;
  assert.ok(canApply);
  assert.equal(trace.mark("microphone").marks.ready,undefined);
});

test("permiso pendiente o desconocido nunca permite abrir antes de la captura", async () => {
  for(const permission of ["prompt","unknown","denied",null]) {
    const mic = Promise.withResolvers();
    let sent = false;
    const ready = waitForLiveRequest(mic.promise, permission ? Promise.resolve(permission) : Promise.reject(Error("unsupported")), Promise.resolve()).then(()=>{sent=true;});
    await turn();
    assert.equal(sent,false);
    mic.resolve({ok:false,cause:Error("denied")});
    await assert.rejects(ready,/denied/);
    assert.equal(sent,false);
  }
  await waitForLiveRequest(Promise.resolve({ok:true}), new Promise(()=>{}), Promise.resolve());
});

test("si falla el micrófono durante ICE se cancela el envío y una captura colgada tiene plazo", async () => {
  const net = Promise.withResolvers(), mic = Promise.withResolvers();
  const ready = waitForLiveRequest(mic.promise,Promise.resolve("granted"),net.promise);
  await turn();
  mic.resolve({ok:false,cause:Error("unavailable")});
  await turn();
  net.resolve();
  await assert.rejects(ready,/unavailable/);
  await assert.rejects(waitForLiveTrack(mic.promise),/unavailable/);
  await assert.rejects(waitForLiveTrack(new Promise(()=>{}),5),/micrófono/);
  const panel=read("components/gpt-live-panel.tsx");
  const start=panel.indexOf("await waitForLiveRequest(");
  assert.ok(start > 0 && start < panel.indexOf("await openSession()",start));
  const id=panel.indexOf("sessionIdRef.current = data.sessionId",start);
  const track=panel.indexOf("await waitForLiveTrack(",start);
  assert.ok(id>start && id<track && track<panel.indexOf("await peer.setRemoteDescription(",start));
  assert.match(panel,/trigger === "button" && !resumesMobileCall && navigator.userActivation/);
});

test("el esquema existente se lee sin migraciones; sólo se repara si falta", async () => {
  let repairs = 0;
  const repair = async()=>{repairs++;};
  assert.equal(await readWithSchemaRepair(async()=>null,repair),null);
  await assert.rejects(readWithSchemaRepair(async()=>{throw Error("offline");},repair),/offline/);
  assert.equal(repairs,0);
  const value=await readWithSchemaRepair(async()=>{
    if(!repairs) throw Error("D1_ERROR: no such column: title");
    return "ok";
  },repair);
  assert.equal(value,"ok");
  assert.equal(repairs,1);
});

function fixture(t){
  const sql=new DatabaseSync(":memory:");
  t.after(()=>sql.close());
  for(const file of ["0058_gpt_live_usage","0065_niza_live_guard","0068_live_multi_session_guard","0075_niza_allocations"])
    sql.exec(read("drizzle/"+file+".sql"));
  sql.exec(`UPDATE niza_allocation_pool SET enabled=1,funded_seconds=3600;
    INSERT INTO niza_allocations(owner_id,granted_seconds,spent_seconds) VALUES ('a',1200,160),('b',1000,990)`);
  let calls=0;
  const db={
    prepare(query){return {bind(...values){return {query,values}}};},
    async batch(statements){
      calls++;
      sql.exec("BEGIN");
      try{
        const rows=statements.map(({query,values})=>{
          const stmt=sql.prepare(query);
          return stmt.columns().length ? {results:stmt.all(...values)} : {meta:stmt.run(...values)};
        });
        sql.exec("COMMIT");
        return rows;
      }catch(e){sql.exec("ROLLBACK");throw e;}
    }
  };
  return {sql,db,calls:()=>calls};
}
const now=Date.parse("2026-12-23T01:30:00Z");
const register=(db,owner="a",token="t",time=now+2000)=>registerPersonalStart(db,owner,token,"s",1028,null,"test",new Date(now),time);

test("dos lotes en total para reservar y registrar; saldo, hora chilena e identidad se conservan",async t=>{
  const {sql,db,calls}=fixture(t);
  const start=await reservePersonalStart(db,"a","t",now);
  assert.equal(start.credit.remainingSeconds,1040);
  assert.equal(start.allocation.seconds,1040);
  assert.equal(start.credit.usedSeconds,160);
  assert.ok(await register(db));
  assert.equal(calls(),2);
  assert.equal(sql.prepare("SELECT day FROM live_session_usage WHERE owner_id='a' AND session_id='s'").get().day,"2026-12-22");
  assert.equal(sql.prepare("SELECT session_id FROM niza_allocation_sessions WHERE token='t'").get().session_id,"s");
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM live_session_efficiency WHERE session_id='s'").get().n,1);
  assert.equal(sql.prepare("SELECT state FROM live_session_guard WHERE token='t'").get().state,"active");
});

test("no duplicar reservas, ni sustituir una activa, ni usar otro propietario o una reserva caducada",async t=>{
  const {sql,db}=fixture(t);
  const results=await Promise.all([reservePersonalStart(db,"a","t",now),reservePersonalStart(db,"a","other",now)]);
  assert.equal(results.filter(Boolean).length,1);
  assert.equal(await register(db,"b"),false);
  assert.equal(await register(db,"a","t",now+95000),false);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM live_session_guard").get().n,1);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM live_session_usage").get().n,0);
  assert.equal(sql.prepare("SELECT session_id FROM niza_allocation_sessions").get().session_id,null);
});

test("sin saldo, fondo congelado o distribución deshabilitada se vuelve al control normal sin reservar",async t=>{
  const {sql,db}=fixture(t);
  assert.equal(await reservePersonalStart(db,"b","t",now),null);
  sql.exec("UPDATE niza_allocation_pool SET frozen=1");
  assert.equal(await reservePersonalStart(db,"a","t",now),null);
  sql.exec("UPDATE niza_allocation_pool SET frozen=0,enabled=0");
  assert.equal(await reservePersonalStart(db,"a","t",now),null);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM live_session_guard").get().n,0);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM niza_allocation_sessions").get().n,0);
});

test("si falla el registro se revierte todo el lote y no hay sesión parcialmente activa",async t=>{
  const {sql,db}=fixture(t);
  await reservePersonalStart(db,"a","t",now);
  sql.exec("CREATE TRIGGER reject_usage BEFORE INSERT ON live_session_usage BEGIN SELECT RAISE(ABORT,'offline'); END;");
  await assert.rejects(register(db),/offline/);
  assert.equal(sql.prepare("SELECT state FROM live_session_guard").get().state,"starting");
  assert.equal(sql.prepare("SELECT session_id FROM niza_allocation_sessions").get().session_id,null);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM live_session_efficiency").get().n,0);
});
