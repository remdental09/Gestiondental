// 22-dic-2026: una conversación cerrada sin confirmación de OpenAI dejaba la reserva de minutos tomada y todo
// inicio posterior fallaba con «No se pudo conectar con GPT-Live» hasta una hora después.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { beginAllocation, attachAllocation, setAllocation, setPoolRemaining, enableAllocations, allocationAdminData, readAllocatedCredit } from "../app/niza-allocation-db.ts";
import { reserveLive, attachLive, closeGuard, reportEfficiency, releaseStaleAllocation } from "../app/live-guard.ts";
const require = createRequire(import.meta.url);
const { Miniflare } = createRequire(require.resolve("wrangler"))("miniflare");

const noAnswer = async () => new Response(null, { status: 404 });

async function withDb(run) {
  const mf = new Miniflare({ modules: true, script: "export default {fetch(){return new Response('test')}}",
    compatibilityDate: "2026-05-01", d1Databases: { DB: "niza-reserva-pegada" } });
  try {
    const db = await mf.getD1Database("DB");
    for (const sql of [
      "CREATE TABLE live_session_guard(token TEXT PRIMARY KEY NOT NULL,owner_id TEXT NOT NULL,session_id TEXT UNIQUE,lease_until INTEGER NOT NULL,hard_until INTEGER NOT NULL,provider_until INTEGER NOT NULL DEFAULT 0,state TEXT NOT NULL DEFAULT 'starting')",
      "CREATE TABLE live_session_efficiency(session_id TEXT PRIMARY KEY NOT NULL,owner_id TEXT NOT NULL,created_ms INTEGER NOT NULL,observed_seconds INTEGER NOT NULL DEFAULT 0,speech_seconds INTEGER NOT NULL DEFAULT 0,work_seconds INTEGER NOT NULL DEFAULT 0,quiet_seconds INTEGER NOT NULL DEFAULT 0,fallback_seconds INTEGER NOT NULL DEFAULT 0,server_closed INTEGER NOT NULL DEFAULT 0)",
      "CREATE TABLE live_session_usage(session_id TEXT PRIMARY KEY,owner_id TEXT,model TEXT,billable_seconds INTEGER NOT NULL DEFAULT 0,active_seconds INTEGER DEFAULT 0,standby_seconds INTEGER DEFAULT 0,estimated_cost_micros INTEGER DEFAULT 0,status TEXT,close_reason TEXT,finalized_at TEXT,updated_at TEXT)",
    ]) await db.prepare(sql).run();
    const revision = async () => (await allocationAdminData(db)).pool.revision;
    await setPoolRemaining(db, 100, await revision(), "dev");
    await setAllocation(db, "a", 60, 0, "dev");
    await setAllocation(db, "b", 40, 0, "dev");
    await enableAllocations(db, await revision(), "dev");
    await run(db);
  } finally { await mf.dispose(); }
}
async function open(db, owner, token, session, now = Date.now()) {
  assert.equal(await reserveLive(db, owner, token, now), true);
  const hold = await beginAllocation(db, owner, token);
  await attachAllocation(db, owner, token, session);
  assert.equal(await attachLive(db, owner, token, session, hold.seconds, now), true);
}
const holdOf = (db, token) => db.prepare("SELECT state,charged_seconds,overrun_seconds,reason FROM niza_allocation_sessions WHERE token=?").bind(token).first();

test("un cierre sin confirmar ya no bloquea el siguiente inicio y cobra solo lo observado", { timeout: 120000 }, () => withDb(async db => {
  const now = Date.now();
  await open(db, "a", "t1", "s1", now);
  await reportEfficiency(db, "a", "s1", { observed: 42, speech: 20, work: 2, quiet: 20 }, now + 45_000);
  assert.equal(await closeGuard(db, "a", "s1", "fake", "client_close", now + 45_000, noAnswer), false);
  // El saldo queda libre en el propio cierre, antes de otro inicio o del barrido.
  assert.deepEqual({ ...await holdOf(db, "t1") }, { state: "settled", charged_seconds: 42, overrun_seconds: 0, reason: "close_unconfirmed_estimate" });
  assert.equal(await releaseStaleAllocation(db, "a", now + 46_000), "free");
  await open(db, "a", "t2", "s2", now + 46_000);
  assert.equal((await db.prepare("SELECT spent_seconds AS n FROM niza_allocations WHERE owner_id='a'").first()).n, 42);
  // La sesión vieja sigue en la lista del barrido para cerrarla en OpenAI, y eso no toca la reserva nueva.
  assert.equal((await db.prepare("SELECT state FROM live_session_guard WHERE token='t1'").first()).state, "closing");
  await closeGuard(db, "a", "s1", "fake", "server_timeout", now + 61 * 60_000, noAnswer);
  assert.equal((await holdOf(db, "t1")).charged_seconds, 42);
  assert.equal((await holdOf(db, "t2")).state, "held");
}));

