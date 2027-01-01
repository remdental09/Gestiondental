import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { beginAllocation, attachAllocation, settleAllocation, setAllocation, setPoolRemaining,
  enableAllocations, allocationAdminData, readAllocatedCredit } from "../app/niza-allocation-db.ts";
const require = createRequire(import.meta.url);
const { Miniflare } = createRequire(require.resolve("wrangler"))("miniflare");
test("D1 local controla fondo, reservas y consumo de Niza por cuenta", { timeout: 120000 }, async () => {
  const mf = new Miniflare({ modules: true, script: "export default {fetch(){return new Response('test')}}",
    compatibilityDate: "2026-05-01", d1Databases: { DB: "niza-allocation-test" } });
  try {
    const db = await mf.getD1Database("DB");
    await db.prepare("CREATE TABLE live_session_guard(token TEXT PRIMARY KEY,lease_until INTEGER)").run();
    const revision = async () => (await allocationAdminData(db)).pool.revision;
    await setPoolRemaining(db, 10, await revision(), "dev");
    await setAllocation(db, "a", 6, 0, "dev");
    await setAllocation(db, "b", 4, 0, "dev");
    await assert.rejects(setAllocation(db, "c", 1, 0, "dev"), /pool_exceeded/);
    await enableAllocations(db, await revision(), "dev");
    await beginAllocation(db, "a", "token-a");
    await attachAllocation(db, "a", "token-a", "session-a");
    await settleAllocation(db, "a", "session-a", 60);
    assert.equal((await readAllocatedCredit(db, "a")).remainingSeconds, 300);
    assert.equal((await readAllocatedCredit(db, "b")).remainingSeconds, 240);
  } finally { await mf.dispose(); }
});
