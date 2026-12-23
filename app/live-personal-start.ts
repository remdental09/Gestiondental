import type { GuardDb } from "./live-guard.ts";
import { LIVE_LEASE_MS, LIVE_START_LEASE_MS } from "../lib/live-efficiency.ts";
import { liveCreditStatusSeconds } from "../lib/live-credit.ts";

type Statement = ReturnType<GuardDb["prepare"]>;
type Batch = (statements: Statement[]) => Promise<Array<{ meta: {changes: number}; results: unknown[] }>>;
type Store = GuardDb & { batch?: Batch };

/**
 * Camino común de saldo personal. Un lote D1, una transacción. La reserva y el saldo
 * se obtienen de la misma cuenta en el mismo instante. Si hay una reserva previa,
 * incluso vencida, se conserva el flujo habitual de conciliación antes de continuar.
 */
export async function reservePersonalStart(db: Store, owner: string, token: string, now = Date.now()) {
  if (!db.batch) return null;
  const until = now + LIVE_START_LEASE_MS;
  const hold = db.prepare(`INSERT INTO niza_allocation_sessions(token,owner_id,reserved_seconds,started_ms)
    SELECT ?,a.owner_id,a.granted_seconds-a.spent_seconds,? FROM niza_allocations a
    JOIN niza_allocation_pool p ON p.id=1
    WHERE a.owner_id=? AND p.enabled=1 AND p.frozen=0 AND a.granted_seconds-a.spent_seconds>=30
    AND NOT EXISTS (SELECT 1 FROM niza_allocation_sessions WHERE owner_id=a.owner_id AND state='held')`)
    .bind(token, now, owner);
  const guard = db.prepare(`INSERT INTO live_session_guard(owner_id,token,lease_until,hard_until)
    SELECT owner_id,token,?,? FROM niza_allocation_sessions
    WHERE token=? AND owner_id=? AND state='held' AND session_id IS NULL`).bind(until, until, token, owner);
  const balance = db.prepare(`SELECT a.granted_seconds, a.spent_seconds, s.reserved_seconds
    FROM niza_allocation_sessions s JOIN niza_allocations a ON a.owner_id=s.owner_id
    WHERE s.token=? AND s.owner_id=? AND s.state='held'`).bind(token, owner);
  let rows;
  try {
    rows = await db.batch([hold, guard, balance]);
  } catch (error) {
    // Instalación sin las tablas de distribución: el camino tradicional inicializa el esquema.
    if (error instanceof Error && /no such table: (?:main\.)?niza_allocation/i.test(error.message)) return null;
    throw error; // Un resultado de red ambiguo nunca autoriza otra reserva.
  }
  if (rows[0].meta.changes === 0 && rows[1].meta.changes === 0) return null;
  const row = rows[2].results[0] as { granted_seconds: number; spent_seconds: number; reserved_seconds: number } | undefined;
  if (!row || rows[0].meta.changes !== 1 || rows[1].meta.changes !== 1 ||
      row.granted_seconds - row.spent_seconds !== row.reserved_seconds) throw Error("allocation_start_inconsistent");
  return {
    allocation: { seconds: row.reserved_seconds, startedMs: now },
    credit: { ...liveCreditStatusSeconds(row.granted_seconds, row.spent_seconds),
      totalSeconds: row.granted_seconds, period: "saldo" as const, since: null, blocked: false },
  };
}

/** No se entrega SDP hasta que la sesión del proveedor, el saldo y el consumo queden vinculados. */
export async function registerPersonalStart(db: Store, owner: string, token: string, id: string,
  remaining: number, expiry: unknown, model: string, opened: Date, now = Date.now()) {
  if (!db.batch) throw Error("allocation_batch_missing");
  const hard = now + Math.max(1, remaining) * 1000;
  const providerUntil = typeof expiry === "number" && Number.isFinite(expiry) && expiry * 1000 > now
    ? Math.floor(expiry * 1000) : 0;
  const day = new Intl.DateTimeFormat("en-CA", {timeZone:"America/Santiago",year:"numeric",month:"2-digit",day:"2-digit"}).format(opened);
  const timestamp = opened.toISOString();
  const guard = db.prepare(`UPDATE live_session_guard SET session_id=?,state='active',lease_until=?,hard_until=?,provider_until=?
    WHERE owner_id=? AND token=? AND session_id IS NULL AND state='starting' AND lease_until>?
    AND EXISTS (SELECT 1 FROM niza_allocation_sessions WHERE token=? AND owner_id=? AND state='held' AND session_id IS NULL)`)
    .bind(id, Math.min(hard, now + LIVE_LEASE_MS), hard, providerUntil, owner, token, now, token, owner);
  const hold = db.prepare(`UPDATE niza_allocation_sessions SET session_id=?
    WHERE owner_id=? AND token=? AND state='held' AND session_id IS NULL
    AND EXISTS (SELECT 1 FROM live_session_guard WHERE owner_id=? AND token=? AND session_id=? AND state='active')`)
    .bind(id, owner, token, owner, token, id);
  const source = " FROM live_session_guard WHERE token=? AND owner_id=? AND session_id=? AND state='active'";
  const efficiency = db.prepare("INSERT INTO live_session_efficiency(session_id,owner_id,created_ms) SELECT session_id,owner_id,?" + source)
    .bind(now, token, owner, id);
  const usage = db.prepare("INSERT INTO live_session_usage(session_id,owner_id,model,day,created_at,updated_at,status) SELECT session_id,owner_id,?,?,?,?,'starting'" + source)
    .bind(model, day, timestamp, timestamp, token, owner, id);
  const results = await db.batch([guard, hold, efficiency, usage]);
  return results.length === 4 && results.every(result => result.meta.changes === 1);
}