test("una conversación viva o abriéndose se respeta; una sin señales se libera", { timeout: 120000 }, () => withDb(async db => {
  const now = Date.now();
  assert.equal(await releaseStaleAllocation(db, "a", now), "free");
  await open(db, "a", "t1", "s1", now);
  assert.equal(await releaseStaleAllocation(db, "a", now + 1000), "busy");
  assert.equal((await holdOf(db, "t1")).state, "held");
  assert.equal(await releaseStaleAllocation(db, "a", now + 46_000), "free");
  assert.equal((await holdOf(db, "t1")).charged_seconds, 15);

  // Inicio cuya respuesta de OpenAI se perdió: sin session_id.
  await reserveLive(db, "b", "t3", now);
  await beginAllocation(db, "b", "t3");
  assert.equal(await releaseStaleAllocation(db, "b", now + 1000), "busy");
  assert.equal(await releaseStaleAllocation(db, "b", now + 91_000), "free");
  assert.equal((await holdOf(db, "t3")).charged_seconds, 15);
}));

test("la estimación nunca supera la reserva ni congela el fondo", { timeout: 120000 }, () => withDb(async db => {
  const now = Date.now();
  await open(db, "b", "t1", "s1", now);
  await db.prepare("INSERT INTO live_session_usage(session_id,owner_id,billable_seconds,status) VALUES('s1','b',99999,'running')").run();
  assert.equal(await releaseStaleAllocation(db, "b", now + 46_000), "free");
  const hold = await holdOf(db, "t1");
  assert.equal(hold.charged_seconds, 2400);
  assert.equal(hold.overrun_seconds, 0);
  assert.equal((await allocationAdminData(db)).pool.frozen, 0);
  assert.equal((await readAllocatedCredit(db, "a")).remainingSeconds, 3600);
}));

test("la ruta libera antes de revisar el crédito y registra el motivo real de una excepción", () => {
  const route = readFileSync(new URL("../app/api/live/session/route.ts", import.meta.url), "utf8");
  assert.ok(route.indexOf("await releaseStaleAllocation(") > 0);
  assert.ok(route.indexOf("await releaseStaleAllocation(") < route.indexOf("await readLiveCredit("));
  assert.match(route, /niza-live-start-exception/);
});

test("D1 registra una sesión personal en dos lotes sin bloquear el cierre ni la siguiente reserva", {timeout:120000}, () => withDb(async db=>{
  const {reservePersonalStart,registerPersonalStart}=await import("../app/live-personal-start.ts");
  for(const col of ["day","created_at"]) await db.prepare("ALTER TABLE live_session_usage ADD COLUMN "+col+" TEXT").run();
  const now = Date.now();
  const a=await reservePersonalStart(db,"a","t1",now);
  assert.equal(a.credit.remainingSeconds,3600);
  assert.equal(await reservePersonalStart(db,"a","t2",now),null);
  assert.ok(await registerPersonalStart(db,"a","t1","s1",3588,null,"test",new Date(now),now+2000));
  await reportEfficiency(db,"a","s1",{observed:31,speech:20,work:1,quiet:10},now+35000);
  assert.equal(await closeGuard(db,"a","s1","fake","client_close",now+35000,noAnswer),false);
  assert.equal((await holdOf(db,"t1")).charged_seconds,31);
  const b=await reservePersonalStart(db,"a","t2",now+36000);
  assert.equal(b.credit.remainingSeconds,3569);
  assert.equal((await holdOf(db,"t2")).state,"held");
}));
