import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import {
  ensureAllocations, readAllocatedCredit, beginAllocation, attachAllocation, cancelAllocation,
  settleAllocation, allocationAdminData, setAllocation, setPoolRemaining, enableAllocations,
  unfreezeAllocations, reconcileAllocation, isAllocatedSession,
} from "../app/niza-allocation-db.ts";
import { NIZA_ALLOCATION_DDL } from "../app/niza-allocation-schema.ts";

function fixture() {
  const sql = new DatabaseSync(":memory:");
  sql.exec("CREATE TABLE live_session_guard(token TEXT PRIMARY KEY, lease_until INTEGER); CREATE TABLE live_session_usage(owner_id TEXT,session_id TEXT,status TEXT,close_reason TEXT,updated_at TEXT)");
  const db = { prepare(query) {
    let args = [];
    const statement = {
      bind(...values) { args = values; return statement; },
      async first() { return sql.prepare(query).get(...args) ?? null; },
      async all() { return { results: sql.prepare(query).all(...args) }; },
      async run() { return { meta: { changes: Number(sql.prepare(query).run(...args).changes) } }; },
    };
    return statement;
  } };
  return { db, sql };
}
const revision = async db => (await allocationAdminData(db)).pool.revision;
async function funded(db) {
  await ensureAllocations(db);
  await setPoolRemaining(db, 120, await revision(db), "dev");
  await setAllocation(db, "a", 70, 0, "dev");
  await setAllocation(db, "b", 50, 0, "dev");
  await enableAllocations(db, await revision(db), "dev");
}

test("runtime DDL matches the additive migration", () => {
  const migration = readFileSync(new URL("../drizzle/0075_niza_allocations.sql", import.meta.url), "utf8");
  assert.deepEqual(NIZA_ALLOCATION_DDL.map(s => s.trim()), migration.split("\n--> statement-breakpoint\n").map(s => s.trim()).filter(Boolean));
});

test("personal allocations preserve the old mode until enabled and enforce the fund", async () => {
  const { db, sql } = fixture();
  assert.equal(await readAllocatedCredit(db, "a"), null);
  assert.equal(await beginAllocation(db, "a", "legacy"), null);
  await setPoolRemaining(db, 120, await revision(db), "dev");
  await setAllocation(db, "a", 70, 0, "dev");
  await setAllocation(db, "b", 50, 0, "dev");
  await assert.rejects(setAllocation(db, "c", 1, 0, "dev"), /pool_exceeded/);
  await assert.rejects(setPoolRemaining(db, 119, await revision(db), "dev"), /pool_exceeded/);
  sql.prepare("INSERT INTO live_session_guard VALUES(?,?)").run("old", Date.now() + 60000);
  await assert.rejects(enableAllocations(db, await revision(db), "dev"), /voice_active/);
  sql.exec("DELETE FROM live_session_guard");
  await enableAllocations(db, await revision(db), "dev");
  assert.equal((await readAllocatedCredit(db, "a")).remainingSeconds, 4200);
  assert.equal((await readAllocatedCredit(db, "new")).remainingSeconds, 0);
  await assert.rejects(beginAllocation(db, "new", "n"), /allocation_empty/);
  sql.close();
});

test("one session per account, trusted settlement, reallocation and stale revisions", async () => {
  const { db, sql } = fixture();
  await funded(db);
  const hold = await beginAllocation(db, "a", "token-a");
  assert.equal(hold.seconds, 4200);
  await attachAllocation(db, "a", "token-a", "sess-a");
  await assert.rejects(beginAllocation(db, "a", "other"), /UNIQUE/);
  await assert.rejects(setAllocation(db, "a", 30, 1, "dev"), /in_use/);
  assert.equal(await isAllocatedSession(db, "a", "sess-a"), true);
  assert.equal(await isAllocatedSession(db, "b", "sess-a"), false);
  await settleAllocation(db, "a", "sess-a", 60);
  await settleAllocation(db, "a", "sess-a", 9999);
  assert.equal((await readAllocatedCredit(db, "a")).remainingSeconds, 4140);
  await assert.rejects(setAllocation(db, "a", 30, 1, "dev"), /changed/);
  await setAllocation(db, "a", 30, 2, "dev");
  await setAllocation(db, "b", 89, 1, "dev");
  const data = await allocationAdminData(db);
  assert.equal(data.totals.granted, 120 * 60);
  assert.equal(data.totals.spent, 60);
  sql.close();
});

test("uncertain sessions retain credit until reconciled and overruns freeze the fund", async () => {
  const { db, sql } = fixture();
  await funded(db);
  await beginAllocation(db, "a", "pending");
  sql.prepare("INSERT INTO live_session_guard VALUES(?,?)").run("pending", Date.now() + 60000);
  await assert.rejects(reconcileAllocation(db, "pending", "dev"), /in_use/);
  sql.exec("UPDATE live_session_guard SET lease_until=0");
  await reconcileAllocation(db, "pending", "dev");
  assert.equal((await readAllocatedCredit(db, "a")).remainingSeconds, 0);
  assert.equal(sql.prepare("SELECT reason FROM niza_allocation_sessions WHERE token='pending'").get().reason, "admin_reconciled:dev");
  await beginAllocation(db, "b", "over");
  await attachAllocation(db, "b", "over", "sess-b");
  await settleAllocation(db, "b", "sess-b", 3007);
  assert.equal((await allocationAdminData(db)).pool.frozen, 1);
  assert.equal((await readAllocatedCredit(db, "b")).blocked, true);
  await assert.rejects(beginAllocation(db, "b", "blocked"), /allocation_frozen/);
  await assert.rejects(unfreezeAllocations(db, await revision(db), "dev"), /changed/);
  await setPoolRemaining(db, 1, await revision(db), "dev");
  await unfreezeAllocations(db, await revision(db), "dev");
  assert.equal((await allocationAdminData(db)).pool.frozen, 0);
  sql.close();
});

test("known failed starts cancel without charge; confirmed expiry charges the reservation", async () => {
  const { db, sql } = fixture();
  await funded(db);
  await beginAllocation(db, "a", "failed");
  await cancelAllocation(db, "a", "failed");
  assert.equal((await readAllocatedCredit(db, "a")).remainingSeconds, 4200);
  await beginAllocation(db, "a", "expiry");
  await attachAllocation(db, "a", "expiry", "sess-expiry");
  await cancelAllocation(db, "a", "expiry");
  await settleAllocation(db, "a", "sess-expiry", null);
  assert.equal((await readAllocatedCredit(db, "a")).remainingSeconds, 0);
  sql.close();
});
