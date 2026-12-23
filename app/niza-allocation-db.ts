import { NIZA_ALLOCATION_DDL } from "./niza-allocation-schema.ts";
import { liveCreditStatusSeconds } from "../lib/live-credit.ts";
import { runD1Setup } from "../lib/d1-setup.ts";

type Statement = {
  bind(...v: (string | number | null)[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
};
export type AllocationDb = { prepare(sql: string): Statement };
type Pool = { enabled: number; funded_seconds: number; frozen: number; revision: number };
type Account = { owner_id: string; granted_seconds: number; spent_seconds: number; revision: number };
type BalanceRow = Pick<Pool, "enabled" | "frozen"> & {
  granted_seconds: number | null; spent_seconds: number | null;
};
type Hold = { token: string; owner_id: string; session_id: string | null; reserved_seconds: number; started_ms: number; state: string };
const ready = new WeakMap<object, Promise<void>>();
export function ensureAllocations(db: AllocationDb) {
  let p = ready.get(db);
  if (!p) {
    p = runD1Setup(db, NIZA_ALLOCATION_DDL);
    ready.set(db, p);
    void p.catch(() => ready.delete(db));
  }
  return p;
}
const first = <T>(db: AllocationDb, sql: string, ...v: (string | number | null)[]) => db.prepare(sql).bind(...v).first<T>();
const run = (db: AllocationDb, sql: string, ...v: (string | number | null)[]) => db.prepare(sql).bind(...v).run();
const changed = (r: { meta?: { changes?: number } }) => Boolean(r.meta?.changes);
const now = () => new Date().toISOString();
const pool = (db: AllocationDb) => first<Pool>(db, "SELECT * FROM niza_allocation_pool WHERE id=1");
export async function readAllocatedCredit(db: AllocationDb, owner: string, time = Date.now()) {
  await ensureAllocations(db);
  // Una sola instantánea del fondo, la cuenta y la reserva. Una consulta en lugar de tres.
  const p = await first<BalanceRow & { reserved_seconds: number | null; started_ms: number | null }>(db, `SELECT p.enabled,p.frozen,a.granted_seconds,a.spent_seconds,
    h.reserved_seconds,h.started_ms FROM niza_allocation_pool p
    LEFT JOIN niza_allocations a ON a.owner_id=?
    LEFT JOIN niza_allocation_sessions h ON h.owner_id=a.owner_id AND h.state='held'
    WHERE p.id=1`, owner);
  if (!p) throw Error("allocation_pool_missing");
  if (!p.enabled) return null;
  const held = p.reserved_seconds != null && p.started_ms != null;
  const total = p.granted_seconds ?? 0;
  const elapsed = p.reserved_seconds != null && p.started_ms != null ? Math.min(p.reserved_seconds, Math.max(0, Math.ceil((time - p.started_ms) / 1000))) : 0;
  const used = (p.spent_seconds ?? 0) + elapsed;
  const status = liveCreditStatusSeconds(total, used);
  return { ...status, ...(p.frozen || (!held && status.remainingSeconds < 30) ? { remainingSeconds: 0, percent: 100, level: "agotado" as const } : {}),
    totalSeconds: total, period: "saldo" as const, since: null, blocked: Boolean(p.frozen) };
}
/** Reserve the whole remaining allocation while the existing per-owner voice guard is held. */
export async function beginAllocation(db: AllocationDb, owner: string, token: string) {
  await ensureAllocations(db);
  const p = await first<BalanceRow>(db, `SELECT p.enabled,p.frozen,a.granted_seconds,a.spent_seconds
    FROM niza_allocation_pool p LEFT JOIN niza_allocations a ON a.owner_id=? WHERE p.id=1`, owner);
  if (!p?.enabled) return null;
  if (p.frozen) throw Error("allocation_frozen");
  const seconds = (p.granted_seconds ?? 0) - (p.spent_seconds ?? 0);
  if (seconds < 30) throw Error("allocation_empty");
  const startedMs = Date.now();
  await run(db, "INSERT INTO niza_allocation_sessions(token,owner_id,reserved_seconds,started_ms) VALUES(?,?,?,?)",
    token, owner, seconds, startedMs);
  return { seconds, startedMs };
}
export async function attachAllocation(db: AllocationDb, owner: string, token: string, session: string) {
  const r = await run(db, "UPDATE niza_allocation_sessions SET session_id=? WHERE token=? AND owner_id=? AND state='held' AND session_id IS NULL",
    session, token, owner);
  if (!changed(r)) throw Error("allocation_attach_failed");
}
/** Only call when the server knows no provider session was created. */
export async function cancelAllocation(db: AllocationDb, owner: string, token: string) {
  await run(db, "UPDATE niza_allocation_sessions SET state='cancelled',reason='not_created',closed_at=? WHERE token=? AND owner_id=? AND state='held' AND session_id IS NULL",
    now(), token, owner);
}
export async function allocationForSession(db: AllocationDb, owner: string, session: string) {
  await ensureAllocations(db);
  return first<Hold>(db, "SELECT * FROM niza_allocation_sessions WHERE owner_id=? AND session_id=? AND state='held'", owner, session);
}
export async function isAllocatedSession(db: AllocationDb, owner: string, session: string) {
  await ensureAllocations(db);
  return Boolean(await first(db, "SELECT token FROM niza_allocation_sessions WHERE owner_id=? AND session_id=?", owner, session));
}
/** Provider-confirmed duration, or full reservation if provider expiry is confirmed. */
export async function settleAllocation(db: AllocationDb, owner: string, session: string, seconds: number | null, reason = "provider_final") {
  const h = await allocationForSession(db, owner, session);
  if (!h) return;
  if (seconds !== null && (!Number.isSafeInteger(seconds) || seconds < 0)) throw Error("invalid_duration");
  const actual = seconds === null ? h.reserved_seconds : Math.max(15, seconds);
  await run(db, "UPDATE niza_allocation_sessions SET state='settled',charged_seconds=?,overrun_seconds=?,reason=?,closed_at=? WHERE token=? AND owner_id=? AND state='held'",
    Math.min(actual, h.reserved_seconds), Math.max(0, actual - h.reserved_seconds),
    seconds === null ? "provider_expired_estimate" : reason, now(), h.token, owner);
}
export async function allocationAdminData(db: AllocationDb) {
  await ensureAllocations(db);
  const [p, totals, accounts, holds, voice] = await Promise.all([
    pool(db),
    first<{ granted: number; spent: number; overrun: number }>(db, "SELECT COALESCE(SUM(granted_seconds),0) AS granted,COALESCE(SUM(spent_seconds),0) AS spent,(SELECT COALESCE(SUM(overrun_seconds),0) FROM niza_allocation_sessions) AS overrun FROM niza_allocations"),
    db.prepare("SELECT * FROM niza_allocations").all<Account>(),
    db.prepare("SELECT s.owner_id,s.token,s.started_ms,s.reserved_seconds,NOT EXISTS(SELECT 1 FROM live_session_guard g WHERE g.token=s.token AND g.lease_until>?) AS can_reconcile FROM niza_allocation_sessions s WHERE s.state='held'").bind(Date.now()).all<{ owner_id: string; token: string; started_ms: number; reserved_seconds: number; can_reconcile: number }>(),
    // Cualquier reserva de voz (abierta o cerrándose) impide activar o reactivar; el panel lo explica.
    first<{ open: number }>(db, "SELECT COUNT(*) AS open FROM live_session_guard"),
  ]);
  if (!p || !totals) throw Error("pool_missing");
  return { pool: p, totals, accounts: accounts.results, holds: holds.results,
    openVoice: { open: Number(voice?.open) || 0 } };
}
export async function setAllocation(db: AllocationDb, owner: string, minutes: number, revision: number, actor: string) {
  await ensureAllocations(db);
  await run(db, "INSERT OR IGNORE INTO niza_allocations(owner_id) VALUES(?)", owner);
  const r = await run(db, "UPDATE niza_allocations SET granted_seconds=spent_seconds+?,revision=revision+1,updated_at=?,updated_by=? WHERE owner_id=? AND revision=? AND NOT EXISTS(SELECT 1 FROM niza_allocation_sessions WHERE owner_id=? AND state='held')",
    minutes * 60, now(), actor, owner, revision, owner);
  if (!changed(r)) throw Error("allocation_changed_or_in_use");
}
export async function setPoolRemaining(db: AllocationDb, minutes: number, revision: number, actor: string) {
  await ensureAllocations(db);
  const r = await run(db, "UPDATE niza_allocation_pool SET funded_seconds=(SELECT COALESCE(SUM(spent_seconds),0) FROM niza_allocations)+(SELECT COALESCE(SUM(overrun_seconds),0) FROM niza_allocation_sessions)+?,revision=revision+1,updated_at=?,updated_by=? WHERE id=1 AND revision=?",
    minutes * 60, now(), actor, revision);
  if (!changed(r)) throw Error("pool_changed");
}
export async function enableAllocations(db: AllocationDb, revision: number, actor: string) {
  await ensureAllocations(db);
  const r = await run(db, "UPDATE niza_allocation_pool SET enabled=1,revision=revision+1,updated_at=?,updated_by=? WHERE id=1 AND enabled=0 AND funded_seconds>0 AND frozen=0 AND revision=? AND NOT EXISTS(SELECT 1 FROM live_session_guard) AND NOT EXISTS(SELECT 1 FROM niza_allocation_sessions WHERE state='held')",
    now(), actor, revision);
  if (!changed(r)) throw Error("pool_changed_or_voice_active");
}
/** The administrator must reconcile provider charges and correct the fund first. */
export async function unfreezeAllocations(db: AllocationDb, revision: number, actor: string) {
  await ensureAllocations(db);
  const r = await run(db, "UPDATE niza_allocation_pool SET frozen=0,revision=revision+1,updated_at=?,updated_by=? WHERE id=1 AND frozen=1 AND revision=? AND funded_seconds>=(SELECT COALESCE(SUM(granted_seconds),0) FROM niza_allocations)+(SELECT COALESCE(SUM(overrun_seconds),0) FROM niza_allocation_sessions) AND NOT EXISTS(SELECT 1 FROM live_session_guard) AND NOT EXISTS(SELECT 1 FROM niza_allocation_sessions WHERE state='held')",
    now(), actor, revision);
  if (!changed(r)) throw Error("pool_changed_or_voice_active");
}
/** Manual recovery after the administrator verifies the provider session has ended.
 * Charge the full reservation because no reliable final duration is available. */
export async function reconcileAllocation(db: AllocationDb, token: string, actor: string) {
  await ensureAllocations(db);
  const h = await first<Hold>(db, "SELECT * FROM niza_allocation_sessions WHERE token=? AND state='held'", token);
  if (!h) throw Error("allocation_changed");
  const r = await run(db, "UPDATE niza_allocation_sessions SET state='settled',charged_seconds=reserved_seconds,reason=?,closed_at=? WHERE token=? AND state='held' AND NOT EXISTS(SELECT 1 FROM live_session_guard WHERE token=? AND lease_until>?)",
    "admin_reconciled:" + actor, now(), token, token, Date.now());
  if (!changed(r)) throw Error("allocation_changed_or_in_use");
  await run(db, "DELETE FROM live_session_guard WHERE token=? AND lease_until<=?", token, Date.now());
  if (h.session_id) await run(db, "UPDATE live_session_usage SET status='unconfirmed',close_reason='admin_reconciled',updated_at=? WHERE owner_id=? AND session_id=? AND status!='final'", now(), h.owner_id, h.session_id).catch(() => undefined);
}

